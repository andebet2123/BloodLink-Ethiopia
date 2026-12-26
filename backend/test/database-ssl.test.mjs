import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DatabaseService,
  buildPgPoolConfig,
  buildSanitizedConnectionString,
  evaluateSchemaReadiness,
  normalizeCaCertificate,
} from '../dist/infrastructure/database.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const FAKE_PEM = '-----BEGIN CERTIFICATE-----\nMIIFAKECERTDATAONLY\n-----END CERTIFICATE-----';

test('DatabaseService strips SSL query params from DATABASE_URL', () => {
  const sanitized = buildSanitizedConnectionString(
    'postgresql://user:pass@db.example.invalid:5432/bloodlink?sslmode=require&sslrootcert=/tmp/ca.pem&sslcert=/tmp/c&sslkey=/tmp/k&ssl=false&uselibpqcompat=true&application_name=bl',
  );
  const parsed = new URL(sanitized);
  for (const key of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) {
    assert.equal(parsed.searchParams.has(key), false, `Expected ${key} to be stripped`);
  }
  assert.equal(parsed.searchParams.get('application_name'), 'bl');
});

test('normalizeCaCertificate handles escaped newlines, wrapping quotes, and rejects incomplete/non-PEM without echoing secrets', () => {
  const escaped = FAKE_PEM.replace(/\n/g, '\\n');
  assert.equal(normalizeCaCertificate(escaped), FAKE_PEM);
  assert.equal(normalizeCaCertificate(`"${escaped}"`), FAKE_PEM);
  assert.equal(normalizeCaCertificate(`'${escaped}'`), FAKE_PEM);
  assert.equal(normalizeCaCertificate(''), undefined);
  assert.equal(normalizeCaCertificate(undefined), undefined);

  assert.throws(
    () => normalizeCaCertificate('secret-not-a-cert-value'),
    (err) => {
      assert.match(err.message, /Invalid PG_CA_CERT/);
      assert.equal(err.message.includes('secret-not-a-cert-value'), false);
      return true;
    },
  );

  assert.throws(
    () => normalizeCaCertificate('-----BEGIN CERTIFICATE-----\nTRUNCATED'),
    (err) => {
      assert.match(err.message, /Invalid PG_CA_CERT/);
      assert.equal(err.message.includes('TRUNCATED'), false);
      return true;
    },
  );
});

test('buildSanitizedConnectionString redacts malformed DATABASE_URL values', () => {
  assert.throws(
    () => buildSanitizedConnectionString('not-a-url-with-secret-pass'),
    (err) => {
      assert.match(err.message, /Invalid DATABASE_URL/);
      assert.equal(err.message.includes('secret-pass'), false);
      return true;
    },
  );
});

test('buildPgPoolConfig enforces PG_CA_CERT and rejectUnauthorized: true in production', () => {
  assert.equal(buildPgPoolConfig({}), null);

  assert.throws(
    () =>
      buildPgPoolConfig({
        DATABASE_URL: 'postgresql://user:pass@db.example.invalid:5432/bloodlink?sslmode=require',
        PG_SSL: 'true',
        NODE_ENV: 'production',
      }),
    /PG_CA_CERT is required/,
  );

  const cfg = buildPgPoolConfig({
    DATABASE_URL: 'postgresql://user:pass@db.example.invalid:5432/bloodlink?sslmode=verify-ca',
    PG_SSL: 'true',
    NODE_ENV: 'production',
    PG_CA_CERT: FAKE_PEM.replace(/\n/g, '\\n'),
    PG_POOL_MAX: '12',
  });
  assert.ok(cfg);
  assert.equal(cfg.max, 12);
  assert.equal(new URL(cfg.connectionString).searchParams.has('sslmode'), false);
  assert.deepEqual(cfg.ssl, { ca: FAKE_PEM, rejectUnauthorized: true });
});

test('DatabaseService exposes full compatible API and safe unconfigured readiness', async () => {
  const prevUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const svc = new DatabaseService();
    assert.equal(svc.isConfigured(), false);
    assert.equal(typeof svc.query, 'function');
    assert.equal(typeof svc.checkReadiness, 'function');
    assert.equal(typeof svc.withTransaction, 'function');
    assert.equal(typeof svc.onModuleDestroy, 'function');
    const ready = await svc.checkReadiness();
    assert.deepEqual(ready, { ok: false, error: 'DATABASE_URL not configured' });
    await svc.onModuleDestroy();
  } finally {
    if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl;
  }
});

test('evaluateSchemaReadiness detects missing tables accurately', () => {
  const allPresent = {
    facilities: true,
    users: true,
    blood_compatibility: true,
    donor_profiles: true,
    mobile_drives: true,
    blood_requests: true,
    blood_units: true,
    system_settings: true,
    volunteer_registrations: true,
    app_notifications: true,
    payment_webhook_events: true,
  };
  assert.deepEqual(evaluateSchemaReadiness(allPresent), { ok: true, missingTables: [] });

  const missingSome = { ...allPresent, system_settings: false, blood_compatibility: false };
  assert.deepEqual(evaluateSchemaReadiness(missingSome), {
    ok: false,
    missingTables: ['blood_compatibility', 'system_settings'],
  });
  assert.equal(evaluateSchemaReadiness(undefined).ok, false);
});

test('render.yaml declares PG_CA_CERT with sync: false and keeps zero secrets', () => {
  const renderYaml = fs.readFileSync(path.join(rootDir, 'render.yaml'), 'utf8');
  assert.match(renderYaml, /key:\s*PG_CA_CERT\s*\n\s*sync:\s*false/);
  assert.equal(/BEGIN CERTIFICATE/.test(renderYaml), false);
});
