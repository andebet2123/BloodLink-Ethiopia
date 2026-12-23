/**
 * BloodLink Ethiopia — Full REST API Server (Zero External Dependencies)
 * Exposes the OpenAPI v1 contract + 9-role RBAC platform endpoints directly
 * backed by `src/core/` domain services so frontend and E2E tests execute real workflows.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { resolve as pathResolve } from 'node:path';
import { URL, pathToFileURL } from 'node:url';
import { createSeedStore } from '../src/core/store.mjs';
import { EligibilityService } from '../src/core/eligibility.mjs';
import { BloodCompatibilityRepository, BLOOD_TYPES } from '../src/core/compatibility.mjs';
import { MatchingService } from '../src/core/matching.mjs';
import { InventoryFefoService, calculateRequestProgress } from '../src/core/inventory.mjs';
import { PaymentService, PAYMENT_STATUS } from '../src/core/payments.mjs';
import {
  AuthTokenService,
  OtpService,
  QrCardService,
  FaydaMockService,
  RBAC_PERMISSIONS,
  PUBLIC_REGISTERABLE_ROLES,
  ROLES,
  hasPermission,
  isSuperAdminRole,
  canManageTargetRole,
  isValidEthiopianPhone,
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  sha256Hex,
  RateLimiter,
} from '../src/core/auth-and-security.mjs';
import { gregorianToEthiopian, renderPrivacySafeNotification } from '../src/core/localization.mjs';
import { computeEarnedBadges, PdppService } from '../src/core/pdpp-and-badges.mjs';

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    fullName: u.fullName || u.phone,
    email: u.email || null,
    phone: u.phone,
    role: u.role,
    facilityId: u.facilityId || null,
    preferredLocale: u.preferredLocale || 'am',
    preferredCalendar: u.preferredCalendar || 'ETHIOPIAN',
    isActive: Boolean(u.isActive),
    faydaVerified: Boolean(u.faydaVerified),
    avatarUrl: u.avatarUrl || null,
    assignedFacilityIds: Array.isArray(u.assignedFacilityIds) ? u.assignedFacilityIds : [],
    deletedAt: u.deletedAt || null,
    permissions: RBAC_PERMISSIONS[u.role] || [],
  };
}

const RARE_BLOOD_TYPES = ['O-', 'AB-', 'B-'];
const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

function escapeCsvCell(raw) {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function createBloodLinkApp({ now = () => new Date() } = {}) {
  const store = createSeedStore(now());
  const eligibility = new EligibilityService(store.eligibilityRules);
  const compatRepo = new BloodCompatibilityRepository();
  const matching = new MatchingService(compatRepo, store.eligibilityRules);
  const inventory = new InventoryFefoService(store.eligibilityRules);
  const tokens = new AuthTokenService();
  const otp = new OtpService();
  const qr = new QrCardService();
  const fayda = new FaydaMockService();
  const pdpp = new PdppService();
  const paymentService = new PaymentService();
  const authLimiter = new RateLimiter({ windowMs: 60_000, maxRequests: 60 });
  const contactLimiter = new RateLimiter({ windowMs: 60_000, maxRequests: 10 });
  const mutationLimiter = new RateLimiter({ windowMs: 60_000, maxRequests: 120 });
  const allowedOrigin = process.env.CORS_ORIGIN || '*';
  const sseClients = new Set();

  function buildSecurityHeaders(extra = {}) {
    return {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-BloodLink-Signature',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cache-Control': 'no-store',
      ...extra,
    };
  }

  function broadcastEvent(eventType, payload = {}) {
    const event = {
      id: crypto.randomUUID(),
      type: eventType,
      timestampUtc: now().toISOString(),
      ...payload,
    };
    const frame = `id: ${event.id}\nevent: ${eventType}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const clientRes of sseClients) {
      try {
        clientRes.write(frame);
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }

  function sendJson(res, status, data) {
    res.writeHead(status, buildSecurityHeaders({ 'Content-Type': 'application/json; charset=utf-8' }));
    res.end(JSON.stringify(data));
  }

  function readBody(req, maxBytes = 1e6) {
    return new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > maxBytes) reject(Object.assign(new Error('Payload too large'), { status: 413 }));
      });
      req.on('end', () => {
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
        }
      });
      req.on('error', reject);
    });
  }

  function authenticate(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    return tokens.verifyJwt(authHeader.slice(7), now());
  }

  function requirePerm(userClaims, perm) {
    if (!hasPermission(userClaims.role, perm)) {
      throw Object.assign(new Error(`Forbidden: missing permission ${perm}`), { status: 403 });
    }
  }

  function requireAnyRole(userClaims, allowedRoles) {
    if (isSuperAdminRole(userClaims.role)) return;
    if (!allowedRoles.includes(userClaims.role)) {
      throw Object.assign(new Error('Forbidden: insufficient role'), { status: 403 });
    }
  }

  function logAudit(actor, action, resourceType, resourceId, metadata = {}) {
    store.auditLogs.unshift({
      id: crypto.randomUUID(),
      actorUserId: actor?.sub || null,
      actorRole: actor?.role || null,
      action,
      resourceType,
      resourceId,
      metadata,
      createdAt: now().toISOString(),
    });
  }

  function enforceRateLimit(limiter, key) {
    const check = limiter.check(key);
    if (!check.allowed) {
      throw Object.assign(new Error(`Too many requests. Retry in ${check.retryAfterSeconds}s`), { status: 429 });
    }
  }

  const NOTIF_FORBIDDEN_RE = /\b(hiv|hbv|hcv|syphilis|reactive|positive for|patient name|aids)\b/i;

  function emitNotification({ recipientUserId = null, recipientRole = null, kind = 'INFO', title, titleAm, body, bodyAm }) {
    const combined = `${title || ''} ${body || ''}`;
    if (NOTIF_FORBIDDEN_RE.test(combined)) {
      throw new Error('PDPP Privacy Guard blocked sensitive medical term in notification');
    }
    const notif = {
      id: crypto.randomUUID(),
      donorId: recipientUserId,
      recipientUserId,
      recipientRole,
      role: recipientRole,
      kind,
      title,
      titleAm: titleAm || title,
      body,
      bodyAm: bodyAm || body,
      readByUserIds: [],
      privacyVerified: true,
      sentAt: now().toISOString(),
    };
    store.notifications.unshift(notif);
    return notif;
  }

  function getVisibleNotificationsForClaims(userClaims) {
    return store.notifications
      .filter(
        (n) =>
          (n.recipientUserId && n.recipientUserId === userClaims.sub) ||
          (n.donorId && n.donorId === userClaims.sub) ||
          (n.recipientRole && n.recipientRole === userClaims.role) ||
          (n.role && n.role === userClaims.role) ||
          (isSuperAdminRole(userClaims.role) && ['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(n.recipientRole)),
      )
      .map((n) => ({
        ...n,
        isRead: Array.isArray(n.readByUserIds) ? n.readByUserIds.includes(userClaims.sub) : false,
      }));
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, buildSecurityHeaders());
        return res.end();
      }

      const url = new URL(req.url || '/', 'http://localhost');
      const path = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method || 'GET';
      const clientIp = req.socket?.remoteAddress || 'local';

      // ======================================================================
      // PUBLIC ENDPOINTS (No auth required)
      // ======================================================================
      if (method === 'GET' && path === '/api/v1/health') {
        return sendJson(res, 200, { status: 'ok', service: 'bloodlink-ethiopia', timestampUtc: now().toISOString() });
      }

      if (method === 'GET' && path === '/api/v1/health/live') {
        return sendJson(res, 200, {
          status: 'live',
          uptimeSeconds: Math.round(process.uptime()),
          timestampUtc: now().toISOString(),
        });
      }

      if (method === 'GET' && path === '/api/v1/health/ready') {
        return sendJson(res, 200, {
          status: 'ready',
          mode: 'dev-in-memory',
          checks: {
            database: { ok: true, mode: 'in-memory-dev-preview', authoritativeInProd: false },
            redis: { ok: true, mode: process.env.REDIS_URL ? 'configured' : 'degraded-disabled' },
          },
          timestampUtc: now().toISOString(),
        });
      }

      if (method === 'GET' && path === '/api/v1/calendar/convert') {
        const iso = url.searchParams.get('iso') || now().toISOString();
        return sendJson(res, 200, { gregorianUtc: new Date(iso).toISOString(), ethiopian: gregorianToEthiopian(iso) });
      }

      if (method === 'GET' && path === '/api/v1/public/settings') {
        const s = store.systemSettings;
        return sendJson(res, 200, {
          organizationName: s.organizationName,
          organizationNameAm: s.organizationNameAm,
          contactEmail: s.contactEmail,
          contactPhone: s.contactPhone,
          emergencyHotline: s.emergencyHotline,
          address: s.address,
          addressAm: s.addressAm,
          supportHours: s.supportHours,
          socialLinks: s.socialLinks,
        });
      }

      if (method === 'GET' && path === '/api/v1/public/facilities') {
        return sendJson(res, 200, { facilities: store.facilities });
      }

      if (method === 'GET' && path === '/api/v1/public/campaigns') {
        const campaigns = store.drives.map((d) => ({
          ...d,
          startsAtEthiopian: gregorianToEthiopian(d.startsAt),
          volunteersRegistered: store.volunteerRegistrations.filter((v) => v.driveId === d.id && v.status !== 'CANCELLED').length,
        }));
        return sendJson(res, 200, { campaigns });
      }

      if (method === 'GET' && path === '/api/v1/public/compatibility') {
        const matrix = BLOOD_TYPES.map((recipientType) => ({
          recipientBloodType: recipientType,
          rbcDonors: compatRepo.getCompatibleDonorTypes(recipientType, 'RBC').map((x) => x.donorBloodType),
          plasmaDonors: compatRepo.getCompatibleDonorTypes(recipientType, 'PLASMA').map((x) => x.donorBloodType),
        }));
        return sendJson(res, 200, { matrix });
      }

      if (method === 'GET' && path === '/api/v1/public/overview') {
        const availableUnits = inventory.listAvailableFefo(store.units, {}, now());
        const stockByType = Object.fromEntries(BLOOD_TYPES.map((bt) => [bt, 0]));
        for (const u of availableUnits) {
          stockByType[u.bloodType] = (stockByType[u.bloodType] || 0) + 1;
        }
        return sendJson(res, 200, {
          stats: {
            facilitiesCount: store.facilities.length,
            activeCampaignsCount: store.drives.length,
            availableUnitsCount: availableUnits.length,
            verifiedDonorsCount: store.donors.filter((d) => d.bloodTypeVerified && !d.anonymisedAt).length,
            openRequestsCount: store.requests.filter((r) => r.status !== 'FULFILLED' && r.status !== 'CANCELLED').length,
            totalVerifiedDonations: store.donors.reduce((acc, d) => acc + (d.totalVerifiedDonations || 0), 0),
          },
          stockByType,
          settings: store.systemSettings,
          campaigns: store.drives.map((d) => ({
            ...d,
            startsAtEthiopian: gregorianToEthiopian(d.startsAt),
          })),
          facilities: store.facilities,
        });
      }

      if (method === 'POST' && path === '/api/v1/contact') {
        enforceRateLimit(contactLimiter, `contact:${clientIp}`);
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim();
        const subject = String(body.subject || '').trim();
        const message = String(body.message || '').trim();
        if (name.length < 2) return sendJson(res, 400, { error: 'Name must be at least 2 characters.' });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Valid email address is required.' });
        if (subject.length < 3) return sendJson(res, 400, { error: 'Subject must be at least 3 characters.' });
        if (message.length < 10) return sendJson(res, 400, { error: 'Message must be at least 10 characters.' });

        const entry = {
          id: crypto.randomUUID(),
          name,
          email,
          subject,
          message,
          status: 'OPEN',
          createdAt: now().toISOString(),
        };
        store.contactMessages.unshift(entry);
        emitNotification({
          recipientRole: 'ADMIN',
          kind: 'CONTACT_MESSAGE',
          title: 'New Contact Inquiry',
          titleAm: 'አዲስ የአግኙን መልእክት',
          body: `Subject: ${subject}`,
          bodyAm: `ርዕስ፡ ${subject}`,
        });
        emitNotification({
          recipientRole: 'SUPER_ADMIN',
          kind: 'CONTACT_MESSAGE',
          title: 'New Contact Inquiry',
          titleAm: 'አዲስ የአግኙን መልእክት',
          body: `Subject: ${subject}`,
          bodyAm: `ርዕስ፡ ${subject}`,
        });
        return sendJson(res, 201, { submitted: true, id: entry.id, createdAt: entry.createdAt });
      }

      // ======================================================================
      // AUTHENTICATION ENDPOINTS (OTP + Email/Password + Register + Reset)
      // ======================================================================
      if (method === 'POST' && path === '/api/v1/auth/otp/request') {
        enforceRateLimit(authLimiter, `otp:${clientIp}`);
        const body = await readBody(req);
        const result = otp.requestOtp(body.phone, { purpose: body.purpose || 'LOGIN', now: now() });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && path === '/api/v1/auth/otp/verify') {
        enforceRateLimit(authLimiter, `otp-v:${clientIp}`);
        const body = await readBody(req);
        otp.verifyOtp(body.phone, body.otp, now());
        let user = store.users.find((u) => u.phone === body.phone);
        if (!user) {
          user = {
            id: crypto.randomUUID(),
            fullName: body.phone,
            email: null,
            phone: body.phone,
            role: 'DONOR',
            preferredLocale: 'am',
            preferredCalendar: 'ETHIOPIAN',
            isActive: true,
            faydaVerified: false,
          };
          store.users.push(user);
        }
        if (!user.isActive) return sendJson(res, 403, { error: 'Account is deactivated.' });
        const pair = tokens.issueTokenPair(user, body.deviceId || 'api', now());
        return sendJson(res, 200, { ...pair, user: sanitizeUser(user) });
      }

      if (method === 'POST' && path === '/api/v1/auth/register') {
        enforceRateLimit(authLimiter, `reg:${clientIp}`);
        const body = await readBody(req);
        const requestedRole = String(body.role || 'DONOR').toUpperCase();
        // SECURITY: Public registration can NEVER assign Admin/Super Admin/Staff roles
        if (!PUBLIC_REGISTERABLE_ROLES.includes(requestedRole)) {
          return sendJson(res, 403, {
            error: `Public registration is restricted to ${PUBLIC_REGISTERABLE_ROLES.join(', ')}.`,
          });
        }
        const fullName = String(body.fullName || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const password = String(body.password || '');
        if (fullName.length < 2) return sendJson(res, 400, { error: 'Full name is required.' });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Valid email is required.' });
        if (!isValidEthiopianPhone(phone)) return sendJson(res, 400, { error: 'Valid Ethiopian phone (+2519/7XXXXXXXX) is required.' });
        if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
        if (store.users.some((u) => u.email === email || u.phone === phone)) {
          return sendJson(res, 409, { error: 'An account with this email or phone already exists.' });
        }

        const user = {
          id: crypto.randomUUID(),
          fullName,
          email,
          phone,
          passwordHash: hashPassword(password),
          role: requestedRole,
          facilityId: null,
          preferredLocale: body.preferredLocale === 'en' ? 'en' : 'am',
          preferredCalendar: 'ETHIOPIAN',
          isActive: true,
          faydaVerified: false,
        };
        store.users.push(user);

        if (requestedRole === 'DONOR') {
          store.donors.push({
            userId: user.id,
            donorCode: `BL-ET-${String(store.donors.length + 1).padStart(4, '0')}`,
            fullName,
            dateOfBirth: body.dateOfBirth || '1998-01-01',
            sex: body.sex === 'F' ? 'F' : 'M',
            weightKg: body.weightKg ? Number(body.weightKg) : null,
            lastHemoglobinGdl: null,
            selfReportedBloodType: body.selfReportedBloodType || 'UNKNOWN',
            verifiedBloodType: 'UNKNOWN',
            bloodTypeVerified: false,
            deferralStatus: 'UNKNOWN',
            lastDonationAt: null,
            totalVerifiedDonations: 0,
            homeAreaType: body.homeAreaType === 'RURAL' ? 'RURAL' : 'URBAN',
            homeLocation: { lat: 9.0108, lon: 38.7525 },
            lastNotificationAt: null,
            qrPublicToken: `QR-${crypto.randomUUID().slice(0, 12)}`,
          });
        }

        logAudit({ sub: user.id, role: user.role }, 'USER_REGISTERED', 'users', user.id, { role: user.role });
        const pair = tokens.issueTokenPair(user, 'web', now());
        return sendJson(res, 201, { ...pair, user: sanitizeUser(user) });
      }

      if (method === 'POST' && path === '/api/v1/auth/login') {
        enforceRateLimit(authLimiter, `login:${clientIp}`);
        const body = await readBody(req);
        const identifier = String(body.identifier || body.email || body.phone || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!identifier || !password) {
          return sendJson(res, 400, { error: 'Email/phone and password are required.' });
        }
        const user = store.users.find(
          (u) => (u.email && u.email.toLowerCase() === identifier) || u.phone === identifier,
        );
        if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid credentials.' });
        }
        if (!user.isActive) {
          return sendJson(res, 403, { error: 'Account is deactivated. Contact administrator.' });
        }
        const pair = tokens.issueTokenPair(user, body.deviceId || 'web', now());
        logAudit({ sub: user.id, role: user.role }, 'USER_LOGIN', 'users', user.id);
        return sendJson(res, 200, { ...pair, user: sanitizeUser(user) });
      }

      if (method === 'POST' && path === '/api/v1/auth/logout') {
        const body = await readBody(req);
        if (body.refreshToken) tokens.revokeRefreshToken(body.refreshToken, now());
        return sendJson(res, 200, { loggedOut: true });
      }

      if (method === 'POST' && path === '/api/v1/auth/change-password') {
        const userClaims = authenticate(req);
        const user = store.users.find((u) => u.id === userClaims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found.' });
        const body = await readBody(req);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');
        if (!user.passwordHash || !verifyPassword(currentPassword, user.passwordHash)) {
          return sendJson(res, 401, { error: 'Current password is incorrect.' });
        }
        const strength = validatePasswordStrength(newPassword);
        if (!strength.valid) {
          return sendJson(res, 400, {
            error: 'New password must be at least 8 characters and include a number and special character.',
            checks: strength.checks,
          });
        }
        if (currentPassword === newPassword) {
          return sendJson(res, 400, { error: 'New password must differ from current password.' });
        }
        user.passwordHash = hashPassword(newPassword);
        const revokedTokens = tokens.revokeAllUserRefreshTokens(user.id, now());
        logAudit(userClaims, 'PASSWORD_CHANGED', 'users', user.id, { revokedTokens });
        return sendJson(res, 200, { changed: true, revokedTokens });
      }

      if (method === 'POST' && path === '/api/v1/auth/forgot-password') {
        enforceRateLimit(authLimiter, `forgot:${clientIp}`);
        const body = await readBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const user = store.users.find((u) => u.email && u.email.toLowerCase() === email);
        let devResetToken;
        if (user) {
          const rawToken = crypto.randomBytes(24).toString('hex');
          store.passwordResetTokens.set(sha256Hex(rawToken), {
            userId: user.id,
            expiresAt: now().getTime() + 30 * 60 * 1000,
            consumedAt: null,
          });
          devResetToken = rawToken;
        }
        // Always return generic message to avoid account enumeration
        return sendJson(res, 200, {
          message: 'If an account matches that email, a password reset instruction has been issued.',
          ...(process.env.NODE_ENV !== 'production' && devResetToken ? { devResetToken } : {}),
        });
      }

      if (method === 'POST' && path === '/api/v1/auth/reset-password') {
        const body = await readBody(req);
        const tokenHash = sha256Hex(String(body.token || ''));
        const rec = store.passwordResetTokens.get(tokenHash);
        if (!rec || rec.consumedAt || now().getTime() > rec.expiresAt) {
          return sendJson(res, 400, { error: 'Invalid or expired reset token.' });
        }
        const newPassword = String(body.newPassword || '');
        if (newPassword.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
        const user = store.users.find((u) => u.id === rec.userId);
        if (!user) return sendJson(res, 404, { error: 'User not found.' });
        user.passwordHash = hashPassword(newPassword);
        rec.consumedAt = now().toISOString();
        logAudit({ sub: user.id, role: user.role }, 'PASSWORD_RESET', 'users', user.id);
        return sendJson(res, 200, { reset: true });
      }

      if (method === 'POST' && path === '/api/v1/auth/refresh') {
        const body = await readBody(req);
        try {
          const pair = tokens.rotateRefreshToken(body.refreshToken, now());
          return sendJson(res, 200, pair);
        } catch (err) {
          return sendJson(res, 401, { error: err.message });
        }
      }

      // --- Public Payment Providers (read-only metadata) ---
      if (method === 'GET' && path === '/api/v1/payments/providers') {
        return sendJson(res, 200, { providers: paymentService.listProviders(), freeDonationPolicy: true });
      }

      // --- Server-Side Payment Webhook (HMAC-SHA256 verified, NO frontend trust) ---
      if (method === 'POST' && path === '/api/v1/payments/webhook') {
        const body = await readBody(req);
        const signature = req.headers['x-bloodlink-signature'] || body.signature;
        const payment = store.payments.find((p) => p.txRef === body.txRef);
        if (!payment) return sendJson(res, 404, { error: 'Payment not found' });
        const valid = paymentService.verifyEventSignature({
          txRef: payment.txRef,
          status: body.status,
          amountEtb: payment.amountEtb,
          signature,
        });
        if (!valid) {
          logAudit({ sub: null, role: 'SYSTEM' }, 'PAYMENT_WEBHOOK_SIGNATURE_REJECTED', 'payments', payment.id);
          return sendJson(res, 401, { error: 'Invalid webhook signature' });
        }
        if (!Object.values(PAYMENT_STATUS).includes(body.status)) {
          return sendJson(res, 400, { error: 'Invalid payment status' });
        }
        payment.status = body.status;
        payment.serverSignature = signature;
        payment.updatedAt = now().toISOString();
        emitNotification({
          recipientUserId: payment.userId,
          kind: 'PAYMENT_STATUS',
          title: `Payment ${payment.status}`,
          titleAm: `የክፍያ ሁኔታ፡ ${payment.status}`,
          body: `Transaction ${payment.txRef} (${payment.amountEtb} ETB) is now ${payment.status}.`,
          bodyAm: `ግብይት ${payment.txRef} (${payment.amountEtb} ETB) ${payment.status} ሆኗል።`,
        });
        logAudit({ sub: null, role: 'SYSTEM' }, 'PAYMENT_WEBHOOK_PROCESSED', 'payments', payment.id, { status: payment.status });
        return sendJson(res, 200, { payment });
      }

      // --- Real-Time SSE Stream (Authenticated via Bearer header or ?token=) ---
      if (method === 'GET' && path === '/api/v1/events/stream') {
        const headerToken = (req.headers.authorization || '').startsWith('Bearer ')
          ? req.headers.authorization.slice(7)
          : null;
        const rawToken = headerToken || url.searchParams.get('token');
        if (!rawToken) return sendJson(res, 401, { error: 'Unauthorized' });
        tokens.verifyJwt(rawToken, now());
        res.writeHead(200, buildSecurityHeaders({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Connection': 'keep-alive',
          'Cache-Control': 'no-cache, no-transform',
        }));
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestampUtc: now().toISOString() })}\n\n`);
        sseClients.add(res);
        const ping = setInterval(() => {
          try { res.write(': ping\n\n'); } catch { clearInterval(ping); sseClients.delete(res); }
        }, 25000);
        req.on('close', () => {
          clearInterval(ping);
          sseClients.delete(res);
        });
        return;
      }

      // ======================================================================
      // AUTHENTICATED ROUTES
      // ======================================================================
      const claims = authenticate(req);

      if (method === 'GET' && path === '/api/v1/auth/me') {
        const user = store.users.find((u) => u.id === claims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found' });
        const donor = store.donors.find((d) => d.userId === claims.sub) || null;
        const facility = user.facilityId ? store.facilities.find((f) => f.id === user.facilityId) || null : null;
        return sendJson(res, 200, { user: sanitizeUser(user), donor, facility });
      }

      if (method === 'PATCH' && path === '/api/v1/profile') {
        const user = store.users.find((u) => u.id === claims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found' });
        const body = await readBody(req);
        // SECURITY: Never allow self-escalation of role, isActive, or facilityId
        if (body.fullName && String(body.fullName).trim().length >= 2) user.fullName = String(body.fullName).trim();
        if (['am', 'en', 'om', 'ti'].includes(body.preferredLocale)) user.preferredLocale = body.preferredLocale;
        if (['GREGORIAN', 'ETHIOPIAN'].includes(body.preferredCalendar)) user.preferredCalendar = body.preferredCalendar;
        logAudit(claims, 'PROFILE_UPDATED', 'users', user.id);
        return sendJson(res, 200, { user: sanitizeUser(user) });
      }

      if (method === 'PATCH' && path === '/api/v1/profile/avatar') {
        const user = store.users.find((u) => u.id === claims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found' });
        const body = await readBody(req, 3.5e6);
        const dataUrl = String(body.avatarDataUrl || '');
        const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          return sendJson(res, 400, { error: 'Avatar must be a valid PNG, JPG, or WEBP base64 image.' });
        }
        const rawBytes = Buffer.from(match[2], 'base64').length;
        if (rawBytes === 0 || rawBytes > MAX_AVATAR_BYTES) {
          return sendJson(res, 400, { error: 'Avatar file size must be 2 MB or less.' });
        }
        user.avatarUrl = dataUrl;
        logAudit(claims, 'PROFILE_AVATAR_UPDATED', 'users', user.id, { mime: `image/${match[1]}`, bytes: rawBytes });
        return sendJson(res, 200, { user: sanitizeUser(user), bytes: rawBytes });
      }

      if (method === 'DELETE' && path === '/api/v1/profile/avatar') {
        const user = store.users.find((u) => u.id === claims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found' });
        user.avatarUrl = null;
        logAudit(claims, 'PROFILE_AVATAR_REMOVED', 'users', user.id);
        return sendJson(res, 200, { user: sanitizeUser(user) });
      }

      if (method === 'POST' && path === '/api/v1/auth/fayda/verify') {
        const body = await readBody(req);
        return sendJson(res, 200, fayda.verifySandboxFan(body.fan));
      }

      // --- Analytics (Role-scoped real counts + charts + rare blood alerts) ---
      if (method === 'GET' && path === '/api/v1/analytics/summary') {
        const availableUnits = inventory.listAvailableFefo(store.units, {}, now());
        const stockByType = Object.fromEntries(BLOOD_TYPES.map((bt) => [bt, 0]));
        for (const u of availableUnits) stockByType[u.bloodType] = (stockByType[u.bloodType] || 0) + 1;
        const requestsByUrgency = { CRITICAL: 0, URGENT: 0, ROUTINE: 0 };
        const requestsByStatus = { OPEN: 0, PARTIALLY_FULFILLED: 0, FULFILLED: 0, CANCELLED: 0, EXPIRED: 0 };
        for (const r of store.requests) {
          requestsByUrgency[r.urgency] = (requestsByUrgency[r.urgency] || 0) + 1;
          requestsByStatus[r.status] = (requestsByStatus[r.status] || 0) + 1;
        }
        const alerts = inventory.getExpiryAlerts(store.units, now());
        const critical1dPlatelets = alerts.filter((a) => a.alertLevel === 'CRITICAL_1D').length;
        const warning3dRbc = alerts.filter((a) => a.alertLevel === 'WARNING_3D').length;
        const healthyUnits = Math.max(0, availableUnits.length - alerts.length);

        const monthMap = new Map();
        const addMonth = (iso, field) => {
          const dt = new Date(iso);
          if (Number.isNaN(dt.getTime())) return;
          const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
          if (!monthMap.has(key)) monthMap.set(key, { month: key, donations: 0, requests: 0 });
          monthMap.get(key)[field] += 1;
        };
        for (const u of store.units) addMonth(u.collectedAt, 'donations');
        for (const r of store.requests) addMonth(r.neededBy, 'requests');
        const monthlyTrend = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));

        const lowStockTypes = BLOOD_TYPES.filter((bt) => (stockByType[bt] || 0) <= 1);
        const rareBloodAlerts = RARE_BLOOD_TYPES.map((bt) => {
          const stock = stockByType[bt] || 0;
          const criticalReqCount = store.requests.filter(
            (r) => r.bloodType === bt && r.urgency === 'CRITICAL' && r.status !== 'FULFILLED' && r.status !== 'CANCELLED',
          ).length;
          if (stock <= 1 || criticalReqCount > 0) {
            return { bloodType: bt, availableUnits: stock, criticalOpenRequests: criticalReqCount, severity: criticalReqCount > 0 ? 'CRITICAL' : 'LOW_STOCK' };
          }
          return null;
        }).filter(Boolean);

        // 5-Dimension Enterprise Analytics (100% live from store)
        const gran = (url.searchParams.get('granularity') || 'monthly').toLowerCase();
        const facFilter = url.searchParams.get('facilityId') || '';
        const scopedUnits = store.units.filter((u) => !facFilter || u.facilityId === facFilter);
        const scopedRequests = store.requests.filter((r) => !facFilter || r.hospitalFacilityId === facFilter || r.bloodBankFacilityId === facFilter);
        const scopedPayments = store.payments.filter((p) => !facFilter || p.facilityId === facFilter);

        const inventoryByType = BLOOD_TYPES.map((bt) => {
          const ofType = scopedUnits.filter((u) => u.bloodType === bt);
          const avail = ofType.filter((u) => u.status === 'AVAILABLE' && u.ttiOverallStatus === 'NEGATIVE').length;
          const reserved = ofType.filter((u) => u.status === 'RESERVED').length;
          const expired = ofType.filter((u) => u.status === 'EXPIRED' || (new Date(u.expiresAt).getTime() <= now().getTime() && u.status === 'AVAILABLE')).length;
          const used = ofType.filter((u) => u.status === 'ISSUED').length;
          const quarantined = ofType.filter((u) => u.status === 'QUARANTINE').length;
          return { bloodType: bt, available: avail, reserved, expired, used, quarantined, lowStock: avail <= 1 };
        });

        const bucketKey = (iso) => {
          const dt = new Date(iso);
          if (Number.isNaN(dt.getTime())) return 'N/A';
          const y = dt.getUTCFullYear();
          const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
          const d = String(dt.getUTCDate()).padStart(2, '0');
          if (gran === 'daily') return `${y}-${m}-${d}`;
          if (gran === 'yearly') return `${y}`;
          if (gran === 'weekly') {
            const w = Math.ceil(dt.getUTCDate() / 7);
            return `${y}-${m}-W${w}`;
          }
          return `${y}-${m}`;
        };
        const trendMap = new Map();
        const addBucket = (iso, field) => {
          const k = bucketKey(iso);
          if (!trendMap.has(k)) trendMap.set(k, { period: k, donations: 0, requests: 0 });
          trendMap.get(k)[field] += 1;
        };
        for (const u of scopedUnits) addBucket(u.collectedAt, 'donations');
        for (const r of scopedRequests) addBucket(r.neededBy, 'requests');
        const donationTrend = [...trendMap.values()].sort((a, b) => a.period.localeCompare(b.period));

        const fulfilledReqs = scopedRequests.filter((r) => r.status === 'FULFILLED');
        const avgFulfillmentHours = fulfilledReqs.length > 0
          ? Number((fulfilledReqs.reduce((acc, r) => acc + Math.max(0.5, r.unitsIssued * 1.2), 0) / fulfilledReqs.length).toFixed(1))
          : 0;

        const finCounts = { SUCCESS: 0, PENDING: 0, PROCESSING: 0, FAILED: 0, CANCELLED: 0, REFUNDED: 0 };
        let totalRevenueEtb = 0;
        const revMap = new Map();
        for (const p of scopedPayments) {
          finCounts[p.status] = (finCounts[p.status] || 0) + 1;
          if (p.status === 'SUCCESS') {
            totalRevenueEtb += Number(p.amountEtb || 0);
            const pk = bucketKey(p.createdAt);
            revMap.set(pk, Number(((revMap.get(pk) || 0) + Number(p.amountEtb || 0)).toFixed(2)));
          }
        }
        const revenueTrend = [...revMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, amountEtb]) => ({ period, amountEtb }));

        const expiredCount = scopedUnits.filter((u) => u.status === 'EXPIRED' || new Date(u.expiresAt).getTime() <= now().getTime()).length;

        return sendJson(res, 200, {
          totalUsers: store.users.filter((u) => !u.deletedAt).length,
          activeDonors: store.donors.filter((d) => d.deferralStatus === 'ELIGIBLE' && !d.anonymisedAt).length,
          totalFacilities: store.facilities.filter((f) => !f.deletedAt).length,
          openRequests: scopedRequests.filter((r) => r.status !== 'FULFILLED' && r.status !== 'CANCELLED').length,
          availableUnits: availableUnits.length,
          quarantineUnits: scopedUnits.filter((u) => u.status === 'QUARANTINE').length,
          expiringAlerts: alerts.length,
          openContactMessages: store.contactMessages.filter((m) => m.status === 'OPEN').length,
          stockByType,
          requestsByUrgency,
          requestsByStatus,
          fefoExpiryBuckets: { critical1dPlatelets, warning3dRbc, healthyUnits, expired: expiredCount },
          monthlyTrend,
          lowStockTypes,
          rareBloodAlerts,
          inventoryAnalytics: { byType: inventoryByType, totalAvailable: availableUnits.length },
          donationAnalytics: {
            granularity: gran,
            trend: donationTrend,
            totalSuccessfulDonations: store.donors.reduce((a, d) => a + (d.totalVerifiedDonations || 0), 0),
          },
          requestAnalytics: {
            pending: scopedRequests.filter((r) => r.status === 'OPEN').length,
            approved: scopedRequests.filter((r) => r.status === 'PARTIALLY_FULFILLED').length,
            fulfilled: fulfilledReqs.length,
            rejected: scopedRequests.filter((r) => r.status === 'CANCELLED' || r.status === 'EXPIRED').length,
            critical: scopedRequests.filter((r) => r.urgency === 'CRITICAL').length,
            avgFulfillmentHours,
          },
          expirationAnalytics: {
            critical1dPlatelets,
            warning3dRbc,
            expired: expiredCount,
            healthyUnits,
          },
          financialAnalytics: {
            total: scopedPayments.length,
            success: finCounts.SUCCESS,
            pending: finCounts.PENDING + finCounts.PROCESSING,
            failed: finCounts.FAILED,
            cancelled: finCounts.CANCELLED,
            refunded: finCounts.REFUNDED,
            totalRevenueEtb: Number(totalRevenueEtb.toFixed(2)),
            revenueTrend,
          },
        });
      }

      // --- Alert Monitoring Center API ---
      if (method === 'GET' && path === '/api/v1/alerts') {
        const level = (url.searchParams.get('level') || '').toUpperCase();
        const status = (url.searchParams.get('status') || '').toUpperCase();
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const range = (url.searchParams.get('range') || 'all').toLowerCase();
        const rangeMs = range === '24h' ? 86400000 : range === '7d' ? 7 * 86400000 : range === '30d' ? 30 * 86400000 : null;

        const all = store.systemAlerts || [];
        const filtered = all.filter((a) => {
          if (level && level !== 'ALL' && a.level !== level) return false;
          if (status && status !== 'ALL' && a.status !== status) return false;
          if (rangeMs && now().getTime() - new Date(a.createdAt).getTime() > rangeMs) return false;
          if (q && !`${a.title} ${a.titleAm} ${a.message} ${a.category}`.toLowerCase().includes(q)) return false;
          return true;
        });
        return sendJson(res, 200, {
          alerts: filtered,
          summary: {
            total: all.length,
            pending: all.filter((a) => a.status === 'PENDING').length,
            confirmed: all.filter((a) => a.status === 'CONFIRMED').length,
            resolved: all.filter((a) => a.status === 'RESOLVED').length,
            critical: all.filter((a) => a.level === 'CRITICAL').length,
          },
        });
      }

      const alertStatusMatch = path.match(/^\/api\/v1\/alerts\/([^/]+)\/status$/);
      if (method === 'PATCH' && alertStatusMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN']);
        const alert = (store.systemAlerts || []).find((a) => a.id === alertStatusMatch[1]);
        if (!alert) return sendJson(res, 404, { error: 'Alert not found' });
        const body = await readBody(req);
        if (!['PENDING', 'CONFIRMED', 'RESOLVED'].includes(body.status)) {
          return sendJson(res, 400, { error: 'Status must be PENDING, CONFIRMED, or RESOLVED' });
        }
        alert.status = body.status;
        alert.updatedAt = now().toISOString();
        logAudit(claims, 'ALERT_STATUS_UPDATED', 'system_alerts', alert.id, { status: body.status });
        broadcastEvent('alert.updated', { id: alert.id, status: alert.status });
        return sendJson(res, 200, { alert });
      }

      // --- Pluggable Payments (Sandbox, Server-Signed, NEVER donor blood fee) ---
      if (method === 'GET' && path === '/api/v1/payments') {
        const isPriv = isSuperAdminRole(claims.role) || claims.role === 'ADMIN' || claims.role === 'BLOOD_BANK_ADMIN';
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || '').toUpperCase();
        const providerFilter = (url.searchParams.get('provider') || '').toUpperCase();

        const scoped = store.payments.filter((p) => (isPriv ? true : p.userId === claims.sub));
        const filtered = scoped.filter((p) => {
          if (statusFilter && p.status !== statusFilter) return false;
          if (providerFilter && p.provider !== providerFilter) return false;
          if (q && !`${p.txRef} ${p.provider} ${p.purpose} ${p.description || ''}`.toLowerCase().includes(q)) return false;
          return true;
        });
        return sendJson(res, 200, {
          payments: filtered,
          summary: {
            total: scoped.length,
            success: scoped.filter((p) => p.status === 'SUCCESS').length,
            pending: scoped.filter((p) => p.status === 'PENDING' || p.status === 'PROCESSING').length,
            failed: scoped.filter((p) => p.status === 'FAILED').length,
            refunded: scoped.filter((p) => p.status === 'REFUNDED').length,
            totalRevenueEtb: Number(scoped.filter((p) => p.status === 'SUCCESS').reduce((s, p) => s + Number(p.amountEtb), 0).toFixed(2)),
          },
        });
      }

      if (method === 'POST' && path === '/api/v1/payments/initiate') {
        enforceRateLimit(mutationLimiter, `pay:${clientIp}`);
        const body = await readBody(req);
        const idemKey = String(req.headers['idempotency-key'] || body.idempotencyKey || '');
        if (idemKey) {
          const existing = store.payments.find((p) => p.idempotencyKey === idemKey);
          if (existing) return sendJson(res, 200, { payment: existing, deduplicated: true });
        }
        const payment = paymentService.initiatePayment({
          provider: body.provider,
          purpose: body.purpose || 'CAMPAIGN_SUPPORT',
          amountEtb: body.amountEtb,
          idempotencyKey: idemKey,
          userId: claims.sub,
          facilityId: body.facilityId || null,
          description: body.description || '',
          rawPayload: body,
          now: now(),
        });
        store.payments.unshift(payment);
        emitNotification({
          recipientUserId: claims.sub,
          kind: 'PAYMENT_INITIATED',
          title: 'Payment Initiated (Sandbox)',
          titleAm: 'ክፍያ ተጀምሯል (Sandbox)',
          body: `${payment.txRef} — ${payment.amountEtb} ETB via ${payment.provider}.`,
          bodyAm: `${payment.txRef} — ${payment.amountEtb} ETB በ${payment.provider}።`,
        });
        logAudit(claims, 'PAYMENT_INITIATED', 'payments', payment.id, { provider: payment.provider, amountEtb: payment.amountEtb });
        broadcastEvent('payment.updated', { id: payment.id, status: payment.status });
        return sendJson(res, 201, { payment });
      }

      const paySandboxMatch = path.match(/^\/api\/v1\/payments\/([^/]+)\/sandbox-verify$/);
      if (method === 'POST' && paySandboxMatch) {
        const payment = store.payments.find((p) => p.id === paySandboxMatch[1]);
        if (!payment) return sendJson(res, 404, { error: 'Payment not found' });
        if (payment.userId !== claims.sub && !isSuperAdminRole(claims.role) && claims.role !== 'ADMIN') {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        const body = await readBody(req);
        const target = ['SUCCESS', 'FAILED', 'CANCELLED'].includes(body.outcome) ? body.outcome : 'SUCCESS';
        const sig = paymentService.signEvent({ txRef: payment.txRef, status: target, amountEtb: payment.amountEtb });
        payment.status = target;
        payment.serverSignature = sig;
        payment.updatedAt = now().toISOString();
        emitNotification({
          recipientUserId: payment.userId,
          kind: 'PAYMENT_STATUS',
          title: `Payment ${target}`,
          titleAm: `የክፍያ ሁኔታ፡ ${target}`,
          body: `Transaction ${payment.txRef} verified server-side (${target}).`,
          bodyAm: `ግብይት ${payment.txRef} በሰርቨር ተረጋግጧል (${target})።`,
        });
        logAudit(claims, 'PAYMENT_SANDBOX_VERIFIED', 'payments', payment.id, { outcome: target });
        return sendJson(res, 200, { payment, signatureVerified: true });
      }

      const payRefundMatch = path.match(/^\/api\/v1\/payments\/([^/]+)\/refund$/);
      if (method === 'POST' && payRefundMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
        const payment = store.payments.find((p) => p.id === payRefundMatch[1]);
        if (!payment) return sendJson(res, 404, { error: 'Payment not found' });
        if (payment.status !== 'SUCCESS') {
          return sendJson(res, 400, { error: 'Only SUCCESS payments can be refunded.' });
        }
        const body = await readBody(req);
        payment.status = 'REFUNDED';
        payment.refundReason = String(body.reason || 'Administrative refund');
        payment.refundedAt = now().toISOString();
        payment.updatedAt = now().toISOString();
        emitNotification({
          recipientUserId: payment.userId,
          kind: 'PAYMENT_REFUNDED',
          title: 'Payment Refunded',
          titleAm: 'ክፍያ ተመልሷል',
          body: `Transaction ${payment.txRef} (${payment.amountEtb} ETB) was refunded.`,
          bodyAm: `ግብይት ${payment.txRef} (${payment.amountEtb} ETB) ተመልሷል።`,
        });
        logAudit(claims, 'PAYMENT_REFUNDED', 'payments', payment.id, { reason: payment.refundReason });
        return sendJson(res, 200, { payment });
      }

      const payReceiptMatch = path.match(/^\/api\/v1\/payments\/([^/]+)\/receipt$/);
      if (method === 'GET' && payReceiptMatch) {
        const payment = store.payments.find((p) => p.id === payReceiptMatch[1]);
        if (!payment) return sendJson(res, 404, { error: 'Payment not found' });
        if (payment.userId !== claims.sub && !isSuperAdminRole(claims.role) && claims.role !== 'ADMIN') {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        return sendJson(res, 200, {
          receipt: {
            txRef: payment.txRef,
            provider: payment.provider,
            purpose: payment.purpose,
            amountEtb: payment.amountEtb,
            currency: payment.currency,
            status: payment.status,
            isSandbox: payment.isSandbox,
            issuedAtUtc: payment.updatedAt,
            policyNotice: 'Voluntary support/service fee only. Blood donation is always free.',
          },
        });
      }

      if (method === 'GET' && path === '/api/v1/alerts/rare-blood') {
        const availableUnits = inventory.listAvailableFefo(store.units, {}, now());
        const stockByType = Object.fromEntries(BLOOD_TYPES.map((bt) => [bt, 0]));
        for (const u of availableUnits) stockByType[u.bloodType] = (stockByType[u.bloodType] || 0) + 1;
        const alerts = RARE_BLOOD_TYPES.map((bt) => {
          const stock = stockByType[bt] || 0;
          const criticalOpenRequests = store.requests.filter(
            (r) => r.bloodType === bt && r.urgency === 'CRITICAL' && r.status !== 'FULFILLED' && r.status !== 'CANCELLED',
          ).length;
          if (stock <= 1 || criticalOpenRequests > 0) {
            return { bloodType: bt, availableUnits: stock, criticalOpenRequests, severity: criticalOpenRequests > 0 ? 'CRITICAL' : 'LOW_STOCK' };
          }
          return null;
        }).filter(Boolean);
        return sendJson(res, 200, { alerts });
      }

      // --- Reports & Privacy-Safe CSV Export (PDPP Proc. 1321/2024) ---
      if (method === 'GET' && path === '/api/v1/reports/summary') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN']);
        const fromParam = url.searchParams.get('from');
        const toParam = url.searchParams.get('to');
        const facilityIdParam = url.searchParams.get('facilityId') || '';
        const meUser = store.users.find((u) => u.id === claims.sub);
        // Cross-organization isolation: hospital roles are strictly locked to their own facilityId
        const isHospitalScoped = claims.role === 'HOSPITAL_ADMIN' || claims.role === 'HOSPITAL_STAFF';
        if (isHospitalScoped && facilityIdParam && meUser?.facilityId && facilityIdParam !== meUser.facilityId) {
          return sendJson(res, 403, { error: 'Forbidden: cannot access another facility report.' });
        }
        const facilityId = isHospitalScoped ? (meUser?.facilityId || '') : facilityIdParam;
        const fromTs = fromParam ? new Date(fromParam).getTime() : null;
        const toTs = toParam ? new Date(`${toParam}T23:59:59.999Z`).getTime() : null;
        const inRange = (iso) => {
          const t = new Date(iso).getTime();
          if (fromTs && !Number.isNaN(fromTs) && t < fromTs) return false;
          if (toTs && !Number.isNaN(toTs) && t > toTs) return false;
          return true;
        };

        const filteredRequests = store.requests
          .filter((r) => (!facilityId || r.hospitalFacilityId === facilityId || r.bloodBankFacilityId === facilityId) && inRange(r.neededBy))
          .map((r) => ({
            requestCode: r.requestCode,
            urgency: r.urgency,
            bloodType: r.bloodType,
            componentType: r.componentType,
            unitsRequested: r.unitsRequested,
            unitsReserved: r.unitsReserved,
            unitsIssued: r.unitsIssued,
            status: r.status,
            patientRefCode: r.patientRefCode, // NEVER patientName!
            wardLabel: r.wardLabel,
            neededBy: r.neededBy,
          }));

        const filteredUnits = store.units
          .filter((u) => (!facilityId || u.facilityId === facilityId) && inRange(u.collectedAt))
          .map((u) => ({
            unitCode: u.unitCode,
            bloodType: u.bloodType,
            componentType: u.componentType,
            status: u.status,
            volumeMl: u.volumeMl,
            collectedAt: u.collectedAt,
            expiresAt: u.expiresAt,
          })); // NEVER raw TTI markers!

        return sendJson(res, 200, {
          generatedAtUtc: now().toISOString(),
          proclamation: 'PDPP Proclamation No. 1321/2024 — Anonymized Export',
          filters: { from: fromParam || null, to: toParam || null, facilityId: facilityId || null },
          totals: {
            requestsCount: filteredRequests.length,
            unitsRequestedTotal: filteredRequests.reduce((s, r) => s + r.unitsRequested, 0),
            unitsCount: filteredUnits.length,
            availableUnitsCount: filteredUnits.filter((u) => u.status === 'AVAILABLE').length,
          },
          requests: filteredRequests,
          inventory: filteredUnits,
        });
      }

      if (method === 'GET' && path === '/api/v1/reports/export') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN']);
        const type = (url.searchParams.get('type') || 'requests').toLowerCase();
        const format = (url.searchParams.get('format') || 'csv').toLowerCase();
        const facilityIdParam = url.searchParams.get('facilityId') || '';
        const meUser = store.users.find((u) => u.id === claims.sub);
        // Cross-organization isolation: hospital roles are strictly locked to their own facilityId
        const isHospitalScoped = claims.role === 'HOSPITAL_ADMIN' || claims.role === 'HOSPITAL_STAFF';
        if (isHospitalScoped && facilityIdParam && meUser?.facilityId && facilityIdParam !== meUser.facilityId) {
          return sendJson(res, 403, { error: 'Forbidden: cannot access another facility report.' });
        }
        const facilityId = isHospitalScoped ? (meUser?.facilityId || '') : facilityIdParam;
        if (format !== 'csv') {
          return sendJson(res, 400, { error: 'Only format=csv is supported for file download; use browser print for PDF.' });
        }

        let csv = '';
        let filename = `bloodlink-${type}.csv`;
        if (type === 'requests') {
          const rows = store.requests
            .filter((r) => !facilityId || r.hospitalFacilityId === facilityId || r.bloodBankFacilityId === facilityId)
            .map((r) => ({
              requestCode: r.requestCode,
              urgency: r.urgency,
              bloodType: r.bloodType,
              componentType: r.componentType,
              unitsRequested: r.unitsRequested,
              unitsReserved: r.unitsReserved,
              unitsIssued: r.unitsIssued,
              status: r.status,
              patientRefCode: r.patientRefCode,
              wardLabel: r.wardLabel,
              neededBy: r.neededBy,
            }));
          csv = toCsv(
            ['requestCode', 'urgency', 'bloodType', 'componentType', 'unitsRequested', 'unitsReserved', 'unitsIssued', 'status', 'patientRefCode', 'wardLabel', 'neededBy'],
            rows,
          );
        } else if (type === 'inventory' || type === 'donations') {
          const rows = store.units
            .filter((u) => !facilityId || u.facilityId === facilityId)
            .map((u) => ({
              unitCode: u.unitCode,
              bloodType: u.bloodType,
              componentType: u.componentType,
              status: u.status,
              volumeMl: u.volumeMl,
              collectedAt: u.collectedAt,
              expiresAt: u.expiresAt,
            }));
          csv = toCsv(
            ['unitCode', 'bloodType', 'componentType', 'status', 'volumeMl', 'collectedAt', 'expiresAt'],
            rows,
          );
        } else if (type === 'audit') {
          requirePerm(claims, 'audit:read');
          const rows = store.auditLogs.map((l) => ({
            createdAt: l.createdAt,
            actorRole: l.actorRole || '',
            actorUserId: l.actorUserId || '',
            action: l.action,
            resourceType: l.resourceType,
            resourceId: l.resourceId || '',
          }));
          csv = toCsv(['createdAt', 'actorRole', 'actorUserId', 'action', 'resourceType', 'resourceId'], rows);
        } else if (type === 'payments') {
          const rows = store.payments.map((p) => ({
            txRef: p.txRef,
            provider: p.provider,
            purpose: p.purpose,
            amountEtb: p.amountEtb,
            currency: p.currency,
            status: p.status,
            isSandbox: p.isSandbox,
            createdAt: p.createdAt,
          }));
          csv = toCsv(['txRef', 'provider', 'purpose', 'amountEtb', 'currency', 'status', 'isSandbox', 'createdAt'], rows);
        } else {
          return sendJson(res, 400, { error: 'Unknown report type. Use requests, inventory, donations, payments, or audit.' });
        }

        logAudit(claims, 'REPORT_EXPORTED_CSV', 'reports', type);
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Access-Control-Allow-Origin': '*',
        });
        return res.end(csv);
      }

      if (method === 'GET' && path === '/api/v1/notifications') {
        const list = getVisibleNotificationsForClaims(claims);
        return sendJson(res, 200, {
          notifications: list,
          unreadCount: list.filter((n) => !n.isRead).length,
        });
      }

      if (method === 'PATCH' && path === '/api/v1/notifications/read-all') {
        const list = getVisibleNotificationsForClaims(claims);
        let updatedCount = 0;
        for (const item of list) {
          const orig = store.notifications.find((n) => n.id === item.id);
          if (orig) {
            if (!Array.isArray(orig.readByUserIds)) orig.readByUserIds = [];
            if (!orig.readByUserIds.includes(claims.sub)) {
              orig.readByUserIds.push(claims.sub);
              updatedCount += 1;
            }
          }
        }
        return sendJson(res, 200, { updatedCount, unreadCount: 0 });
      }

      const notifReadMatch = path.match(/^\/api\/v1\/notifications\/([^/]+)\/read$/);
      if (method === 'PATCH' && notifReadMatch) {
        const orig = store.notifications.find((n) => n.id === notifReadMatch[1]);
        if (!orig) return sendJson(res, 404, { error: 'Notification not found' });
        const visible = getVisibleNotificationsForClaims(claims).some((n) => n.id === orig.id);
        if (!visible) return sendJson(res, 403, { error: 'Forbidden' });
        if (!Array.isArray(orig.readByUserIds)) orig.readByUserIds = [];
        if (!orig.readByUserIds.includes(claims.sub)) orig.readByUserIds.push(claims.sub);
        const list = getVisibleNotificationsForClaims(claims);
        return sendJson(res, 200, {
          notification: { ...orig, isRead: true },
          unreadCount: list.filter((n) => !n.isRead).length,
        });
      }

      if (method === 'GET' && path === '/api/v1/notifications/me') {
        const list = getVisibleNotificationsForClaims(claims);
        return sendJson(res, 200, { notifications: list });
      }

      // --- Admin User & Role Management (Hierarchical RBAC + Soft Delete) ---
      if (method === 'GET' && path === '/api/v1/admin/users') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'HOSPITAL_ADMIN']);
        const includeArchived = url.searchParams.get('includeArchived') === 'true' && isSuperAdminRole(claims.role);
        let list = store.users.filter((u) => includeArchived || !u.deletedAt).map(sanitizeUser);
        if (claims.role === 'HOSPITAL_ADMIN') {
          const me = store.users.find((u) => u.id === claims.sub);
          list = list.filter((u) => u.facilityId && u.facilityId === me?.facilityId);
        }
        return sendJson(res, 200, { users: list });
      }

      if (method === 'POST' && path === '/api/v1/admin/users') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
        const body = await readBody(req);
        const role = String(body.role || '').toUpperCase();
        if (!Object.values(ROLES).includes(role)) return sendJson(res, 400, { error: 'Invalid role.' });
        if (!canManageTargetRole(claims.role, role)) {
          return sendJson(res, 403, { error: `Forbidden: ${claims.role} cannot create ${role} accounts.` });
        }
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        if (!isValidEthiopianPhone(phone)) return sendJson(res, 400, { error: 'Valid Ethiopian phone required.' });
        if (store.users.some((u) => u.phone === phone || (email && u.email === email))) {
          return sendJson(res, 409, { error: 'User with phone or email already exists.' });
        }
        const user = {
          id: crypto.randomUUID(),
          fullName: String(body.fullName || phone).trim(),
          email: email || null,
          phone,
          passwordHash: hashPassword(body.password || 'BloodLink#2026'),
          role,
          facilityId: body.facilityId || null,
          assignedFacilityIds: Array.isArray(body.assignedFacilityIds) ? body.assignedFacilityIds : [],
          preferredLocale: body.preferredLocale || 'am',
          preferredCalendar: 'ETHIOPIAN',
          isActive: true,
          deletedAt: null,
          faydaVerified: false,
        };
        store.users.push(user);
        logAudit(claims, 'ADMIN_USER_CREATED', 'users', user.id, { role });
        return sendJson(res, 201, { user: sanitizeUser(user) });
      }

      const userEditMatch = path.match(/^\/api\/v1\/admin\/users\/([^/]+)$/);
      if (method === 'PATCH' && userEditMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
        const target = store.users.find((u) => u.id === userEditMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        if (!canManageTargetRole(claims.role, target.role)) {
          return sendJson(res, 403, { error: `Forbidden: ${claims.role} cannot modify ${target.role}.` });
        }
        const body = await readBody(req);
        if (body.fullName && String(body.fullName).trim().length >= 2) target.fullName = String(body.fullName).trim();
        if (body.facilityId !== undefined) target.facilityId = body.facilityId || null;
        if (Array.isArray(body.assignedFacilityIds) && isSuperAdminRole(claims.role)) target.assignedFacilityIds = body.assignedFacilityIds;
        logAudit(claims, 'ADMIN_USER_UPDATED', 'users', target.id);
        return sendJson(res, 200, { user: sanitizeUser(target) });
      }

      if (method === 'DELETE' && userEditMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
        const target = store.users.find((u) => u.id === userEditMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        if (!canManageTargetRole(claims.role, target.role)) {
          return sendJson(res, 403, { error: `Forbidden: ${claims.role} cannot archive ${target.role}.` });
        }
        if (isSuperAdminRole(target.role) && target.isActive && !target.deletedAt) {
          const activeSupers = store.users.filter((u) => isSuperAdminRole(u.role) && u.isActive && !u.deletedAt);
          if (activeSupers.length <= 1) {
            return sendJson(res, 409, { error: 'Cannot delete/archive the last active Super Admin.' });
          }
        }
        target.deletedAt = now().toISOString();
        target.deletedBy = claims.sub;
        target.isActive = false;
        logAudit(claims, 'USER_SOFT_DELETED', 'users', target.id, { role: target.role });
        return sendJson(res, 200, { archived: true, user: sanitizeUser(target) });
      }

      const userRestoreMatch = path.match(/^\/api\/v1\/admin\/users\/([^/]+)\/restore$/);
      if (method === 'PATCH' && userRestoreMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN']);
        const target = store.users.find((u) => u.id === userRestoreMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        target.deletedAt = null;
        target.isActive = true;
        logAudit(claims, 'USER_RESTORED', 'users', target.id);
        return sendJson(res, 200, { restored: true, user: sanitizeUser(target) });
      }

      const userRoleMatch = path.match(/^\/api\/v1\/admin\/users\/([^/]+)\/role$/);
      if (method === 'PATCH' && userRoleMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN']);
        const target = store.users.find((u) => u.id === userRoleMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        const body = await readBody(req);
        const role = String(body.role || '').toUpperCase();
        if (!Object.values(ROLES).includes(role)) return sendJson(res, 400, { error: 'Invalid role' });
        if (isSuperAdminRole(target.role) && !isSuperAdminRole(role)) {
          const activeSupers = store.users.filter((u) => isSuperAdminRole(u.role) && u.isActive && !u.deletedAt);
          if (activeSupers.length <= 1) {
            return sendJson(res, 409, { error: 'Cannot demote the last active Super Admin.' });
          }
        }
        target.role = role;
        logAudit(claims, 'USER_ROLE_CHANGED', 'users', target.id, { newRole: role });
        return sendJson(res, 200, { user: sanitizeUser(target) });
      }

      const userStatusMatch = path.match(/^\/api\/v1\/admin\/users\/([^/]+)\/status$/);
      if (method === 'PATCH' && userStatusMatch) {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
        const target = store.users.find((u) => u.id === userStatusMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        if (!canManageTargetRole(claims.role, target.role)) {
          return sendJson(res, 403, { error: `Forbidden: ${claims.role} cannot modify ${target.role} accounts.` });
        }
        const body = await readBody(req);
        if (!body.isActive && isSuperAdminRole(target.role)) {
          const activeSupers = store.users.filter((u) => isSuperAdminRole(u.role) && u.isActive && !u.deletedAt);
          if (activeSupers.length <= 1) {
            return sendJson(res, 409, { error: 'Cannot deactivate the last active Super Admin.' });
          }
        }
        target.isActive = Boolean(body.isActive);
        logAudit(claims, 'USER_STATUS_CHANGED', 'users', target.id, { isActive: target.isActive });
        return sendJson(res, 200, { user: sanitizeUser(target) });
      }

      if (method === 'GET' && path === '/api/v1/admin/audit-logs') {
        requirePerm(claims, 'audit:read');
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const actionFilter = (url.searchParams.get('action') || '').trim().toUpperCase();
        const roleFilter = (url.searchParams.get('actorRole') || '').trim().toUpperCase();
        const fromParam = url.searchParams.get('from');
        const toParam = url.searchParams.get('to');
        const fromTs = fromParam ? new Date(fromParam).getTime() : null;
        const toTs = toParam ? new Date(`${toParam}T23:59:59.999Z`).getTime() : null;

        const filtered = store.auditLogs.filter((l) => {
          if (actionFilter && !String(l.action || '').toUpperCase().includes(actionFilter)) return false;
          if (roleFilter && String(l.actorRole || '').toUpperCase() !== roleFilter) return false;
          const ts = new Date(l.createdAt).getTime();
          if (fromTs && !Number.isNaN(fromTs) && ts < fromTs) return false;
          if (toTs && !Number.isNaN(toTs) && ts > toTs) return false;
          if (q) {
            const hay = `${l.action} ${l.actorRole || ''} ${l.actorUserId || ''} ${l.resourceType} ${l.resourceId || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        return sendJson(res, 200, { auditLogs: filtered.slice(0, 200), total: filtered.length });
      }

      if (method === 'GET' && path === '/api/v1/admin/contact-messages') {
        requirePerm(claims, 'contact:read');
        return sendJson(res, 200, { messages: store.contactMessages });
      }

      const msgMatch = path.match(/^\/api\/v1\/admin\/contact-messages\/([^/]+)$/);
      if (method === 'PATCH' && msgMatch) {
        requirePerm(claims, 'contact:update');
        const msg = store.contactMessages.find((m) => m.id === msgMatch[1]);
        if (!msg) return sendJson(res, 404, { error: 'Message not found' });
        const body = await readBody(req);
        if (['OPEN', 'IN_REVIEW', 'RESOLVED'].includes(body.status)) msg.status = body.status;
        logAudit(claims, 'CONTACT_MESSAGE_UPDATED', 'contact_messages', msg.id, { status: msg.status });
        return sendJson(res, 200, { message: msg });
      }

      if (method === 'GET' && path === '/api/v1/admin/settings') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN']);
        return sendJson(res, 200, store.systemSettings);
      }

      if (method === 'PUT' && path === '/api/v1/admin/settings') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN']);
        const body = await readBody(req);
        store.systemSettings = { ...store.systemSettings, ...body };
        logAudit(claims, 'SYSTEM_SETTINGS_UPDATED', 'system_settings', 'global');
        return sendJson(res, 200, store.systemSettings);
      }

      // --- Facilities ---
      if (method === 'GET' && path === '/api/v1/facilities') {
        return sendJson(res, 200, { facilities: store.facilities });
      }

      if (method === 'POST' && path === '/api/v1/facilities') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN']);
        const body = await readBody(req);
        const facility = {
          id: crypto.randomUUID(),
          code: String(body.code || `FAC-${store.facilities.length + 1}`).toUpperCase(),
          name: String(body.name || '').trim(),
          nameAm: String(body.nameAm || body.name || '').trim(),
          facilityType: body.facilityType === 'HOSPITAL' ? 'HOSPITAL' : 'BLOOD_BANK',
          areaType: body.areaType === 'RURAL' ? 'RURAL' : 'URBAN',
          region: String(body.region || 'Addis Ababa'),
          city: String(body.city || 'Addis Ababa'),
          location: body.location || { lat: 9.0108, lon: 38.7525 },
        };
        if (!facility.name) return sendJson(res, 400, { error: 'Facility name is required' });
        store.facilities.push(facility);
        logAudit(claims, 'FACILITY_CREATED', 'facilities', facility.id, { code: facility.code });
        return sendJson(res, 201, { facility });
      }

      // --- Drives / Campaigns & Volunteers ---
      if (method === 'GET' && path === '/api/v1/drives') {
        return sendJson(res, 200, {
          drives: store.drives.map((d) => ({
            ...d,
            startsAtEthiopian: gregorianToEthiopian(d.startsAt),
            volunteersRegistered: store.volunteerRegistrations.filter((v) => v.driveId === d.id && v.status !== 'CANCELLED').length,
          })),
        });
      }

      if (method === 'POST' && path === '/api/v1/drives') {
        requirePerm(claims, 'drives:write');
        const body = await readBody(req);
        const drive = {
          id: crypto.randomUUID(),
          facilityId: body.facilityId || store.facilities[0].id,
          title: String(body.title || '').trim(),
          titleAm: String(body.titleAm || body.title || '').trim(),
          venue: String(body.venue || '').trim(),
          areaType: body.areaType === 'RURAL' ? 'RURAL' : 'URBAN',
          location: body.location || { lat: 9.0108, lon: 38.7525 },
          startsAt: body.startsAt || new Date(now().getTime() + 72 * 3600 * 1000).toISOString(),
          endsAt: body.endsAt || new Date(now().getTime() + 79 * 3600 * 1000).toISOString(),
          capacity: Math.max(10, Number(body.capacity || 80)),
          bookedCount: 0,
          status: 'PLANNED',
        };
        if (!drive.title || !drive.venue) return sendJson(res, 400, { error: 'Drive title and venue are required.' });
        store.drives.push(drive);
        logAudit(claims, 'DRIVE_CREATED', 'mobile_drives', drive.id, { title: drive.title });
        return sendJson(res, 201, { drive });
      }

      const volunteerMatch = path.match(/^\/api\/v1\/campaigns\/([^/]+)\/volunteer$/);
      if (method === 'POST' && volunteerMatch) {
        requireAnyRole(claims, ['VOLUNTEER', 'DONOR', 'ADMIN', 'SUPER_ADMIN', 'SYSTEM_ADMIN']);
        const drive = store.drives.find((d) => d.id === volunteerMatch[1]);
        if (!drive) return sendJson(res, 404, { error: 'Campaign not found' });
        const existing = store.volunteerRegistrations.find((v) => v.userId === claims.sub && v.driveId === drive.id && v.status !== 'CANCELLED');
        if (existing) return sendJson(res, 200, { registration: existing, alreadyRegistered: true });
        const body = await readBody(req);
        const registration = {
          id: crypto.randomUUID(),
          userId: claims.sub,
          driveId: drive.id,
          driveTitle: drive.title,
          driveTitleAm: drive.titleAm,
          venue: drive.venue,
          startsAt: drive.startsAt,
          roleNote: String(body.roleNote || 'Donor Support & Registration'),
          status: 'REGISTERED',
          createdAt: now().toISOString(),
        };
        store.volunteerRegistrations.push(registration);
        emitNotification({
          recipientUserId: claims.sub,
          kind: 'VOLUNTEER_CONFIRMED',
          title: 'Volunteer Registration Confirmed',
          titleAm: 'የበጎ ፈቃድ ምዝገባዎ ተረጋግጧል',
          body: `Registered for campaign: ${drive.title}`,
          bodyAm: `ለዘመቻ ተመዝግበዋል፡ ${drive.titleAm}`,
        });
        emitNotification({
          recipientRole: 'BLOOD_BANK_ADMIN',
          kind: 'VOLUNTEER_CONFIRMED',
          title: 'New Campaign Volunteer',
          titleAm: 'አዲስ የዘመቻ በጎ ፈቃደኛ',
          body: `A volunteer registered for ${drive.title}.`,
          bodyAm: `ለ${drive.titleAm} አዲስ በጎ ፈቃደኛ ተመዝግቧል።`,
        });
        logAudit(claims, 'VOLUNTEER_REGISTERED', 'mobile_drives', drive.id);
        return sendJson(res, 201, { registration });
      }

      if (method === 'GET' && path === '/api/v1/volunteer/my-registrations') {
        return sendJson(res, 200, {
          registrations: store.volunteerRegistrations.filter((v) => v.userId === claims.sub),
        });
      }

      // --- Eligibility Rules ---
      if (method === 'GET' && path === '/api/v1/eligibility-rules') {
        return sendJson(res, 200, eligibility.rules);
      }

      if (method === 'PUT' && path === '/api/v1/eligibility-rules') {
        requirePerm(claims, 'rules:write');
        const body = await readBody(req);
        const updated = eligibility.updateRules(body);
        store.eligibilityRules = updated;
        matching.rules = { ...updated };
        inventory.rules = { ...updated };
        logAudit(claims, 'ELIGIBILITY_RULES_UPDATED', 'eligibility_rules', String(updated.version));
        return sendJson(res, 200, updated);
      }

      // --- Donors & Screening ---
      if (method === 'GET' && path === '/api/v1/donor/me') {
        const donor = store.donors.find((d) => d.userId === claims.sub);
        if (!donor) return sendJson(res, 404, { error: 'Donor profile not found' });
        return sendJson(res, 200, {
          donor,
          qrCard: qr.issueCard(donor),
          badges: computeEarnedBadges(donor.totalVerifiedDonations, donor.donorCode),
          appointments: store.appointments.filter((a) => a.donorId === claims.sub),
          screenings: store.screenings.filter((s) => s.donorId === claims.sub),
        });
      }

      if (method === 'GET' && path === '/api/v1/donors') {
        requireAnyRole(claims, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'MEDICAL_STAFF', 'LAB_TECH']);
        return sendJson(res, 200, { donors: store.donors.filter((d) => !d.anonymisedAt) });
      }

      if (method === 'POST' && path === '/api/v1/donors/register') {
        const body = await readBody(req);
        const donor = {
          userId: claims.sub,
          donorCode: `BL-ET-${String(store.donors.length + 1).padStart(4, '0')}`,
          fullName: body.fullName,
          dateOfBirth: body.dateOfBirth,
          sex: body.sex,
          weightKg: body.weightKg,
          lastHemoglobinGdl: body.hemoglobinGdl ?? null,
          selfReportedBloodType: body.selfReportedBloodType || 'UNKNOWN',
          verifiedBloodType: 'UNKNOWN',
          bloodTypeVerified: false,
          deferralStatus: 'UNKNOWN',
          lastDonationAt: null,
          totalVerifiedDonations: 0,
          homeAreaType: body.homeAreaType || 'URBAN',
          homeLocation: body.homeLocation || { lat: 9.0108, lon: 38.7525 },
          lastNotificationAt: null,
          qrPublicToken: `QR-${crypto.randomUUID().slice(0, 12)}`,
        };
        store.donors.push(donor);
        return sendJson(res, 201, { donor, qrCard: qr.issueCard(donor) });
      }

      const verifyBtMatch = path.match(/^\/api\/v1\/donors\/([^/]+)\/verify-blood-type$/);
      if (method === 'POST' && verifyBtMatch) {
        requirePerm(claims, 'donor:verify_blood_type');
        const donor = store.donors.find((d) => d.userId === verifyBtMatch[1]);
        if (!donor) return sendJson(res, 404, { error: 'Donor not found' });
        const body = await readBody(req);
        if (!BLOOD_TYPES.includes(body.bloodType)) return sendJson(res, 400, { error: 'Invalid blood type' });
        donor.verifiedBloodType = body.bloodType;
        donor.bloodTypeVerified = true;
        logAudit(claims, 'DONOR_BLOOD_TYPE_VERIFIED', 'donor_profiles', donor.userId, { bloodType: body.bloodType });
        return sendJson(res, 200, { donor });
      }

      const screenMatch = path.match(/^\/api\/v1\/donors\/([^/]+)\/screenings$/);
      if (method === 'POST' && screenMatch) {
        const donorId = screenMatch[1];
        const donor = store.donors.find((d) => d.userId === donorId);
        if (!donor) return sendJson(res, 404, { error: 'Donor not found' });
        const body = await readBody(req);
        const verdict = eligibility.evaluate(donor, body.screening || body, now());
        donor.deferralStatus = verdict.status;
        donor.deferredUntil = verdict.deferredUntil;
        store.screenings.unshift({ donorId, ...verdict, createdAt: now().toISOString() });
        return sendJson(res, 200, { donorId, ...verdict });
      }

      const qrMatch = path.match(/^\/api\/v1\/donors\/([^/]+)\/qr-card$/);
      if (method === 'GET' && qrMatch) {
        const donor = store.donors.find((d) => d.userId === qrMatch[1]);
        if (!donor) return sendJson(res, 404, { error: 'Donor not found' });
        return sendJson(res, 200, qr.issueCard(donor));
      }

      const badgeMatch = path.match(/^\/api\/v1\/donors\/([^/]+)\/badges$/);
      if (method === 'GET' && badgeMatch) {
        const donor = store.donors.find((d) => d.userId === badgeMatch[1]);
        if (!donor) return sendJson(res, 404, { error: 'Donor not found' });
        return sendJson(res, 200, {
          donorCode: donor.donorCode,
          totalVerifiedDonations: donor.totalVerifiedDonations,
          badges: computeEarnedBadges(donor.totalVerifiedDonations, donor.donorCode),
        });
      }

      // --- Appointments & Offline Sync Batch ---
      if (method === 'POST' && path === '/api/v1/appointments') {
        const body = await readBody(req);
        const idempotencyKey = req.headers['idempotency-key'] || body.idempotencyKey;
        if (idempotencyKey) {
          const existing = store.appointments.find((a) => a.idempotencyKey === idempotencyKey);
          if (existing) return sendJson(res, 200, { appointment: existing, deduplicated: true });
        }
        const appointment = {
          id: crypto.randomUUID(),
          donorId: claims.sub,
          facilityId: body.facilityId || store.facilities[0].id,
          driveId: body.driveId || null,
          scheduledAt: body.scheduledAt,
          status: 'BOOKED',
          qrCheckinToken: `CHK-${crypto.randomUUID().slice(0, 8)}`,
          idempotencyKey: idempotencyKey || null,
        };
        store.appointments.push(appointment);
        emitNotification({
          recipientUserId: claims.sub,
          kind: 'APPOINTMENT_BOOKED',
          title: 'Donation Appointment Confirmed',
          titleAm: 'የደም ልገሳ ቀጠሮ ተረጋግጧል',
          body: `Scheduled for ${appointment.scheduledAt}`,
          bodyAm: `የቀጠሮ ጊዜ፡ ${appointment.scheduledAt}`,
        });
        return sendJson(res, 201, { appointment });
      }

      const cancelApptMatch = path.match(/^\/api\/v1\/appointments\/([^/]+)\/cancel$/);
      if (method === 'POST' && cancelApptMatch) {
        const appt = store.appointments.find((a) => a.id === cancelApptMatch[1]);
        if (!appt) return sendJson(res, 404, { error: 'Appointment not found' });
        if (appt.donorId !== claims.sub && !isSuperAdminRole(claims.role) && claims.role !== 'BLOOD_BANK_ADMIN') {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        appt.status = 'CANCELLED';
        return sendJson(res, 200, { appointment: appt });
      }

      if (method === 'POST' && path === '/api/v1/sync/batch') {
        enforceRateLimit(mutationLimiter, `sync:${clientIp}`);
        const body = await readBody(req);
        const actions = Array.isArray(body.actions) ? body.actions : [];
        if (!store.syncResults) store.syncResults = new Map();
        const results = [];
        for (const action of actions) {
          const key = action.idempotencyKey;
          if (!key) {
            results.push({ status: 400, deduplicated: false, error: 'idempotencyKey is required' });
            continue;
          }
          if (store.syncResults.has(key)) {
            results.push({ ...store.syncResults.get(key), deduplicated: true });
            continue;
          }
          let outcome;
          if (action.method === 'POST' && action.path === '/appointments') {
            const payload = action.body || {};
            const appointment = {
              id: crypto.randomUUID(),
              donorId: claims.sub,
              facilityId: payload.facilityId,
              driveId: payload.driveId || null,
              scheduledAt: payload.scheduledAt,
              status: 'BOOKED',
              qrCheckinToken: `CHK-${crypto.randomUUID().slice(0, 8)}`,
              idempotencyKey: key,
            };
            store.appointments.push(appointment);
            outcome = { idempotencyKey: key, path: action.path, status: 201, deduplicated: false, result: { appointment } };
          } else if (action.method === 'POST' && /^\/donors\/[^/]+\/screenings$/.test(action.path || '')) {
            const donorId = action.path.split('/')[2];
            const donor = store.donors.find((d) => d.userId === donorId);
            if (!donor) {
              outcome = { idempotencyKey: key, path: action.path, status: 404, deduplicated: false, error: 'Donor not found' };
            } else {
              const verdict = eligibility.evaluate(donor, action.body?.screening || action.body || {}, now());
              donor.deferralStatus = verdict.status;
              donor.deferredUntil = verdict.deferredUntil;
              store.screenings.unshift({ donorId, idempotencyKey: key, ...verdict, createdAt: now().toISOString() });
              outcome = { idempotencyKey: key, path: action.path, status: 200, deduplicated: false, result: verdict };
            }
          } else {
            outcome = { idempotencyKey: key, path: action.path, status: 400, deduplicated: false, error: 'Unsupported sync action' };
          }
          if (outcome.status < 400) store.syncResults.set(key, outcome);
          results.push(outcome);
        }
        return sendJson(res, 200, {
          total: results.length,
          deduplicatedCount: results.filter((r) => r.deduplicated).length,
          results,
        });
      }

      if (method === 'POST' && path === '/api/v1/appointments/check-in') {
        requirePerm(claims, 'appointments:checkin');
        const body = await readBody(req);
        const verified = qr.verifyCard(body.qrString);
        return sendJson(res, 200, { checkedIn: true, donorCard: verified, checkedInAt: now().toISOString() });
      }

      // --- Blood Requests (Cross-organization isolated for Hospital roles) ---
      if (method === 'GET' && path === '/api/v1/requests') {
        let rows = store.requests;
        if (claims.role === 'REQUESTER') {
          rows = rows.filter((r) => r.requesterUserId === claims.sub);
        } else if (claims.role === 'HOSPITAL_ADMIN' || claims.role === 'HOSPITAL_STAFF') {
          const me = store.users.find((u) => u.id === claims.sub);
          if (me?.facilityId) {
            rows = rows.filter((r) => r.hospitalFacilityId === me.facilityId);
          }
        }
        return sendJson(res, 200, {
          requests: rows.map((r) => calculateRequestProgress(r)),
        });
      }

      if (method === 'POST' && path === '/api/v1/requests') {
        requirePerm(claims, 'requests:create');
        const body = await readBody(req);
        if (body.patientName) {
          return sendJson(res, 400, { error: 'Privacy policy forbids patientName; provide patientRefCode only.' });
        }
        const request = {
          id: crypto.randomUUID(),
          requestCode: `REQ-2026-${String(store.requests.length + 1).padStart(4, '0')}`,
          hospitalFacilityId: body.hospitalFacilityId || store.facilities[1].id,
          bloodBankFacilityId: body.bloodBankFacilityId || store.facilities[0].id,
          requesterUserId: claims.sub,
          urgency: ['CRITICAL', 'URGENT', 'ROUTINE'].includes(body.urgency) ? body.urgency : 'ROUTINE',
          bloodType: body.bloodType,
          componentType: body.componentType || 'RBC',
          unitsRequested: Math.max(1, Number(body.unitsRequested || 1)),
          unitsReserved: 0,
          unitsIssued: 0,
          status: 'OPEN',
          patientRefCode: String(body.patientRefCode || `PT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`),
          wardLabel: body.wardLabel || 'General',
          neededBy: body.neededBy || new Date(now().getTime() + 6 * 3600 * 1000).toISOString(),
        };
        store.requests.unshift(request);
        for (const rRole of ['BLOOD_BANK_ADMIN', 'ADMIN', 'SUPER_ADMIN']) {
          emitNotification({
            recipientRole: rRole,
            kind: 'BLOOD_REQUEST_CREATED',
            title: `${request.urgency} ${request.bloodType} Request`,
            titleAm: `አዲስ ${request.urgency} ${request.bloodType} የደም ጥያቄ`,
            body: `Ref ${request.patientRefCode} requires ${request.unitsRequested} unit(s) of ${request.componentType}.`,
            bodyAm: `መለያ ${request.patientRefCode} — ${request.unitsRequested} ዩኒት ${request.componentType}።`,
          });
        }
        logAudit(claims, 'BLOOD_REQUEST_CREATED', 'blood_requests', request.id, { urgency: request.urgency, bloodType: request.bloodType });
        broadcastEvent('request.updated', { id: request.id, urgency: request.urgency, bloodType: request.bloodType });
        return sendJson(res, 201, calculateRequestProgress(request));
      }

      const matchRoute = path.match(/^\/api\/v1\/requests\/([^/]+)\/match$/);
      if (method === 'POST' && matchRoute) {
        requirePerm(claims, 'requests:match');
        const request = store.requests.find((r) => r.id === matchRoute[1]);
        if (!request) return sendJson(res, 404, { error: 'Request not found' });
        const facility = store.facilities.find((f) => f.id === request.hospitalFacilityId) || store.facilities[0];
        const result = matching.matchForRequest({
          request,
          facility,
          donors: store.donors,
          units: store.units,
          now: now(),
        });
        const templateKey = request.urgency === 'CRITICAL' ? 'DONATION_CALL_CRITICAL' : 'DONATION_CALL_ROUTINE';
        const preview = renderPrivacySafeNotification(templateKey, 'am');
        return sendJson(res, 200, { ...result, notificationPreview: preview });
      }

      // --- Inventory FEFO & Lab TTI ---
      if (method === 'GET' && path === '/api/v1/inventory/units') {
        const bloodType = url.searchParams.get('bloodType') || undefined;
        const componentType = url.searchParams.get('componentType') || undefined;
        return sendJson(res, 200, {
          fefoAvailable: inventory.listAvailableFefo(store.units, { bloodType, componentType }, now()),
          allUnits: store.units,
        });
      }

      if (method === 'POST' && path === '/api/v1/inventory/units') {
        requirePerm(claims, 'inventory:collect');
        const body = await readBody(req);
        if (!BLOOD_TYPES.includes(body.bloodType)) return sendJson(res, 400, { error: 'Invalid blood type' });
        const collectedAt = now().toISOString();
        const shelfDays = body.componentType === 'PLATELETS' ? 5 : 42;
        const unit = {
          id: crypto.randomUUID(),
          unitCode: `UNIT-ET-${String(26010 + store.units.length)}`,
          donorId: body.donorId || null,
          facilityId: body.facilityId || store.facilities[0].id,
          bloodType: body.bloodType,
          componentType: body.componentType || 'RBC',
          status: 'COLLECTED',
          volumeMl: Number(body.volumeMl || 450),
          collectedAt,
          expiresAt: new Date(now().getTime() + shelfDays * 86400000).toISOString(),
          ttiOverallStatus: 'PENDING',
          version: 1,
        };
        store.units.unshift(unit);
        logAudit(claims, 'UNIT_COLLECTED', 'blood_units', unit.id, { bloodType: unit.bloodType });
        broadcastEvent('inventory.updated', { id: unit.id, status: unit.status });
        return sendJson(res, 201, { unit });
      }

      const transMatch = path.match(/^\/api\/v1\/inventory\/units\/([^/]+)\/transition$/);
      if (method === 'POST' && transMatch) {
        requirePerm(claims, 'inventory:transition');
        const idx = store.units.findIndex((u) => u.id === transMatch[1]);
        if (idx === -1) return sendJson(res, 404, { error: 'Unit not found' });
        const body = await readBody(req);
        const result = inventory.transitionUnit(store.units[idx], body.targetStatus, {
          actorUserId: claims.sub,
          reason: body.reason ?? null,
          requestId: body.requestId ?? null,
          now: now(),
        });
        store.units[idx] = result.unit;
        store.unitHistory.push(result.historyEntry);
        logAudit(claims, 'UNIT_TRANSITION', 'blood_units', result.unit.id, { to: result.unit.status });
        return sendJson(res, 200, result);
      }

      if (method === 'GET' && path === '/api/v1/inventory/alerts/expiring') {
        return sendJson(res, 200, { alerts: inventory.getExpiryAlerts(store.units, now()) });
      }

      const ttiMatch = path.match(/^\/api\/v1\/inventory\/units\/([^/]+)\/tti$/);
      if (method === 'POST' && ttiMatch) {
        requirePerm(claims, 'inventory:tti');
        const idx = store.units.findIndex((u) => u.id === ttiMatch[1]);
        if (idx === -1) return sendJson(res, 404, { error: 'Unit not found' });
        const body = await readBody(req);
        const result = inventory.recordTtiResults(store.units[idx], body, { actorUserId: claims.sub, now: now() });
        store.units[idx] = result.unit;
        store.unitHistory.push(result.historyEntry);
        let notification = null;
        if (result.privateCounselingRequired) {
          notification = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'am');
          const enNotif = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'en');
          emitNotification({
            recipientUserId: result.unit.donorId,
            kind: 'PRIVATE_COUNSELING',
            title: enNotif.title,
            titleAm: notification.title,
            body: enNotif.body,
            bodyAm: notification.body,
          });
        }
        logAudit(claims, 'UNIT_TTI_RECORDED', 'blood_units', result.unit.id, { status: result.unit.status });
        return sendJson(res, 200, { ...result, counselingNotification: notification });
      }

      // --- PDPP Proclamation No. 1321/2024 ---
      if (method === 'GET' && path === '/api/v1/pdpp/me/export') {
        const user = store.users.find((u) => u.id === claims.sub);
        const donor = store.donors.find((d) => d.userId === claims.sub);
        if (!user) return sendJson(res, 404, { error: 'User not found' });
        return sendJson(res, 200, pdpp.buildDataExport({
          user,
          donor,
          appointments: store.appointments.filter((a) => a.donorId === claims.sub),
          screenings: store.screenings.filter((s) => s.donorId === claims.sub),
          consents: store.consents.filter((c) => c.userId === claims.sub),
        }, now()));
      }

      if (method === 'POST' && path === '/api/v1/pdpp/me/delete') {
        const uIdx = store.users.findIndex((u) => u.id === claims.sub);
        if (uIdx === -1) return sendJson(res, 404, { error: 'User not found' });
        const dIdx = store.donors.findIndex((d) => d.userId === claims.sub);
        const result = pdpp.anonymiseDonorRecords(
          { user: store.users[uIdx], donor: dIdx >= 0 ? store.donors[dIdx] : null },
          now(),
        );
        store.users[uIdx] = result.user;
        if (dIdx >= 0) store.donors[dIdx] = result.donor;
        logAudit(claims, 'PDPP_ERASURE_ANONYMISED', 'users', claims.sub);
        return sendJson(res, 202, result);
      }

      return sendJson(res, 404, { error: `Route not found: ${method} ${path}` });
    } catch (err) {
      const status = err.status || (/invalid|required|malformed|expired|blocked|unauthorized/i.test(err.message) ? 400 : 500);
      return sendJson(res, status, { error: err.message });
    }
  });

  return { server, store };
}

if (process.argv[1] && import.meta.url === pathToFileURL(pathResolve(process.argv[1])).href) {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    console.error(
      'REFUSING TO START: backend/scripts/dev-server.mjs is an in-memory DEVELOPMENT preview server with demo seed accounts. ' +
      'Use the NestJS production entrypoint (node dist/main.js) with PostgreSQL persistence.',
    );
    process.exit(1);
  }
  const port = Number(process.env.PORT || 3000);
  const { server } = createBloodLinkApp();
  server.listen(port, () => {
    console.log(`BloodLink Ethiopia API running on http://localhost:${port}/api/v1 (DEV IN-MEMORY PREVIEW ONLY)`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}; closing BloodLink dev server gracefully...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
