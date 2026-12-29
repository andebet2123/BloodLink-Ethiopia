import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(__dirname, '../src');

test('RegisterPage implements secure two-step SMS OTP verification with resend countdown and phone-change reset', () => {
  const src = fs.readFileSync(path.join(webSrc, 'pages/AuthPages.tsx'), 'utf8');

  // Sends OTP with purpose REGISTER via backend endpoint
  assert.match(src, /apiRequest\('\/auth\/otp\/request'/);
  assert.match(src, /purpose:\s*'REGISTER'/);

  // Verifies 6-digit OTP via dedicated registration endpoint (not LOGIN endpoint)
  assert.match(src, /apiRequest\('\/auth\/register\/otp\/verify'/);
  assert.match(src, /maxLength=\{6\}/);
  assert.match(src, /inputMode="numeric"/);
  assert.match(src, /autoComplete="one-time-code"/);

  // Resend countdown timer present
  assert.match(src, /resendSeconds/);
  assert.match(src, /Resend \(\$\{resendSeconds\}s\)/);

  // Locks phone when verified and resets verification when phone changes
  assert.match(src, /readOnly=\{isPhoneVerified\}/);
  assert.match(src, /resetPhoneVerification/);
  assert.match(src, /Change phone/);

  // Blocks registration until phone is verified and passes phoneVerificationToken
  assert.match(src, /disabled=\{loading \|\| !isPhoneVerified\}/);
  assert.match(src, /registerAccount\(\{ \.\.\.form, phoneVerificationToken: verificationToken \}\)/);

  // Clear distinction for non-production mock mode (never claims fake SMS delivery)
  assert.match(src, /MOCK_NOT_SENT/);
  assert.match(src, /no real SMS sent/i);

  // Still preserves PasswordInput + Confirm Password without sending confirmPassword
  assert.match(src, /<PasswordInput id="reg-pw"/);
  assert.match(src, /<PasswordInput id="reg-pw-confirm"/);
  const formInit = src.slice(src.indexOf('const [form, setForm]'), src.indexOf('const [confirmPassword'));
  assert.equal(/confirmPassword/.test(formInit), false);
});

test('Register OTP CSS classes exist for responsive desktop & mobile layout', () => {
  const css = fs.readFileSync(path.join(webSrc, 'styles/global.css'), 'utf8');
  assert.match(css, /\.otp-verify-row/);
  assert.match(css, /\.otp-verify-box/);
  assert.match(css, /\.otp-input/);
  assert.match(css, /\.otp-verified-badge/);
  assert.match(css, /@media \(max-width: 480px\)/);
});
