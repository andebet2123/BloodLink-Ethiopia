import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { AuthTokenService, FaydaMockService } from '../src/core/auth-and-security.mjs';
import { GoogleAuthService } from '../dist/infrastructure/google-auth.service.js';
import { DatabaseService } from '../dist/infrastructure/database.service.js';
import { RedisService } from '../dist/infrastructure/redis.service.js';
import { AuthGuardService } from '../dist/infrastructure/auth-guard.service.js';
import { SmsService } from '../dist/infrastructure/sms.service.js';
import { AuthController } from '../dist/modules/auth.controller.js';
import { runSuperAdminBootstrap } from '../scripts/bootstrap-super-admin.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../db/migrations');
const compatPreamble = path.resolve(__dirname, '../db/verify/pg17_compat_preamble.sql');

function findPgBin(name) {
  for (const dir of ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/bin']) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const initdbBin = findPgBin('initdb');
const pgCtlBin = findPgBin('pg_ctl');
const psqlBin = findPgBin('psql');
const hasLocalPg = Boolean(initdbBin && pgCtlBin && psqlBin);

function makeFakeJwt(tag) {
  return `hdr.${tag}.sig`;
}

function makeStubOAuthClient(payloadByToken) {
  return {
    async verifyIdToken({ idToken, audience }) {
      const entry = payloadByToken.get(idToken);
      if (!entry) throw new Error('Invalid token signature');
      if (entry.throwErr) throw new Error(entry.throwErr);
      const audList = Array.isArray(audience) ? audience : [audience];
      if (!audList.includes(entry.payload.aud)) {
        throw new Error('Wrong recipient, payload audience != requiredAudience');
      }
      return { getPayload: () => entry.payload };
    },
  };
}

function makeRes() {
  const headers = {};
  return {
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
  };
}

function makeReq(ip = '127.0.0.1', token = null) {
  return {
    ip,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  };
}

test('GoogleAuthService verifies signature, issuer, audience, expiration, and email_verified=true', async () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 60;
  const clientId = 'test-client-id.apps.googleusercontent.com';
  const env = { GOOGLE_CLIENT_ID: clientId };

  const tokens = new Map([
    [
      makeFakeJwt('valid'),
      {
        payload: {
          sub: 'google-sub-123',
          email: 'Donor@Example.com',
          email_verified: true,
          iss: 'https://accounts.google.com',
          aud: clientId,
          exp: futureExp,
          name: 'Test Donor',
          picture: 'https://lh3.googleusercontent.com/avatar',
        },
      },
    ],
    [
      makeFakeJwt('expired'),
      {
        payload: {
          sub: 'google-sub-123',
          email: 'donor@example.com',
          email_verified: true,
          iss: 'https://accounts.google.com',
          aud: clientId,
          exp: pastExp,
        },
      },
    ],
    [
      makeFakeJwt('bad-iss'),
      {
        payload: {
          sub: 'google-sub-123',
          email: 'donor@example.com',
          email_verified: true,
          iss: 'https://evil.example.com',
          aud: clientId,
          exp: futureExp,
        },
      },
    ],
    [
      makeFakeJwt('unverified'),
      {
        payload: {
          sub: 'google-sub-123',
          email: 'donor@example.com',
          email_verified: false,
          iss: 'https://accounts.google.com',
          aud: clientId,
          exp: futureExp,
        },
      },
    ],
    [
      makeFakeJwt('wrong-aud'),
      {
        payload: {
          sub: 'google-sub-123',
          email: 'donor@example.com',
          email_verified: true,
          iss: 'https://accounts.google.com',
          aud: 'other-client.apps.googleusercontent.com',
          exp: futureExp,
        },
      },
    ],
  ]);

  const svc = new GoogleAuthService(makeStubOAuthClient(tokens));

  // Fails closed when GOOGLE_CLIENT_ID is missing
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('valid'), {}), /not configured/i);

  // Valid token
  const verified = await svc.verifyIdToken(makeFakeJwt('valid'), env);
  assert.equal(verified.sub, 'google-sub-123');
  assert.equal(verified.email, 'donor@example.com');
  assert.equal(verified.emailVerified, true);

  // Rejected cases
  await assert.rejects(() => svc.verifyIdToken('not-a-jwt', env), /Invalid Google ID token format/i);
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('forged'), env), /Invalid or expired/i);
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('expired'), env), /expired/i);
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('bad-iss'), env), /issuer/i);
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('unverified'), env), /must be verified/i);
  await assert.rejects(() => svc.verifyIdToken(makeFakeJwt('wrong-aud'), env), /Invalid or expired|audience/i);

  // Public config never exposes GOOGLE_CLIENT_SECRET
  const pubCfg = svc.getPublicConfig({ GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: 'super-secret' });
  assert.deepEqual(pubCfg, { enabled: true, clientId });
  assert.equal(JSON.stringify(pubCfg).includes('super-secret'), false);
});

test('Migration 010 drops phone NOT NULL safely, adds google_sub unique, and locks down bootstrap ledger', () => {
  const sql = fs.readFileSync(path.join(migrationsDir, '010_google_oauth_and_super_admin_bootstrap.sql'), 'utf8');
  assert.match(sql, /ALTER COLUMN phone DROP NOT NULL/);
  assert.match(sql, /google_sub VARCHAR\(128\) UNIQUE/);
  assert.match(sql, /must_change_password BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS system_bootstrap_events/);
  assert.match(sql, /REVOKE ALL ON TABLE system_bootstrap_events FROM PUBLIC/);
  assert.match(sql, /REVOKE ALL ON TABLE system_bootstrap_events FROM bloodlink_app/);
  assert.equal(/DROP TABLE|DROP COLUMN|TRUNCATE/i.test(sql), false);
});

test(
  'Real PostgreSQL integration: Google Sign-In, anti-takeover linking, privilege-escalation block & Super Admin bootstrap',
  { skip: !hasLocalPg && 'Local PostgreSQL binaries not installed' },
  async (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodlink-google-test-'));
    const dataDir = path.join(tmpDir, 'data');
    const sockDir = path.join(tmpDir, 'sock');
    fs.mkdirSync(sockDir, { recursive: true });
    const port = String(57000 + Math.floor(Math.random() * 2000));
    const ownerUser = 'bloodlink_owner';
    const clientId = 'bloodlink-web.apps.googleusercontent.com';
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const prevEnv = {
      DATABASE_URL: process.env.DATABASE_URL,
      PG_SSL: process.env.PG_SSL,
      NODE_ENV: process.env.NODE_ENV,
      JWT_SECRET: process.env.JWT_SECRET,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    };

    let db;
    let redis;
    let pool;

    t.after(async () => {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      if (db) await db.onModuleDestroy().catch(() => {});
      if (pool) await pool.end().catch(() => {});
      if (redis) await redis.onModuleDestroy?.().catch(() => {});
      try {
        execFileSync(pgCtlBin, ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'ignore' });
      } catch {
        // already stopped
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    execFileSync(initdbBin, ['-D', dataDir, '-U', ownerUser, '--auth=trust', '--encoding=UTF8', '--locale=C'], {
      stdio: 'pipe',
    });
    fs.appendFileSync(
      path.join(dataDir, 'postgresql.conf'),
      `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = '${sockDir}'\n`,
    );
    execFileSync(pgCtlBin, ['-D', dataDir, '-l', path.join(tmpDir, 'pg.log'), 'start'], { stdio: 'pipe' });

    const runSqlFile = (filePath) => {
      execFileSync(psqlBin, ['-h', '127.0.0.1', '-p', port, '-U', ownerUser, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', filePath], {
        stdio: 'pipe',
      });
    };

    runSqlFile(compatPreamble);
    for (const file of [
      '001_init_schema.sql',
      '002_platform_expansion.sql',
      '003_hierarchical_rbac_payments_alerts.sql',
      '004_notifications_and_sync_persistence.sql',
      '005_payment_webhook_events.sql',
      '006_db_security_rls.sql',
      '007_admin_totp_mfa.sql',
      '008_rls_context_and_special_flows.sql',
      '009_phone_otp_verification.sql',
      '010_google_oauth_and_super_admin_bootstrap.sql',
    ]) {
      const fullPath = path.join(migrationsDir, file);
      if (file === '001_init_schema.sql') {
        const adapted = fs
          .readFileSync(fullPath, 'utf8')
          .replace(/^CREATE EXTENSION IF NOT EXISTS "postgis";/m, '-- shimmed')
          .replace(/GEOGRAPHY\(Point,\s*4326\)/gi, 'geography');
        const tmpFile = path.join(tmpDir, '001_adapted.sql');
        fs.writeFileSync(tmpFile, adapted);
        runSqlFile(tmpFile);
      } else {
        runSqlFile(fullPath);
      }
    }

    process.env.DATABASE_URL = `postgresql://${ownerUser}@127.0.0.1:${port}/postgres`;
    process.env.PG_SSL = 'false';
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-jwt-secret-minimum-32-characters-long!';
    process.env.GOOGLE_CLIENT_ID = clientId;

    const tokenMap = new Map([
      [
        makeFakeJwt('new-donor'),
        { payload: { sub: 'sub-donor-1', email: 'newdonor@example.com', email_verified: true, iss: 'https://accounts.google.com', aud: clientId, exp: futureExp, name: 'Hana Donor' } },
      ],
      [
        makeFakeJwt('existing-email-attacker'),
        { payload: { sub: 'sub-attacker-9', email: 'existing@example.com', email_verified: true, iss: 'https://accounts.google.com', aud: clientId, exp: futureExp, name: 'Attacker' } },
      ],
      [
        makeFakeJwt('existing-owner-google'),
        { payload: { sub: 'sub-owner-5', email: 'existing@example.com', email_verified: true, iss: 'https://accounts.google.com', aud: clientId, exp: futureExp, name: 'Real Owner' } },
      ],
      [
        makeFakeJwt('super-admin-google'),
        { payload: { sub: 'sub-super-1', email: 'boss@bloodlink.et', email_verified: true, iss: 'https://accounts.google.com', aud: clientId, exp: futureExp, name: 'Lead Super Admin' } },
      ],
      [
        makeFakeJwt('other-admin-attempt'),
        { payload: { sub: 'sub-other-2', email: 'other@bloodlink.et', email_verified: true, iss: 'https://accounts.google.com', aud: clientId, exp: futureExp, name: 'Other Admin' } },
      ],
    ]);

    pool = new Pool({ host: '127.0.0.1', port: Number(port), user: ownerUser, database: 'postgres' });
    db = new DatabaseService();
    redis = new RedisService();
    const tokens = new AuthTokenService(process.env.JWT_SECRET);
    const fayda = new FaydaMockService();
    const authGuard = new AuthGuardService(db, tokens);
    const sms = new SmsService();
    const googleAuth = new GoogleAuthService(makeStubOAuthClient(tokenMap));
    const controller = new AuthController(db, redis, tokens, fayda, authGuard, sms, googleAuth);

    // 1. Normal user cannot self-assign SUPER_ADMIN / ADMIN via Google Sign-In
    await assert.rejects(
      () => controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('new-donor'), role: 'SUPER_ADMIN' }),
      /restricted to/i,
    );
    await assert.rejects(
      () => controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('new-donor'), role: 'ADMIN' }),
      /restricted to/i,
    );

    // 2. Valid Google Sign-In creates DONOR with phone = NULL and donor_profiles row
    const first = await controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('new-donor'), role: 'DONOR' });
    assert.equal(first.isNewUser, true);
    assert.equal(first.user.role, 'DONOR');
    assert.equal(first.user.email, 'newdonor@example.com');
    assert.equal(first.user.phone, '');
    const dpCount = (await pool.query('SELECT COUNT(*)::int AS c FROM donor_profiles WHERE user_id = $1', [first.user.id])).rows[0].c;
    assert.equal(dpCount, 1);

    // 3. Re-login resolves by immutable google_sub (no duplicate user)
    const second = await controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('new-donor') });
    assert.equal(second.isNewUser, false);
    assert.equal(second.user.id, first.user.id);

    // 4. Anti-account-takeover: existing password account email CANNOT be auto-linked via Google
    await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_active)
       VALUES ('Existing User', 'existing@example.com', '+251911555555', 'scrypt:dummy:dummy', 'DONOR', TRUE)`,
    );
    await assert.rejects(
      () => controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('existing-email-attacker') }),
      /already exists.*link Google securely/i,
    );

    // 5. Authenticated explicit linking works only for matching email & unused google_sub
    const existingRow = (await pool.query("SELECT id, role, phone FROM users WHERE email = 'existing@example.com'")).rows[0];
    const ownerJwt = tokens.issueTokenPair(existingRow, 'web').accessToken;
    await assert.rejects(
      () => controller.linkGoogleAccount(makeReq('127.0.0.1', ownerJwt), { idToken: makeFakeJwt('new-donor') }),
      /already linked to another user/i,
    );
    const linked = await controller.linkGoogleAccount(makeReq('127.0.0.1', ownerJwt), { idToken: makeFakeJwt('existing-owner-google') });
    assert.equal(linked.linked, true);
    await assert.rejects(
      () => controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('existing-email-attacker') }),
      /already exists.*link Google securely/i,
    );

    // 6. Super Admin bootstrap safety guards
    await assert.rejects(
      () => runSuperAdminBootstrap({ BOOTSTRAP_SUPER_ADMIN_EMAIL: 'boss@bloodlink.et', BOOTSTRAP_GOOGLE_ID_TOKEN: makeFakeJwt('super-admin-google'), GOOGLE_CLIENT_ID: clientId }, { pool, googleAuth }),
      /BOOTSTRAP_CONFIRM/i,
    );
    await assert.rejects(
      () => runSuperAdminBootstrap({ BOOTSTRAP_CONFIRM: 'YES_CREATE_INITIAL_SUPER_ADMIN', BOOTSTRAP_SUPER_ADMIN_EMAIL: 'mismatch@bloodlink.et', BOOTSTRAP_GOOGLE_ID_TOKEN: makeFakeJwt('super-admin-google'), GOOGLE_CLIENT_ID: clientId }, { pool, googleAuth }),
      /does not match/i,
    );

    // 7. Initial Super Admin bootstrap creates account with verified Google identity & records immutable ledger
    const boot1 = await runSuperAdminBootstrap(
      {
        BOOTSTRAP_CONFIRM: 'YES_CREATE_INITIAL_SUPER_ADMIN',
        BOOTSTRAP_SUPER_ADMIN_EMAIL: 'boss@bloodlink.et',
        BOOTSTRAP_GOOGLE_ID_TOKEN: makeFakeJwt('super-admin-google'),
        GOOGLE_CLIENT_ID: clientId,
      },
      { pool, googleAuth },
    );
    assert.equal(boot1.status, 'CREATED');

    const superRow = (await pool.query('SELECT role, google_sub, email_verified FROM users WHERE id = $1', [boot1.userId])).rows[0];
    assert.equal(superRow.role, 'SUPER_ADMIN');
    assert.equal(superRow.google_sub, 'sub-super-1');
    assert.equal(superRow.email_verified, true);

    // 8. Re-running bootstrap is idempotent and refuses repeated escalation
    const boot2 = await runSuperAdminBootstrap(
      {
        BOOTSTRAP_CONFIRM: 'YES_CREATE_INITIAL_SUPER_ADMIN',
        BOOTSTRAP_SUPER_ADMIN_EMAIL: 'other@bloodlink.et',
        BOOTSTRAP_GOOGLE_ID_TOKEN: makeFakeJwt('other-admin-attempt'),
        GOOGLE_CLIENT_ID: clientId,
      },
      { pool, googleAuth },
    );
    assert.equal(boot2.status, 'ALREADY_BOOTSTRAPPED');
    assert.equal(boot2.userId, boot1.userId);
    const superCount = (await pool.query("SELECT COUNT(*)::int AS c FROM users WHERE role IN ('SUPER_ADMIN','SYSTEM_ADMIN')")).rows[0].c;
    assert.equal(superCount, 1);

    // 9. Bootstrapped Super Admin can sign in via Google and retains SUPER_ADMIN role
    const superLogin = await controller.googleSignIn(makeReq(), makeRes(), { idToken: makeFakeJwt('super-admin-google') });
    assert.equal(superLogin.isNewUser, false);
    assert.equal(superLogin.user.role, 'SUPER_ADMIN');
    assert.equal(superLogin.user.id, boot1.userId);

    // 10. Existing Super Admin check blocks bootstrap if ledger were cleared
    await pool.query("DELETE FROM system_bootstrap_events WHERE event_key = 'INITIAL_SUPER_ADMIN'");
    const boot3 = await runSuperAdminBootstrap(
      {
        BOOTSTRAP_CONFIRM: 'YES_CREATE_INITIAL_SUPER_ADMIN',
        BOOTSTRAP_SUPER_ADMIN_EMAIL: 'other@bloodlink.et',
        BOOTSTRAP_GOOGLE_ID_TOKEN: makeFakeJwt('other-admin-attempt'),
        GOOGLE_CLIENT_ID: clientId,
      },
      { pool, googleAuth },
    );
    assert.equal(boot3.status, 'SUPER_ADMIN_EXISTS');
  },
);
