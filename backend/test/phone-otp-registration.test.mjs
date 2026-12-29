import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  AuthTokenService,
  FaydaMockService,
  hmacSha256Hex,
  isValidEthiopianPhone,
  normalizeEthiopianPhone,
  timingSafeHexEqual,
} from '../src/core/auth-and-security.mjs';
import { SmsService } from '../dist/infrastructure/sms.service.js';
import { GoogleAuthService } from '../dist/infrastructure/google-auth.service.js';
import { DatabaseService } from '../dist/infrastructure/database.service.js';
import { RedisService } from '../dist/infrastructure/redis.service.js';
import { AuthGuardService } from '../dist/infrastructure/auth-guard.service.js';
import { AuthController } from '../dist/modules/auth.controller.js';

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

function makeRes() {
  const headers = {};
  return {
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
  };
}

function makeReq(ip = '127.0.0.1') {
  return { ip, headers: {} };
}

test('Ethiopian phone normalization and validation (+2519 / +2517 / 09 / 07)', () => {
  assert.equal(normalizeEthiopianPhone('+251911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('+251 711-234-567'), '+251711234567');
  assert.equal(normalizeEthiopianPhone('0911234567'), '+251911234567');
  assert.equal(normalizeEthiopianPhone('0711234567'), '+251711234567');
  assert.equal(normalizeEthiopianPhone('251911234567'), '+251911234567');

  assert.equal(isValidEthiopianPhone(normalizeEthiopianPhone('+251911234567')), true);
  assert.equal(isValidEthiopianPhone(normalizeEthiopianPhone('0711234567')), true);
  assert.equal(isValidEthiopianPhone(normalizeEthiopianPhone('+15551234567')), false);
  assert.equal(isValidEthiopianPhone(normalizeEthiopianPhone('+251811234567')), false);
  assert.equal(isValidEthiopianPhone(normalizeEthiopianPhone('0911234')), false);
});

test('timingSafeHexEqual performs strict hex constant-time comparison', () => {
  const a = hmacSha256Hex('+251911234567:123456', 'test-secret-key-32-chars-minimum!');
  const b = hmacSha256Hex('+251911234567:123456', 'test-secret-key-32-chars-minimum!');
  const c = hmacSha256Hex('+251911234567:654321', 'test-secret-key-32-chars-minimum!');
  assert.equal(timingSafeHexEqual(a, b), true);
  assert.equal(timingSafeHexEqual(a, c), false);
  assert.equal(timingSafeHexEqual(a, ''), false);
  assert.equal(timingSafeHexEqual(a, 'zz'.repeat(32)), false);
});

test('SmsService fails closed in production, forbids mock in prod, and calls real provider APIs properly', async () => {
  // Production with no provider configured -> fail closed (503)
  const svcNoProd = new SmsService();
  await assert.rejects(
    () =>
      svcNoProd.sendOtp(
        { to: '+251911234567', code: '123456', purpose: 'REGISTER', locale: 'en' },
        { NODE_ENV: 'production' },
      ),
    /not configured/i,
  );

  // Production with SMS_PROVIDER=mock -> still fail closed (forbidden)
  await assert.rejects(
    () =>
      svcNoProd.sendOtp(
        { to: '+251911234567', code: '123456', purpose: 'REGISTER', locale: 'en' },
        { NODE_ENV: 'production', SMS_PROVIDER: 'mock' },
      ),
    /not configured/i,
  );

  // Non-production mock returns status MOCK (never claims SENT)
  const mockRes = await svcNoProd.sendOtp(
    { to: '+251911234567', code: '123456', purpose: 'REGISTER', locale: 'en' },
    { NODE_ENV: 'test', SMS_PROVIDER: 'mock' },
  );
  assert.equal(mockRes.provider, 'mock');
  assert.equal(mockRes.status, 'MOCK');

  // AfroMessage HTTP request contract (stubbed fetch — zero network calls)
  let captured = null;
  const afroSvc = new SmsService(async (url, opts) => {
    captured = { url, opts };
    return new Response(JSON.stringify({ acknowledge: 'success', response: { message_id: 'afro-123' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const afroRes = await afroSvc.sendOtp(
    { to: '+251911234567', code: '654321', purpose: 'REGISTER', locale: 'am' },
    { NODE_ENV: 'production', SMS_PROVIDER: 'afromessage', AFROMESSAGE_API_KEY: 'test-key-only', AFROMESSAGE_SENDER_ID: 'BloodLink' },
  );
  assert.equal(afroRes.provider, 'afromessage');
  assert.equal(afroRes.status, 'SENT');
  assert.equal(afroRes.messageId, 'afro-123');
  assert.equal(captured.opts.headers.Authorization, 'Bearer test-key-only');
  assert.match(captured.opts.body, /\+251911234567/);

  // Twilio HTTP request contract (stubbed fetch)
  let twilioCaptured = null;
  const twilioSvc = new SmsService(async (url, opts) => {
    twilioCaptured = { url, opts };
    return new Response(JSON.stringify({ sid: 'SM12345' }), { status: 201 });
  });
  const twRes = await twilioSvc.sendOtp(
    { to: '+251711234567', code: '112233', purpose: 'REGISTER', locale: 'en' },
    {
      NODE_ENV: 'production',
      SMS_PROVIDER: 'twilio',
      TWILIO_ACCOUNT_SID: 'ACtest',
      TWILIO_AUTH_TOKEN: 'toktest',
      TWILIO_FROM_NUMBER: '+15005550006',
    },
  );
  assert.equal(twRes.provider, 'twilio');
  assert.equal(twRes.status, 'SENT');
  assert.equal(twRes.messageId, 'SM12345');
  assert.match(twilioCaptured.url, /api\.twilio\.com\/2010-04-01\/Accounts\/ACtest\/Messages\.json/);

  // Generic webhook enforces HTTPS in production
  const whSvc = new SmsService();
  await assert.rejects(
    () =>
      whSvc.sendOtp(
        { to: '+251911234567', code: '123456', purpose: 'REGISTER' },
        { NODE_ENV: 'production', SMS_PROVIDER: 'webhook', SMS_WEBHOOK_URL: 'http://insecure.example.com/sms' },
      ),
    /HTTPS/i,
  );
});

test('Migration 009 is additive, creates hashed token columns, and grants bloodlink_app', () => {
  const sql = fs.readFileSync(path.join(migrationsDir, '009_phone_otp_verification.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS verification_token_hash VARCHAR\(128\) UNIQUE/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS sms_status VARCHAR\(24\)/);
  assert.equal(/DROP TABLE|DROP COLUMN|TRUNCATE/i.test(sql), false);
  assert.equal(/otp_code|plaintext_otp/i.test(sql), false);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON otp_challenges TO bloodlink_app/);
});

test(
  'Real PostgreSQL integration: Phone OTP registration enforcement, hashing, cooldown, expiry, single-use, and phone-change block',
  { skip: !hasLocalPg && 'Local PostgreSQL binaries not installed' },
  async (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodlink-otp-test-'));
    const dataDir = path.join(tmpDir, 'data');
    const sockDir = path.join(tmpDir, 'sock');
    fs.mkdirSync(sockDir, { recursive: true });
    const port = String(56000 + Math.floor(Math.random() * 3000));
    const ownerUser = 'bloodlink_owner';
    const prevEnv = {
      DATABASE_URL: process.env.DATABASE_URL,
      PG_SSL: process.env.PG_SSL,
      NODE_ENV: process.env.NODE_ENV,
      JWT_SECRET: process.env.JWT_SECRET,
      SMS_PROVIDER: process.env.SMS_PROVIDER,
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
    process.env.SMS_PROVIDER = 'mock';

    pool = new Pool({ host: '127.0.0.1', port: Number(port), user: ownerUser, database: 'postgres' });
    db = new DatabaseService();
    redis = new RedisService();
    const tokens = new AuthTokenService(process.env.JWT_SECRET);
    const fayda = new FaydaMockService();
    const authGuard = new AuthGuardService(db, tokens);
    const sms = new SmsService();
    const googleAuth = new GoogleAuthService();
    const controller = new AuthController(db, redis, tokens, fayda, authGuard, sms, googleAuth);

    // 1. Register WITHOUT phoneVerificationToken is rejected & no user is created
    await assert.rejects(
      () =>
        controller.register(makeReq(), makeRes(), {
          fullName: 'No OTP User',
          email: 'nootp@example.com',
          phone: '+251911000101',
          password: 'StrongPassword#1',
          role: 'DONOR',
          phoneVerificationToken: '',
        }),
      /must be verified via SMS OTP/i,
    );
    assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c, 0);

    // 2. Request OTP normalizes local 09 format -> +2519, hashes OTP (never plaintext!)
    const req1 = await controller.requestOtp(makeReq('10.0.0.1'), { phone: '0911000101', purpose: 'REGISTER', locale: 'en' });
    assert.equal(req1.phone, '+251911000101');
    assert.equal(req1.deliveryStatus, 'MOCK_NOT_SENT');
    assert.match(req1.devOtp, /^\d{6}$/);

    const chRow = (await pool.query('SELECT otp_hash, sms_status FROM otp_challenges WHERE phone = $1', ['+251911000101'])).rows[0];
    assert.equal(chRow.sms_status, 'MOCK');
    assert.notEqual(chRow.otp_hash, req1.devOtp);
    assert.equal(chRow.otp_hash.includes(req1.devOtp), false);
    assert.equal(chRow.otp_hash, hmacSha256Hex(`+251911000101:${req1.devOtp}`));

    // 3. Resend cooldown (60s) enforced
    await assert.rejects(
      () => controller.requestOtp(makeReq('10.0.0.1'), { phone: '+251911000101', purpose: 'REGISTER' }),
      /wait \d+s/i,
    );

    // 4. Cross-purpose protection: REGISTER OTP cannot be used for LOGIN
    await assert.rejects(
      () => controller.verifyOtp(makeReq('10.0.0.1'), makeRes(), { phone: '+251911000101', otp: req1.devOtp }),
      /No active OTP challenge/i,
    );

    // 5. Wrong OTP increments attempts; max attempts (5) locks out challenge
    await assert.rejects(
      () => controller.verifyRegisterOtp(makeReq('10.0.0.1'), { phone: '+251911000101', otp: req1.devOtp === '000000' ? '111111' : '000000' }),
      /Invalid OTP/i,
    );
    const afterWrong = (await pool.query('SELECT attempts FROM otp_challenges WHERE phone = $1', ['+251911000101'])).rows[0];
    assert.equal(afterWrong.attempts, 1);

    // 6. Valid OTP returns single-use verificationToken & does NOT create user yet
    const verified = await controller.verifyRegisterOtp(makeReq('10.0.0.1'), { phone: '0911000101', otp: req1.devOtp });
    assert.equal(verified.verified, true);
    assert.equal(verified.phone, '+251911000101');
    assert.ok(verified.verificationToken.length >= 20);
    assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c, 0);

    // Token is stored ONLY as a cryptographic hash in DB
    const storedTok = (await pool.query('SELECT verification_token_hash FROM otp_challenges WHERE phone = $1', ['+251911000101'])).rows[0];
    assert.notEqual(storedTok.verification_token_hash, verified.verificationToken);
    assert.equal(storedTok.verification_token_hash.includes(verified.verificationToken), false);

    // 7. Phone-number change CANNOT bypass verification
    await assert.rejects(
      () =>
        controller.register(makeReq('10.0.0.1'), makeRes(), {
          fullName: 'Bypass Attempt',
          email: 'bypass@example.com',
          phone: '+251711999999',
          password: 'StrongPassword#1',
          role: 'DONOR',
          phoneVerificationToken: verified.verificationToken,
        }),
      /invalid, already used, or does not match/i,
    );
    assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c, 0);

    // 8. Valid registration creates user with phone_verified = TRUE and donor profile
    const created = await controller.register(makeReq('10.0.0.1'), makeRes(), {
      fullName: 'Abebe Donor',
      email: 'abebe.otp@example.com',
      phone: '+251911000101',
      password: 'StrongPassword#1',
      role: 'DONOR',
      phoneVerificationToken: verified.verificationToken,
    });
    assert.equal(created.user.phone, '+251911000101');
    assert.ok(created.accessToken);
    const dbUser = (await pool.query('SELECT phone_verified, phone_verified_at FROM users WHERE id = $1', [created.user.id])).rows[0];
    assert.equal(dbUser.phone_verified, true);
    assert.ok(dbUser.phone_verified_at);

    // 9. Single-use enforcement: replaying consumed verificationToken fails
    await assert.rejects(
      () =>
        controller.register(makeReq('10.0.0.1'), makeRes(), {
          fullName: 'Replay User',
          email: 'replay@example.com',
          phone: '+251911000101',
          password: 'StrongPassword#1',
          role: 'DONOR',
          phoneVerificationToken: verified.verificationToken,
        }),
      /invalid, already used, or does not match/i,
    );

    // 10. Expired OTP challenge is rejected
    const expiredPhone = '+251711000202';
    const expReq = await controller.requestOtp(makeReq('10.0.0.2'), { phone: expiredPhone, purpose: 'REGISTER' });
    await pool.query("UPDATE otp_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE phone = $1", [expiredPhone]);
    await assert.rejects(
      () => controller.verifyRegisterOtp(makeReq('10.0.0.2'), { phone: expiredPhone, otp: expReq.devOtp }),
      /expired/i,
    );

    // 11. Attempt-limit lockout enforced (5 wrong tries consumes challenge)
    const lockPhone = '+251711000303';
    const lockReq = await controller.requestOtp(makeReq('10.0.0.3'), { phone: lockPhone, purpose: 'REGISTER' });
    const badCode = lockReq.devOtp === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) {
      await assert.rejects(
        () => controller.verifyRegisterOtp(makeReq('10.0.0.3'), { phone: lockPhone, otp: badCode }),
        /Invalid OTP/i,
      );
    }
    await assert.rejects(
      () => controller.verifyRegisterOtp(makeReq('10.0.0.3'), { phone: lockPhone, otp: lockReq.devOtp }),
      /No active registration OTP challenge|max attempts/i,
    );

    // 12. Duplicate phone request rejected before wasting SMS credits
    await assert.rejects(
      () => controller.requestOtp(makeReq('10.0.0.4'), { phone: '+251911000101', purpose: 'REGISTER' }),
      /already exists/i,
    );
  },
);
