import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { validateRuntimeConfig, assertValidRuntimeConfig } from '../src/infrastructure/config.mjs';
import { redactSensitive } from '../src/infrastructure/logger.mjs';
import { AuthTokenService, OtpService, QrCardService } from '../src/core/auth-and-security.mjs';
import { PaymentService } from '../src/core/payments.mjs';
import { createBloodLinkApp } from '../scripts/dev-server.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const VALID_PROD_ENV = {
  NODE_ENV: 'production',
  PORT: '3000',
  DATABASE_URL: 'postgresql://bloodlink:s3cr3t@postgres:5432/bloodlink',
  JWT_SECRET: 'a'.repeat(48),
  QR_SECRET: 'b'.repeat(48),
  PAYMENT_WEBHOOK_SECRET: 'c'.repeat(48),
  CORS_ORIGIN: 'https://bloodlink.et,https://admin.bloodlink.et',
  REQUIRE_HTTPS: 'true',
  PAYMENT_MODE: 'sandbox',
};

test('validateRuntimeConfig allows local development defaults', () => {
  const res = validateRuntimeConfig({ NODE_ENV: 'development' });
  assert.equal(res.ok, true);
  assert.equal(res.isProduction, false);
  assert.equal(res.paymentMode, 'sandbox');
});

test('validateRuntimeConfig accepts valid hardened production configuration', () => {
  const res = assertValidRuntimeConfig(VALID_PROD_ENV);
  assert.equal(res.ok, true);
  assert.equal(res.isProduction, true);
  assert.deepEqual(res.corsOrigins, ['https://bloodlink.et', 'https://admin.bloodlink.et']);
});

test('assertValidRuntimeConfig rejects missing DATABASE_URL, weak secrets, wildcard CORS, and disabled HTTPS in prod', () => {
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, DATABASE_URL: '' }), /DATABASE_URL/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, QR_SECRET: 'replace_with_something_longer_than_32_chars' }), /QR_SECRET/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, PAYMENT_WEBHOOK_SECRET: 'dev-secret-1234567890123456789012345678' }), /PAYMENT_WEBHOOK_SECRET/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, CORS_ORIGIN: '*' }), /CORS_ORIGIN/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, REQUIRE_HTTPS: 'false' }), /REQUIRE_HTTPS/);
  assert.throws(() => assertValidRuntimeConfig({ ...VALID_PROD_ENV, PAYMENT_MODE: 'live' }), /PAYMENT_MODE=live/);
});

test('redactSensitive scrubs credentials, tokens, patient names, TTI results, card fields, and Fayda refs', () => {
  const scrubbed = redactSensitive({
    event: 'audit',
    userId: 'u-1',
    password: 'plain-password',
    passwordHash: 'scrypt:abc',
    accessToken: 'jwt-access',
    refreshToken: 'jwt-refresh',
    authorization: 'Bearer xyz',
    patientName: 'Abebe Kebede',
    ttiHiv: 'REACTIVE',
    tti_hbv: 'NEGATIVE',
    nested: {
      cardNumber: '4111111111111111',
      cvv: '123',
      faydaRefHash: 'hash-value',
      safeField: 'O-',
    },
  });

  assert.equal(scrubbed.event, 'audit');
  assert.equal(scrubbed.userId, 'u-1');
  assert.equal(scrubbed.password, '[REDACTED]');
  assert.equal(scrubbed.passwordHash, '[REDACTED]');
  assert.equal(scrubbed.accessToken, '[REDACTED]');
  assert.equal(scrubbed.refreshToken, '[REDACTED]');
  assert.equal(scrubbed.authorization, '[REDACTED]');
  assert.equal(scrubbed.patientName, '[REDACTED]');
  assert.equal(scrubbed.ttiHiv, '[REDACTED]');
  assert.equal(scrubbed.tti_hbv, '[REDACTED]');
  assert.equal(scrubbed.nested.cardNumber, '[REDACTED]');
  assert.equal(scrubbed.nested.cvv, '[REDACTED]');
  assert.equal(scrubbed.nested.faydaRefHash, '[REDACTED]');
  assert.equal(scrubbed.nested.safeField, 'O-');
});

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
    }).on('error', reject);
  });
}

test('dev-server exposes /api/v1/health/live and /api/v1/health/ready', async () => {
  const { server } = createBloodLinkApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  try {
    const live = await httpGetJson(`http://127.0.0.1:${addr.port}/api/v1/health/live`);
    assert.equal(live.status, 200);
    assert.equal(live.body.status, 'live');
    assert.equal(typeof live.body.uptimeSeconds, 'number');

    const ready = await httpGetJson(`http://127.0.0.1:${addr.port}/api/v1/health/ready`);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.status, 'ready');
    assert.equal(ready.body.checks.database.ok, true);
    assert.equal(ready.body.checks.redis.ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('production mode refuses hardcoded fallback secrets and hides devOtp', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevJwt = process.env.JWT_SECRET;
  const prevQr = process.env.QR_SECRET;
  const prevWh = process.env.PAYMENT_WEBHOOK_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    delete process.env.QR_SECRET;
    delete process.env.PAYMENT_WEBHOOK_SECRET;

    assert.throws(() => new AuthTokenService(), /JWT_SECRET/);
    assert.throws(() => new QrCardService(), /QR_SECRET/);
    assert.throws(() => new PaymentService(), /PAYMENT_WEBHOOK_SECRET/);

    const otp = new OtpService();
    const res = otp.requestOtp('+251911223344', { purpose: 'LOGIN' });
    assert.equal(res.channel, 'SMS');
    assert.equal('devOtp' in res, false);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevJwt !== undefined) process.env.JWT_SECRET = prevJwt;
    if (prevQr !== undefined) process.env.QR_SECRET = prevQr;
    if (prevWh !== undefined) process.env.PAYMENT_WEBHOOK_SECRET = prevWh;
  }
});

test('dev-server.mjs refuses to start when NODE_ENV=production', () => {
  const scriptPath = resolve(__dirname, '../scripts/dev-server.mjs');
  const result = spawnSync(process.execPath, [scriptPath], {
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /REFUSING TO START/);
});
