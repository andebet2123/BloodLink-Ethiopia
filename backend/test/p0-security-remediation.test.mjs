import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const modulesDir = resolve(__dirname, '../src/modules');

test('SEC-01: AuthController blocks sandbox Fayda verification in production and checks result.verified', () => {
  const src = fs.readFileSync(resolve(modulesDir, 'auth.controller.ts'), 'utf8');
  const block = src.slice(src.indexOf('verifyFayda('), src.indexOf("@Get('auth/me')"));
  assert.match(block, /isProd \|\| mode !== 'sandbox'/);
  assert.match(block, /ServiceUnavailableException/);
  assert.match(block, /if \(!result\.verified/);
});

test('SEC-02: Donor screening, QR card, badges, and sync enforce explicit allow-list (blocks REQUESTER/VOLUNTEER)', () => {
  const elig = fs.readFileSync(resolve(modulesDir, 'eligibility.controller.ts'), 'utf8');
  const donors = fs.readFileSync(resolve(modulesDir, 'donors.controller.ts'), 'utf8');
  const sync = fs.readFileSync(resolve(modulesDir, 'sync.controller.ts'), 'utf8');
  assert.equal(/actor\.role === 'DONOR'/.test(elig), false);
  assert.match(elig, /requireDonorAccess\(actor, donorId\)/);
  assert.equal(/actor\.role === 'DONOR'/.test(donors), false);
  assert.match(donors, /requireDonorAccess\(actor, donorId\)/);
  assert.equal(/actor\.role === 'DONOR'/.test(sync), false);
  assert.match(sync, /canAccessDonorRecord\(actor, targetDonorId\)/);
});

test('SEC-03: PlatformController disables password-hash-check in production and enforces SUPER_ADMIN + rate limit', () => {
  const src = fs.readFileSync(resolve(modulesDir, 'platform.controller.ts'), 'utf8');
  const block = src.slice(src.indexOf('checkPasswordPolicy('));
  assert.match(block, /production/);
  assert.match(block, /NotFoundException/);
  assert.match(block, /authenticateRequest/);
  assert.match(block, /isSuperAdminRole/);
  assert.match(block, /checkRateLimit/);
});

test('SEC-04: Analytics, alerts, inventory, and match enforce facility scoping', () => {
  const ops = fs.readFileSync(resolve(modulesDir, 'ops.controller.ts'), 'utf8');
  const reqInv = fs.readFileSync(resolve(modulesDir, 'requests-inventory.controller.ts'), 'utf8');
  assert.match(ops, /requireAnyRole\(actor, \['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'MEDICAL_STAFF'\]\)/);
  assert.match(ops, /resolveScopedFacilityParam\(actor, facilityId\)/);
  assert.match(ops, /assertFacilityAccess\(actor, existingRes\.rows\[0\]\.facility_id\)/);
  assert.match(reqInv, /assertFacilityAccess\(actor, cur\.facility_id\)/);
  assert.match(reqInv, /resolveScopedFacilityParam\(actor, null\)/);
});

test('SEC-05: Payment webhook enforces header-only signature, freshness timestamp, replay ledger, and state machine', () => {
  const ops = fs.readFileSync(resolve(modulesDir, 'ops.controller.ts'), 'utf8');
  const block = ops.slice(ops.indexOf('async webhook('), ops.indexOf("@Get('payments')"));
  assert.equal(/\|\|\s*body\.signature|const\s+signature\s*=\s*body\.signature/.test(block), false);
  assert.match(block, /x-bloodlink-signature/);
  assert.match(block, /x-bloodlink-timestamp/);
  assert.match(block, /payment_webhook_events/);
  assert.match(block, /ALLOWED_WEBHOOK_TRANSITIONS/);
  assert.match(block, /ConflictException/);
});
