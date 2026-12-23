import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gregorianToEthiopian, renderPrivacySafeNotification } from '../src/core/localization.mjs';
import {
  AuthTokenService,
  OtpService,
  QrCardService,
  FaydaMockService,
  hasPermission,
} from '../src/core/auth-and-security.mjs';
import { computeEarnedBadges, PdppService } from '../src/core/pdpp-and-badges.mjs';

describe('Localization & Privacy Templates', () => {
  it('converts Ethiopian New Year 2026-09-11 accurately to Meskerem 1, 2019 EC', () => {
    const ec = gregorianToEthiopian('2026-09-11T00:00:00Z');
    assert.equal(ec.year, 2019);
    assert.equal(ec.month, 1);
    assert.equal(ec.day, 1);
    assert.equal(ec.monthNameAm, 'መስከረም');
  });

  it('renders Amharic & English private counseling notice with NO sensitive TTI terms', () => {
    const am = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'am');
    const en = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'en');
    assert.equal(am.privacyVerified, true);
    assert.equal(en.privacyVerified, true);
    assert.ok(!/hiv|reactive|positive/i.test(en.body));
  });
});

describe('Auth, OTP, QR Offline Card, RBAC, Fayda & PDPP', () => {
  it('issues 15m access / 30d refresh JWT and rotates refresh token', () => {
    const svc = new AuthTokenService('test-secret');
    const pair = svc.issueTokenPair({ id: 'u1', role: 'DONOR', phone: '+251911100001' });
    assert.equal(pair.expiresInSeconds, 900);
    assert.equal(pair.refreshExpiresInSeconds, 30 * 24 * 60 * 60);
    const rotated = svc.rotateRefreshToken(pair.refreshToken);
    assert.ok(rotated.accessToken);
    assert.throws(() => svc.rotateRefreshToken(pair.refreshToken), /revoked/);
  });

  it('validates Ethiopian phone OTP flow', () => {
    const otp = new OtpService();
    assert.throws(() => otp.requestOtp('+15551234567'), /Invalid Ethiopian phone/);
    const req = otp.requestOtp('+251911100001', { fixedCodeForTest: '482910' });
    assert.equal(req.channel, 'MOCK_SMS');
    assert.equal(otp.verifyOtp('+251911100001', '482910'), true);
    assert.throws(() => otp.verifyOtp('+251911100001', '482910'), /No active OTP/);
  });

  it('signs and verifies offline QR donor card without TTI/PII leaks', () => {
    const qr = new QrCardService('qr-secret');
    const issued = qr.issueCard({
      donorCode: 'BL-ET-0001',
      bloodTypeVerified: false,
      selfReportedBloodType: 'O-',
      verifiedBloodType: 'UNKNOWN',
      deferralStatus: 'ELIGIBLE',
      qrPublicToken: 'QR-TOK-1',
    });
    const decoded = qr.verifyCard(issued.qrString);
    assert.equal(decoded.bt, 'UNVERIFIED');
    assert.equal(decoded.dc, 'BL-ET-0001');
  });

  it('checks RBAC matrix and Fayda sandbox hash', () => {
    assert.equal(hasPermission('DONOR', 'inventory:tti'), false);
    assert.equal(hasPermission('LAB_TECH', 'inventory:tti'), true);
    const fayda = new FaydaMockService();
    const ok = fayda.verifySandboxFan('123456789012');
    assert.equal(ok.verified, true);
    assert.ok(!ok.faydaRefHash.includes('123456789012'));
  });

  it('awards milestones (1, 5, 10, 25, 50) and handles PDPP anonymization', () => {
    const badges = computeEarnedBadges(12, 'BL-ET-0001');
    assert.deepEqual(badges.map((b) => b.milestoneCount), [1, 5, 10]);

    const pdpp = new PdppService();
    const anon = pdpp.anonymiseDonorRecords({
      user: { id: 'u-del', phone: '+251911999999', role: 'DONOR', isActive: true },
      donor: { donorCode: 'BL-DEL', fullName: 'Test Donor', homeLocation: { lat: 9, lon: 38 } },
    });
    assert.equal(anon.user.isActive, false);
    assert.ok(anon.user.phone.startsWith('anon_'));
    assert.equal(anon.donor.homeLocation, null);
  });
});
