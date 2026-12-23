import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../src/core/totp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

test('SEC-18: TOTP generates and verifies RFC 6238 codes with ±1 step window', () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]+$/);
  const now = 1_765_000_000_000;
  const codeNow = generateTotpCode(secret, now);
  assert.match(codeNow, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, codeNow, { timeMs: now, window: 1 }), true);
  assert.equal(verifyTotpCode(secret, codeNow, { timeMs: now + 30_000, window: 1 }), true);
  assert.equal(verifyTotpCode(secret, codeNow, { timeMs: now + 120_000, window: 1 }), false);
  assert.equal(verifyTotpCode(secret, '000000', { timeMs: now, window: 0 }), codeNow === '000000');

  const uri = buildOtpAuthUri({ account: 'admin@bloodlink.et', secret });
  assert.match(uri, /^otpauth:\/\/totp\/BloodLink%20Ethiopia/);
  assert.match(uri, new RegExp(`secret=${secret}`));
});

test('SEC-18: AES-256-GCM MFA secret encryption roundtrips and rejects tampering', () => {
  const secret = generateTotpSecret();
  const enc = encryptMfaSecret(secret, 'test-mfa-key-32-chars-minimum-ok');
  assert.notEqual(enc, secret);
  assert.match(enc, /^v1:/);
  assert.equal(decryptMfaSecret(enc, 'test-mfa-key-32-chars-minimum-ok'), secret);
  assert.throws(() => decryptMfaSecret(enc, 'wrong-key-value-that-should-fail'));
  const tampered = enc.slice(0, -2) + (enc.endsWith('aa') ? 'bb' : 'aa');
  assert.throws(() => decryptMfaSecret(tampered, 'test-mfa-key-32-chars-minimum-ok'));
});

test('SEC-18: recovery codes are unique, formatted, and hashed via HMAC', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  assert.match(codes[0], /^[0-9A-F]{5}-[0-9A-F]{5}$/);
  const h1 = hashRecoveryCode(codes[0]);
  const h2 = hashRecoveryCode(codes[0].toLowerCase());
  assert.equal(h1, h2);
  assert.notEqual(h1, codes[0]);
});

test('SEC-18: migration 007, AuthController MFA routes, and prod Compose mount exist', () => {
  const mig = fs.readFileSync(path.join(rootDir, 'backend/db/migrations/007_admin_totp_mfa.sql'), 'utf8');
  assert.match(mig, /mfa_enabled/);
  assert.match(mig, /mfa_secret_encrypted/);
  assert.match(mig, /mfa_recovery_hashes/);
  const auth = fs.readFileSync(path.join(rootDir, 'backend/src/modules/auth.controller.ts'), 'utf8');
  assert.match(auth, /@Post\('auth\/mfa\/enroll'\)/);
  assert.match(auth, /@Post\('auth\/mfa\/verify-enroll'\)/);
  assert.match(auth, /@Post\('auth\/mfa\/disable'\)/);
  assert.match(auth, /FAILED_MFA_LOGIN/);
  const compose = fs.readFileSync(path.join(rootDir, 'infra/docker-compose.prod.yml'), 'utf8');
  assert.match(compose, /007_admin_totp_mfa\.sql/);
});
