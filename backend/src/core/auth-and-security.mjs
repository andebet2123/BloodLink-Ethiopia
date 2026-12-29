/**
 * BloodLink Ethiopia — Auth (Phone + OTP, JWT 15m/30d), RBAC, QR Signer, Fayda Mock
 * Uses Node.js built-in `crypto` (zero external deps, HS256 JWT compatible with NestJS JwtService).
 */

import crypto from 'node:crypto';

export const ROLES = Object.freeze({
  SUPER_ADMIN: 'SUPER_ADMIN',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
  ADMIN: 'ADMIN',
  HOSPITAL_ADMIN: 'HOSPITAL_ADMIN',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
  BLOOD_BANK_ADMIN: 'BLOOD_BANK_ADMIN',
  BLOOD_BANK_STAFF: 'BLOOD_BANK_STAFF',
  MEDICAL_STAFF: 'MEDICAL_STAFF',
  LAB_TECH: 'LAB_TECH',
  DONOR: 'DONOR',
  REQUESTER: 'REQUESTER',
  VOLUNTEER: 'VOLUNTEER',
});

export const PUBLIC_REGISTERABLE_ROLES = Object.freeze(['DONOR', 'REQUESTER', 'VOLUNTEER']);

export const RBAC_PERMISSIONS = Object.freeze({
  SUPER_ADMIN: ['*'],
  SYSTEM_ADMIN: ['*'],
  ADMIN: [
    'users:read', 'users:manage_ops', 'facilities:read', 'drives:read', 'drives:write',
    'inventory:read', 'requests:read', 'requests:match', 'rules:read', 'audit:read',
    'contact:read', 'contact:update', 'analytics:read', 'calendar:read',
  ],
  HOSPITAL_ADMIN: [
    'requests:read', 'requests:create', 'inventory:read', 'drives:read',
    'facilities:read', 'analytics:read', 'users:read_facility', 'calendar:read',
  ],
  HOSPITAL_STAFF: ['requests:read', 'requests:create', 'inventory:read', 'drives:read', 'facilities:read', 'calendar:read'],
  BLOOD_BANK_ADMIN: [
    'drives:read', 'drives:write', 'appointments:checkin', 'inventory:read', 'inventory:collect',
    'inventory:transition', 'requests:read', 'requests:match', 'rules:read', 'rules:write',
    'audit:read', 'facilities:read', 'analytics:read', 'calendar:read',
  ],
  BLOOD_BANK_STAFF: ['drives:read', 'appointments:checkin', 'inventory:read', 'inventory:collect', 'requests:read', 'calendar:read'],
  MEDICAL_STAFF: [
    'inventory:read', 'inventory:collect', 'inventory:tti', 'donor:verify_blood_type',
    'appointments:checkin', 'drives:read', 'requests:read', 'calendar:read',
  ],
  LAB_TECH: ['inventory:read', 'inventory:tti', 'donor:verify_blood_type', 'drives:read', 'calendar:read'],
  DONOR: ['donor:self', 'appointments:book', 'pdpp:self', 'drives:read', 'facilities:read', 'calendar:read'],
  REQUESTER: ['requests:self', 'requests:create', 'drives:read', 'facilities:read', 'pdpp:self', 'calendar:read'],
  VOLUNTEER: ['volunteer:self', 'drives:read', 'facilities:read', 'pdpp:self', 'calendar:read'],
});

export function isSuperAdminRole(role) {
  return role === ROLES.SUPER_ADMIN || role === ROLES.SYSTEM_ADMIN;
}

export function isAdminRole(role) {
  return role === ROLES.ADMIN;
}

export const ADMIN_MANAGEABLE_ROLES = Object.freeze([
  ROLES.BLOOD_BANK_ADMIN,
  ROLES.BLOOD_BANK_STAFF,
  ROLES.HOSPITAL_ADMIN,
  ROLES.HOSPITAL_STAFF,
  ROLES.MEDICAL_STAFF,
  ROLES.LAB_TECH,
  ROLES.DONOR,
  ROLES.REQUESTER,
  ROLES.VOLUNTEER,
]);

/**
 * Hierarchical RBAC management guard:
 *  - SUPER_ADMIN / SYSTEM_ADMIN can manage all roles (including ADMIN)
 *  - ADMIN can ONLY manage lower operational roles (never SUPER_ADMIN or another ADMIN)
 */
export function canManageTargetRole(actorRole, targetRole) {
  if (isSuperAdminRole(actorRole)) return true;
  if (isAdminRole(actorRole)) {
    return ADMIN_MANAGEABLE_ROLES.includes(targetRole);
  }
  return false;
}

export function validatePasswordStrength(password) {
  const value = String(password || '');
  const checks = {
    minLength: value.length >= 8,
    hasDigit: /\d/.test(value),
    hasSpecial: /[^A-Za-z0-9\s]/.test(value),
  };
  return {
    valid: checks.minLength && checks.hasDigit && checks.hasSpecial,
    checks,
  };
}

export function hashPassword(password) {
  const value = String(password || '');
  if (value.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hexDigest, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class RateLimiter {
  constructor({ windowMs = 60_000, maxRequests = 30 } = {}) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.hits = new Map();
  }

  check(key, nowMs = Date.now()) {
    const windowStart = nowMs - this.windowMs;
    const list = (this.hits.get(key) || []).filter((ts) => ts > windowStart);
    if (list.length >= this.maxRequests) {
      return { allowed: false, retryAfterSeconds: Math.ceil((list[0] + this.windowMs - nowMs) / 1000) };
    }
    list.push(nowMs);
    this.hits.set(key, list);
    return { allowed: true, remaining: this.maxRequests - list.length };
  }
}

export function hasPermission(role, permission) {
  const perms = RBAC_PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}

export function normalizeEthiopianPhone(phone) {
  const cleaned = String(phone || '').trim().replace(/[\s\-()]/g, '');
  if (/^\+251[79][0-9]{8}$/.test(cleaned)) return cleaned;
  if (/^251[79][0-9]{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^0[79][0-9]{8}$/.test(cleaned)) return `+251${cleaned.slice(1)}`;
  return cleaned;
}

export function isValidEthiopianPhone(phone) {
  return /^\+251[79][0-9]{8}$/.test(String(phone || ''));
}

export function timingSafeHexEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length || !/^[a-f0-9]+$/i.test(sa) || !/^[a-f0-9]+$/i.test(sb)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(sa, 'hex'), Buffer.from(sb, 'hex'));
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * SEC-19: Keyed HMAC-SHA256 for OTP challenges and password-reset tokens.
 */
export function hmacSha256Hex(value, secret = process.env.JWT_SECRET) {
  const key = secret || 'bloodlink-ethiopia-dev-secret-change-in-prod';
  return crypto.createHmac('sha256', key).update(String(value)).digest('hex');
}

export class AuthTokenService {
  constructor(secret = process.env.JWT_SECRET) {
    if (!secret) {
      if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
        throw new Error('JWT_SECRET environment variable is mandatory in production');
      }
      secret = 'bloodlink-ethiopia-dev-secret-change-in-prod';
    }
    this.secret = secret;
    this.accessTtlSeconds = 15 * 60; // 15 minutes
    this.refreshTtlSeconds = 30 * 24 * 60 * 60; // 30 days
    this.refreshStore = new Map(); // tokenHash -> metadata
  }

  signJwt(payload, expiresInSeconds, now = new Date()) {
    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + expiresInSeconds;
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = base64UrlEncode(JSON.stringify({ ...payload, iat, exp }));
    const signature = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(`${header}.${body}`).digest(),
    );
    return `${header}.${body}.${signature}`;
  }

  verifyJwt(token, now = new Date()) {
    if (!token || typeof token !== 'string') throw new Error('Missing JWT');
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Malformed JWT');
    const [header, body, sig] = parts;
    const expected = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(`${header}.${body}`).digest(),
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      throw new Error('Invalid JWT signature');
    }
    const payload = JSON.parse(base64UrlDecode(body));
    const nowSec = Math.floor(now.getTime() / 1000);
    if (payload.exp <= nowSec) {
      throw new Error('JWT expired');
    }
    return payload;
  }

  issueTokenPair(user, deviceId = 'default', now = new Date()) {
    const accessToken = this.signJwt(
      { sub: user.id, role: user.role, phone: user.phone, type: 'access' },
      this.accessTtlSeconds,
      now,
    );
    const jti = crypto.randomUUID();
    const refreshToken = this.signJwt(
      { sub: user.id, jti, type: 'refresh' },
      this.refreshTtlSeconds,
      now,
    );
    this.refreshStore.set(sha256Hex(refreshToken), {
      userId: user.id,
      role: user.role,
      phone: user.phone,
      deviceId,
      revokedAt: null,
      expiresAt: now.getTime() + this.refreshTtlSeconds * 1000,
    });
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: this.accessTtlSeconds,
      refreshExpiresInSeconds: this.refreshTtlSeconds,
    };
  }

  revokeRefreshToken(refreshToken, now = new Date()) {
    const hash = sha256Hex(refreshToken);
    const record = this.refreshStore.get(hash);
    if (record && !record.revokedAt) {
      record.revokedAt = now.toISOString();
      return true;
    }
    return false;
  }

  revokeAllUserRefreshTokens(userId, now = new Date()) {
    let count = 0;
    for (const record of this.refreshStore.values()) {
      if (record.userId === userId && !record.revokedAt) {
        record.revokedAt = now.toISOString();
        count += 1;
      }
    }
    return count;
  }

  rotateRefreshToken(oldRefreshToken, now = new Date()) {
    const payload = this.verifyJwt(oldRefreshToken, now);
    if (payload.type !== 'refresh') throw new Error('Not a refresh token');
    const hash = sha256Hex(oldRefreshToken);
    const record = this.refreshStore.get(hash);
    if (!record || record.revokedAt) {
      throw new Error('Refresh token revoked or unknown');
    }
    record.revokedAt = now.toISOString();
    return this.issueTokenPair(
      { id: record.userId, role: record.role, phone: record.phone },
      record.deviceId,
      now,
    );
  }
}

export class OtpService {
  constructor({ ttlSeconds = 300, maxAttempts = 5 } = {}) {
    this.ttlSeconds = ttlSeconds;
    this.maxAttempts = maxAttempts;
    this.challenges = new Map();
    this.smsLog = []; // mock SMS outbox
  }

  requestOtp(phone, { purpose = 'LOGIN', now = new Date(), fixedCodeForTest = null } = {}) {
    if (!isValidEthiopianPhone(phone)) {
      throw new Error('Invalid Ethiopian phone number. Use +2519XXXXXXXX or +2517XXXXXXXX');
    }
    const otp = fixedCodeForTest || String(crypto.randomInt(100000, 999999));
    const challenge = {
      phone,
      purpose,
      otpHash: sha256Hex(`${phone}:${otp}`),
      attempts: 0,
      maxAttempts: this.maxAttempts,
      expiresAt: now.getTime() + this.ttlSeconds * 1000,
      consumedAt: null,
    };
    this.challenges.set(phone, challenge);
    this.smsLog.push({
      to: phone,
      body: `BloodLink Ethiopia verification code: ${otp} (valid 5 min).`,
      sentAt: now.toISOString(),
    });
    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
    return {
      queued: true,
      channel: isProd ? 'SMS' : 'MOCK_SMS',
      expiresInSeconds: this.ttlSeconds,
      ...(isProd ? {} : { devOtp: otp }),
    };
  }

  verifyOtp(phone, otp, now = new Date()) {
    const ch = this.challenges.get(phone);
    if (!ch || ch.consumedAt) throw new Error('No active OTP challenge');
    if (now.getTime() > ch.expiresAt) throw new Error('OTP expired');
    if (ch.attempts >= ch.maxAttempts) throw new Error('OTP max attempts exceeded');
    ch.attempts += 1;
    const expectedHash = sha256Hex(`${phone}:${otp}`);
    if (ch.otpHash !== expectedHash) {
      throw new Error('Invalid OTP code');
    }
    ch.consumedAt = now.toISOString();
    return true;
  }
}

export class QrCardService {
  constructor(secret = process.env.QR_SECRET) {
    if (!secret) {
      if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
        throw new Error('QR_SECRET environment variable is mandatory in production');
      }
      secret = 'bloodlink-qr-offline-secret';
    }
    this.secret = secret;
  }

  /**
   * Produces a compact signed QR payload safe for offline caching.
   * NEVER contains patient names, phone numbers, or TTI test results.
   */
  issueCard(donor) {
    const payload = {
      v: 1,
      dc: donor.donorCode,
      bt: donor.bloodTypeVerified ? donor.verifiedBloodType : 'UNVERIFIED',
      st: donor.deferralStatus,
      tok: donor.qrPublicToken,
    };
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(encoded).digest().subarray(0, 16),
    );
    return {
      payload,
      qrString: `BL1.${encoded}.${sig}`,
    };
  }

  verifyCard(qrString) {
    if (!qrString || !qrString.startsWith('BL1.')) {
      throw new Error('Invalid BloodLink QR card format');
    }
    const [, encoded, sig] = qrString.split('.');
    const expected = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(encoded).digest().subarray(0, 16),
    );
    if (sig !== expected) {
      throw new Error('QR signature verification failed');
    }
    return JSON.parse(base64UrlDecode(encoded));
  }
}

export class FaydaMockService {
  /**
   * Optional Fayda National ID sandbox adapter.
   * Never stores raw FAN — returns SHA-256 reference hash only.
   */
  verifySandboxFan(fanNumber) {
    const cleaned = String(fanNumber || '').replace(/\s+/g, '');
    if (!/^\d{12}$/.test(cleaned)) {
      return { verified: false, provider: 'FAYDA_SANDBOX_MOCK', reason: 'FAN must be 12 digits' };
    }
    return {
      verified: true,
      provider: 'FAYDA_SANDBOX_MOCK',
      faydaRefHash: sha256Hex(`fayda:${cleaned}`),
      verifiedAt: new Date().toISOString(),
    };
  }
}
