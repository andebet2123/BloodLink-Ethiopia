import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hmacSha256Hex, sha256Hex, validatePasswordStrength } from '../src/core/auth-and-security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('SEC-10: class-validator DTO classes exist and are wired into controllers', () => {
  const dtoSrc = read('backend/src/dto/security.dto.ts');
  for (const cls of [
    'RequestOtpDto',
    'VerifyOtpDto',
    'RegisterDto',
    'LoginDto',
    'LogoutDto',
    'RefreshDto',
    'ChangePasswordDto',
    'ForgotPasswordDto',
    'ResetPasswordDto',
    'UpdateAlertStatusDto',
    'UpdateUserRoleDto',
    'UpdateUserStatusDto',
    'ContactMessageDto',
    'InitiatePaymentDto',
  ]) {
    assert.match(dtoSrc, new RegExp(`export class ${cls}\\b`), `Missing DTO ${cls}`);
  }
  const authSrc = read('backend/src/modules/auth.controller.ts');
  assert.match(authSrc, /@Body\(\) body: RegisterDto/);
  assert.match(authSrc, /@Body\(\) body: LoginDto/);
  assert.match(authSrc, /@Body\(\) body: ResetPasswordDto/);
  const opsSrc = read('backend/src/modules/ops.controller.ts');
  assert.match(opsSrc, /@Body\(\) body: InitiatePaymentDto\)/);
  assert.match(opsSrc, /@Body\(\) body: UpdateAlertStatusDto/);
  const pubSrc = read('backend/src/modules/public.controller.ts');
  assert.match(pubSrc, /@Body\(\) body: ContactMessageDto/);
});

test('SEC-11: PATCH /notifications/:id/read scopes update to recipient user or role', () => {
  const opsSrc = read('backend/src/modules/ops.controller.ts');
  const start = opsSrc.indexOf("@Patch('notifications/:id/read')");
  const block = opsSrc.slice(start, start + 900);
  assert.match(block, /recipient_user_id = \$1/);
  assert.match(block, /recipient_role = \$3/);
  assert.match(block, /NotFoundException/);
});

test('SEC-12: register and reset-password enforce uniform validatePasswordStrength', () => {
  const authSrc = read('backend/src/modules/auth.controller.ts');
  const matches = authSrc.match(/validatePasswordStrength\(/g) || [];
  assert.ok(matches.length >= 3, `Expected >=3 validatePasswordStrength calls, found ${matches.length}`);
  assert.equal(validatePasswordStrength('simplepass').valid, false);
  assert.equal(validatePasswordStrength('Strong1!').valid, true);
});

test('SEC-13 & SEC-23: auth endpoints enforce rate limits, login lockout, and failed-auth audit logs', () => {
  const authSrc = read('backend/src/modules/auth.controller.ts');
  assert.match(authSrc, /enforceLimit\('auth-logout'/);
  assert.match(authSrc, /enforceLimit\('auth-refresh'/);
  assert.match(authSrc, /enforceLimit\('auth-reset'/);
  assert.match(authSrc, /auth-login-account/);
  assert.match(authSrc, /FAILED_LOGIN/);
  assert.match(authSrc, /FAILED_OTP_VERIFY/);
  assert.match(authSrc, /FAILED_PASSWORD_RESET/);
});

test('SEC-14, SEC-16 & SEC-17: NestJS configures trust proxy, security headers, x-powered-by off, and body limits', () => {
  const mainSrc = read('backend/src/main.ts');
  assert.match(mainSrc, /disable\('x-powered-by'\)/);
  assert.match(mainSrc, /X-Content-Type-Options/);
  assert.match(mainSrc, /X-Frame-Options/);
  assert.match(mainSrc, /Referrer-Policy/);
  assert.match(mainSrc, /Permissions-Policy/);
  assert.match(mainSrc, /trust proxy/);
  assert.match(mainSrc, /bodyParser:\s*false/);
  assert.match(mainSrc, /limit:\s*'4mb'/);
  assert.match(mainSrc, /limit:\s*'1mb'/);
});

test('SEC-15: Redis prod config sets maxmemory, disables dangerous commands, and includes ACL template', () => {
  const composeProd = read('infra/docker-compose.prod.yml');
  assert.match(composeProd, /--maxmemory/);
  assert.match(composeProd, /allkeys-lru/);
  assert.match(composeProd, /--rename-command.*FLUSHALL/);
  assert.match(composeProd, /--rename-command.*CONFIG/);
  assert.match(composeProd, /--rename-command.*EVAL/);
  const acl = read('infra/redis/users.acl.example');
  assert.match(acl, /user default off/);
  assert.match(acl, /bloodlink_app/);
  assert.match(acl, /-\@dangerous/);
});

test('SEC-19: hmacSha256Hex produces keyed digest distinct from plain sha256Hex and auth uses it', () => {
  const plain = sha256Hex('+251911223344:123456');
  const keyedA = hmacSha256Hex('+251911223344:123456', 'secret-a');
  const keyedB = hmacSha256Hex('+251911223344:123456', 'secret-b');
  assert.notEqual(keyedA, plain);
  assert.notEqual(keyedA, keyedB);
  const authSrc = read('backend/src/modules/auth.controller.ts');
  assert.match(authSrc, /hmacSha256Hex\(`\$\{phone\}:\$\{otp\}`\)/);
  assert.match(authSrc, /hmacSha256Hex\(rawToken\)/);
});

test('SEC-20: PATCH /admin/users/:id/status blocks self-deactivation', () => {
  const adminSrc = read('backend/src/modules/admin.controller.ts');
  assert.match(adminSrc, /id === actor\.id && !body\.isActive/);
});

test('SEC-21 & SEC-22: payments validate facilityId and reports require explicit staff/admin roles', () => {
  const opsSrc = read('backend/src/modules/ops.controller.ts');
  assert.match(opsSrc, /SELECT id FROM facilities WHERE id = \$1 AND deleted_at IS NULL AND is_active = TRUE/);
  const sumBlock = opsSrc.slice(opsSrc.indexOf("@Get('reports/summary')"), opsSrc.indexOf("@Get('reports/export')"));
  assert.match(sumBlock, /requireAnyRole\(actor, \['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF'\]\)/);
  const expBlock = opsSrc.slice(opsSrc.indexOf("@Get('reports/export')"));
  assert.match(expBlock, /requireAnyRole\(actor, \['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF'\]\)/);
});

test('SEC-24: detached legacy matching and inventory controllers are removed', () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'backend/src/modules/matching.controller.ts')), false);
  assert.equal(fs.existsSync(path.join(rootDir, 'backend/src/modules/inventory.controller.ts')), false);
});
