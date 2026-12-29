import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import type pg from 'pg';
import {
  AuthTokenService,
  FaydaMockService,
  PUBLIC_REGISTERABLE_ROLES,
  hashPassword,
  hmacSha256Hex,
  isValidEthiopianPhone,
  normalizeEthiopianPhone,
  sha256Hex,
  timingSafeHexEqual,
  validatePasswordStrength,
  verifyPassword,
} from '../core/auth-and-security.mjs';
import {
  ChangePasswordDto,
  DisableMfaDto,
  ForgotPasswordDto,
  GoogleAuthDto,
  LinkGoogleDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegisterDto,
  RequestOtpDto,
  ResetPasswordDto,
  VerifyMfaDto,
  VerifyOtpDto,
  VerifyRegisterOtpDto,
} from '../dto/security.dto.js';
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../core/totp.mjs';
import { DatabaseService, applySecurityContextTx, toDbSecurityContext } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';
import { AuthGuardService, sanitizeUserRow } from '../infrastructure/auth-guard.service.js';
import { SmsService } from '../infrastructure/sms.service.js';
import { GoogleAuthService } from '../infrastructure/google-auth.service.js';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AUTH_RATE_MAX = Number(process.env.AUTH_RATE_LIMIT_MAX || 60);
const OTP_TTL_SECONDS = 300;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;
const REGISTER_TOKEN_TTL_SECONDS = 600;
const REFRESH_COOKIE_NAME = 'bl_refresh';

function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

function resolveCookiePolicy(): { sameSite: 'Strict' | 'Lax' | 'None'; secure: boolean } {
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  const raw = String(process.env.COOKIE_SAMESITE || 'Strict').trim().toLowerCase();
  const sameSite: 'Strict' | 'Lax' | 'None' =
    raw === 'none' ? 'None' : raw === 'lax' ? 'Lax' : 'Strict';
  // Browsers require Secure whenever SameSite=None.
  const secure = isProd || sameSite === 'None';
  return { sameSite, secure };
}

function setRefreshCookie(res: Response, refreshToken: string): void {
  const { sameSite, secure } = resolveCookiePolicy();
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Path=/api/v1/auth',
    `Max-Age=${30 * 24 * 60 * 60}`,
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearRefreshCookie(res: Response): void {
  const { sameSite, secure } = resolveCookiePolicy();
  const attrs = [
    `${REFRESH_COOKIE_NAME}=`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Path=/api/v1/auth',
    'Max-Age=0',
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

@Controller()
export class AuthController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuthTokenService) private readonly tokens: AuthTokenService,
    @Inject(FaydaMockService) private readonly fayda: FaydaMockService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(SmsService) private readonly sms: SmsService,
    @Inject(GoogleAuthService) private readonly googleAuth: GoogleAuthService,
  ) {}

  private async enforceLimit(bucket: string, key: string, max = AUTH_RATE_MAX, windowMs = 60_000): Promise<void> {
    const check = await this.redis.checkRateLimit(bucket, key, max, windowMs);
    if (!check.allowed) {
      throw new BadRequestException(`Too many requests. Retry in ${check.retryAfterSeconds}s`);
    }
  }

  private async issuePersistedTokenPair(
    client: pg.PoolClient,
    user: { id: string; role: string; phone: string },
    deviceId: string,
  ) {
    const pair = this.tokens.issueTokenPair(user, deviceId);
    const expiresAt = new Date(Date.now() + pair.refreshExpiresInSeconds * 1000).toISOString();
    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [user.id, sha256Hex(pair.refreshToken), deviceId || 'api', expiresAt],
    );
    return pair;
  }

  @Post('auth/otp/request')
  @HttpCode(200)
  async requestOtp(@Req() req: Request, @Body() body: RequestOtpDto) {
    await this.enforceLimit('auth-otp-ip', req.ip || 'local', Number(process.env.OTP_IP_RATE_LIMIT_MAX || 15), 15 * 60_000);
    const phone = normalizeEthiopianPhone(body.phone);
    if (!isValidEthiopianPhone(phone)) {
      throw new BadRequestException('Invalid Ethiopian phone number. Use +2519XXXXXXXX or +2517XXXXXXXX');
    }
    const purpose = (['LOGIN', 'REGISTER', 'STEP_UP'].includes(String(body.purpose || '').toUpperCase())
      ? String(body.purpose).toUpperCase()
      : 'LOGIN') as 'LOGIN' | 'REGISTER' | 'STEP_UP';
    const locale: 'am' | 'en' = body.locale === 'en' ? 'en' : 'am';

    // Check existing account early for REGISTER so we never waste SMS quota on duplicate numbers.
    if (purpose === 'REGISTER') {
      const existingUser = await this.db.query('SELECT id FROM users WHERE phone = $1 LIMIT 1', [phone]);
      if ((existingUser.rowCount ?? 0) > 0) {
        throw new ConflictException('An account with this phone number already exists.');
      }
    }

    // DB-backed per-phone resend cooldown (60s) and hourly abuse cap (5/hour) across instances.
    const recentRes = await this.db.query(
      `SELECT
         COUNT(*)::int AS hour_count,
         MAX(created_at) AS last_created_at
       FROM otp_challenges
       WHERE phone = $1
         AND purpose = $2
         AND created_at > NOW() - INTERVAL '1 hour'`,
      [phone, purpose],
    );
    const hourCount = Number(recentRes.rows[0]?.hour_count || 0);
    const lastCreatedAt = recentRes.rows[0]?.last_created_at ? new Date(recentRes.rows[0].last_created_at).getTime() : 0;
    if (lastCreatedAt) {
      const elapsedSec = Math.floor((Date.now() - lastCreatedAt) / 1000);
      if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
        const retryAfterSeconds = OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
        throw new HttpException(
          { message: `Please wait ${retryAfterSeconds}s before requesting another code.`, retryAfterSeconds },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    if (hourCount >= OTP_MAX_PER_HOUR) {
      throw new HttpException(
        { message: 'Too many OTP requests for this phone number. Please try again in an hour.', retryAfterSeconds: 3600 },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString();
    const ipHash = sha256Hex(req.ip || 'local').slice(0, 32);

    const inserted = await this.db.withTransaction(async (client) => {
      // Invalidate any prior unconsumed challenges for the same phone and purpose.
      await client.query(
        `UPDATE otp_challenges
         SET consumed_at = NOW()
         WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL`,
        [phone, purpose],
      );
      const ins = await client.query(
        `INSERT INTO otp_challenges (phone, otp_hash, purpose, attempts, max_attempts, expires_at, request_ip_hash, sms_status)
         VALUES ($1, $2, $3, 0, $4, $5, $6, 'PENDING')
         RETURNING id`,
        [phone, hmacSha256Hex(`${phone}:${otp}`), purpose, OTP_MAX_ATTEMPTS, expiresAt, ipHash],
      );
      return String(ins.rows[0].id);
    });

    let delivery;
    try {
      delivery = await this.sms.sendOtp({
        to: phone,
        code: otp,
        purpose,
        ttlMinutes: Math.floor(OTP_TTL_SECONDS / 60),
        locale,
      });
    } catch (err) {
      await this.db.query(
        `UPDATE otp_challenges SET sms_status = 'FAILED', consumed_at = NOW() WHERE id = $1`,
        [inserted],
      );
      await this.auth.logAudit(
        null,
        'OTP_SMS_DELIVERY_FAILED',
        'otp_challenges',
        inserted,
        { phoneHash: sha256Hex(phone).slice(0, 16), purpose },
      );
      throw err;
    }

    await this.db.query(
      `UPDATE otp_challenges
       SET sms_status = $1, provider_name = $2, provider_message_id = $3
       WHERE id = $4`,
      [delivery.status, delivery.provider, delivery.messageId, inserted],
    );

    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
    const isMock = !isProd && delivery.provider === 'mock';
    return {
      queued: true,
      phone,
      channel: isMock ? 'MOCK_SMS' : 'SMS',
      deliveryStatus: isMock ? 'MOCK_NOT_SENT' : 'SENT',
      provider: delivery.provider,
      expiresInSeconds: OTP_TTL_SECONDS,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      ...(isMock ? { devOtp: otp } : {}),
    };
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  async verifyOtp(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: VerifyOtpDto,
  ) {
    await this.enforceLimit('auth-otp-verify', req.ip || 'local');
    const phone = normalizeEthiopianPhone(body.phone);
    const otp = String(body.otp || '').trim();
    if (!isValidEthiopianPhone(phone) || !/^\d{6}$/.test(otp)) {
      throw new BadRequestException('Valid Ethiopian phone and 6-digit OTP code are required.');
    }

    const txOut = await this.db.withTransaction(async (client) => {
      const chRes = await client.query(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM otp_challenges
         WHERE phone = $1 AND purpose = 'LOGIN' AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [phone],
      );
      if (chRes.rowCount === 0) return { ok: false as const, message: 'No active OTP challenge' };
      const ch = chRes.rows[0];
      if (new Date(ch.expires_at).getTime() <= Date.now()) {
        await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);
        return { ok: false as const, message: 'OTP expired' };
      }
      if (ch.attempts >= ch.max_attempts) {
        await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);
        return { ok: false as const, message: 'OTP max attempts exceeded' };
      }

      const expectedHash = hmacSha256Hex(`${phone}:${otp}`);
      if (!timingSafeHexEqual(ch.otp_hash, expectedHash)) {
        const nextAttempts = Number(ch.attempts) + 1;
        await client.query(
          'UPDATE otp_challenges SET attempts = $1, consumed_at = CASE WHEN $1 >= max_attempts THEN NOW() ELSE NULL END WHERE id = $2',
          [nextAttempts, ch.id],
        );
        await this.auth.logAudit(null, 'FAILED_OTP_VERIFY', 'otp_challenges', ch.id, { phoneHash: sha256Hex(phone).slice(0, 16), attempts: nextAttempts }, client);
        return { ok: false as const, message: 'Invalid OTP code' };
      }
      await client.query('UPDATE otp_challenges SET attempts = attempts + 1, verified_at = NOW(), consumed_at = NOW() WHERE id = $1', [ch.id]);

      // Resolve existing user or create DONOR only — NEVER trust client-supplied role/userId.
      let userRes = await client.query(
        `SELECT id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at
         FROM users WHERE phone = $1`,
        [phone],
      );
      if (userRes.rowCount === 0) {
        userRes = await client.query(
          `INSERT INTO users (phone, full_name, role, preferred_locale, preferred_calendar, is_active, phone_verified, phone_verified_at)
           VALUES ($1, $1, 'DONOR', 'am', 'ETHIOPIAN', TRUE, TRUE, NOW())
           RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                     preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
          [phone],
        );
      } else {
        await client.query(
          'UPDATE users SET phone_verified = TRUE, phone_verified_at = COALESCE(phone_verified_at, NOW()) WHERE id = $1',
          [userRes.rows[0].id],
        );
      }
      const user = sanitizeUserRow(userRes.rows[0]);
      if (!user.isActive || user.deletedAt) throw new ForbiddenException('Account is deactivated.');

      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      const pair = await this.issuePersistedTokenPair(client, user, body.deviceId || 'api');
      await this.auth.logAudit(user, 'OTP_LOGIN', 'users', user.id, {}, client);
      return { ok: true as const, data: { ...pair, user } };
    });
    if (!txOut.ok) {
      throw new UnauthorizedException(txOut.message);
    }
    setRefreshCookie(res, txOut.data.refreshToken);
    return txOut.data;
  }

  @Post('auth/register')
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: RegisterDto,
  ) {
    await this.enforceLimit('auth-register', req.ip || 'local');
    const requestedRole = String(body.role || 'DONOR').toUpperCase();
    if (!PUBLIC_REGISTERABLE_ROLES.includes(requestedRole)) {
      throw new ForbiddenException(`Public registration is restricted to ${PUBLIC_REGISTERABLE_ROLES.join(', ')}.`);
    }
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = normalizeEthiopianPhone(body.phone);
    const password = String(body.password || '');
    const verificationToken = String(body.phoneVerificationToken || '').trim();

    if (fullName.length < 2) throw new BadRequestException('Full name is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Valid email is required.');
    if (!isValidEthiopianPhone(phone)) throw new BadRequestException('Valid Ethiopian phone (+2519/7XXXXXXXX) is required.');
    if (!verificationToken || verificationToken.length < 20) {
      throw new UnauthorizedException('Phone number must be verified via SMS OTP before creating an account.');
    }
    // SEC-12: Enforce uniform strong password policy on registration
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      throw new BadRequestException('Password must be at least 8 characters and include a number and special character.');
    }

    const expectedTokenHash = hmacSha256Hex(`reg:${phone}:${verificationToken}`);

    const txOut = await this.db.withTransaction(async (client) => {
      // Require an unexpired, single-use, verified REGISTER OTP challenge bound to this EXACT phone number.
      const chRes = await client.query(
        `SELECT id, verification_token_hash, verification_expires_at
         FROM otp_challenges
         WHERE phone = $1
           AND purpose = 'REGISTER'
           AND verified_at IS NOT NULL
           AND consumed_at IS NULL
           AND verification_token_hash = $2
         ORDER BY verified_at DESC
         LIMIT 1
         FOR UPDATE`,
        [phone, expectedTokenHash],
      );
      if (chRes.rowCount === 0) {
        await this.auth.logAudit(
          null,
          'FAILED_REGISTER_UNVERIFIED_PHONE',
          'otp_challenges',
          null,
          { phoneHash: sha256Hex(phone).slice(0, 16) },
          client,
        );
        return { ok: false as const, message: 'Phone verification is invalid, already used, or does not match this phone number.' };
      }
      const ch = chRes.rows[0];
      if (!timingSafeHexEqual(ch.verification_token_hash, expectedTokenHash)) {
        return { ok: false as const, message: 'Phone verification token mismatch.' };
      }
      if (!ch.verification_expires_at || new Date(ch.verification_expires_at).getTime() <= Date.now()) {
        await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);
        return { ok: false as const, message: 'Phone verification has expired. Please request a new OTP code.' };
      }

      const existing = await client.query('SELECT id FROM users WHERE email = $1 OR phone = $2 LIMIT 1', [email, phone]);
      if ((existing.rowCount ?? 0) > 0) {
        throw new ConflictException('An account with this email or phone already exists.');
      }

      // Consume the verification token atomically with user creation (single-use).
      await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);

      const userRes = await client.query(
        `INSERT INTO users (full_name, email, phone, password_hash, role, preferred_locale, preferred_calendar, is_active, phone_verified, phone_verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'ETHIOPIAN', TRUE, TRUE, NOW())
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        [fullName, email, phone, hashPassword(password), requestedRole, body.preferredLocale === 'en' ? 'en' : 'am'],
      );
      const user = sanitizeUserRow(userRes.rows[0]);
      await applySecurityContextTx(client, toDbSecurityContext(user));

      if (requestedRole === 'DONOR') {
        const donorCode = `BL-ET-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const qrPublicToken = `QR-${crypto.randomUUID().slice(0, 12)}`;
        const dob = body.dateOfBirth || '1998-01-01';
        const sex = body.sex === 'F' ? 'F' : 'M';
        const selfBt = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].includes(String(body.selfReportedBloodType || ''))
          ? String(body.selfReportedBloodType)
          : 'UNKNOWN';
        const area = body.homeAreaType === 'RURAL' ? 'RURAL' : 'URBAN';
        await client.query(
          `INSERT INTO donor_profiles (user_id, donor_code, full_name, date_of_birth, sex, weight_kg, self_reported_blood_type, verified_blood_type, blood_type_verified, deferral_status, home_area_type, qr_public_token)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'UNKNOWN', FALSE, 'UNKNOWN', $8, $9)`,
          [user.id, donorCode, fullName, dob, sex, body.weightKg ? Number(body.weightKg) : null, selfBt, area, qrPublicToken],
        );
      }

      const pair = await this.issuePersistedTokenPair(client, user, 'web');
      await this.auth.logAudit(user, 'USER_REGISTERED', 'users', user.id, { role: user.role, phoneVerified: true }, client);
      return { ok: true as const, data: { ...pair, user } };
    });
    if (!txOut.ok) {
      throw new UnauthorizedException(txOut.message);
    }
    setRefreshCookie(res, txOut.data.refreshToken);
    return txOut.data;
  }

  @Post('auth/register/otp/verify')
  @HttpCode(200)
  async verifyRegisterOtp(@Req() req: Request, @Body() body: VerifyRegisterOtpDto) {
    await this.enforceLimit('auth-register-otp-verify', req.ip || 'local', 20, 15 * 60_000);
    const phone = normalizeEthiopianPhone(body.phone);
    const otp = String(body.otp || '').trim();
    if (!isValidEthiopianPhone(phone) || !/^\d{6}$/.test(otp)) {
      throw new BadRequestException('Valid Ethiopian phone (+2519/7XXXXXXXX) and 6-digit OTP code are required.');
    }

    const txOut = await this.db.withTransaction(async (client) => {
      const chRes = await client.query(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM otp_challenges
         WHERE phone = $1
           AND purpose = 'REGISTER'
           AND verified_at IS NULL
           AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [phone],
      );
      if (chRes.rowCount === 0) {
        return { ok: false as const, message: 'No active registration OTP challenge. Please request a new code.' };
      }
      const ch = chRes.rows[0];
      if (new Date(ch.expires_at).getTime() <= Date.now()) {
        await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);
        return { ok: false as const, message: 'OTP code expired. Please request a new code.' };
      }
      if (ch.attempts >= ch.max_attempts) {
        await client.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = $1', [ch.id]);
        return { ok: false as const, message: 'Maximum verification attempts exceeded. Please request a new code.' };
      }

      const expectedHash = hmacSha256Hex(`${phone}:${otp}`);
      if (!timingSafeHexEqual(ch.otp_hash, expectedHash)) {
        const nextAttempts = Number(ch.attempts) + 1;
        await client.query(
          'UPDATE otp_challenges SET attempts = $1, consumed_at = CASE WHEN $1 >= max_attempts THEN NOW() ELSE NULL END WHERE id = $2',
          [nextAttempts, ch.id],
        );
        await this.auth.logAudit(
          null,
          'FAILED_REGISTER_OTP_VERIFY',
          'otp_challenges',
          ch.id,
          { phoneHash: sha256Hex(phone).slice(0, 16), attempts: nextAttempts },
          client,
        );
        return { ok: false as const, message: 'Invalid OTP code.' };
      }

      // Issue a single-use, phone-bound verification token stored ONLY as an HMAC-SHA256 hash.
      const verificationToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hmacSha256Hex(`reg:${phone}:${verificationToken}`);
      const tokenExpiresAt = new Date(Date.now() + REGISTER_TOKEN_TTL_SECONDS * 1000).toISOString();

      await client.query(
        `UPDATE otp_challenges
         SET attempts = attempts + 1,
             verified_at = NOW(),
             verification_token_hash = $1,
             verification_expires_at = $2
         WHERE id = $3`,
        [tokenHash, tokenExpiresAt, ch.id],
      );
      await this.auth.logAudit(
        null,
        'REGISTER_OTP_VERIFIED',
        'otp_challenges',
        ch.id,
        { phoneHash: sha256Hex(phone).slice(0, 16) },
        client,
      );

      // Do NOT create or activate any account until POST /auth/register completes!
      return {
        ok: true as const,
        data: {
          verified: true,
          phone,
          verificationToken,
          expiresInSeconds: REGISTER_TOKEN_TTL_SECONDS,
        },
      };
    });
    if (!txOut.ok) {
      throw new UnauthorizedException(txOut.message);
    }
    return txOut.data;
  }

  @Get('auth/google/config')
  googleConfig() {
    // Public config only — NEVER returns GOOGLE_CLIENT_SECRET.
    return this.googleAuth.getPublicConfig();
  }

  @Post('auth/google')
  @HttpCode(200)
  async googleSignIn(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: GoogleAuthDto,
  ) {
    await this.enforceLimit('auth-google', req.ip || 'local', 30, 15 * 60_000);

    // Strictly forbid self-assigning privileged roles via Google Sign-In.
    const requestedRole = String(body.role || 'DONOR').toUpperCase();
    if (!PUBLIC_REGISTERABLE_ROLES.includes(requestedRole)) {
      throw new ForbiddenException(`Google Sign-In registration is restricted to ${PUBLIC_REGISTERABLE_ROLES.join(', ')}.`);
    }

    // Verify signature, issuer, audience, expiration, sub, and email_verified=true via Google's official library.
    const verified = await this.googleAuth.verifyIdToken(body.idToken);

    const txOut = await this.db.withTransaction(async (client) => {
      // 1. Primary authoritative lookup by immutable Google subject (`sub`).
      let userRes = await client.query(
        `SELECT id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at,
                google_sub, mfa_enabled, mfa_secret_encrypted, mfa_recovery_hashes
         FROM users
         WHERE google_sub = $1
         FOR UPDATE`,
        [verified.sub],
      );

      let isNewUser = false;
      if (userRes.rowCount === 0) {
        // 2. Anti-account-takeover guard: NEVER auto-link to an existing account by email alone.
        const emailCheck = await client.query(
          'SELECT id, google_sub FROM users WHERE LOWER(email) = $1 LIMIT 1',
          [verified.email],
        );
        if ((emailCheck.rowCount ?? 0) > 0) {
          await this.auth.logAudit(
            null,
            'GOOGLE_SIGNIN_EMAIL_CONFLICT',
            'users',
            String(emailCheck.rows[0].id),
            { emailHash: sha256Hex(verified.email).slice(0, 16) },
            client,
          );
          return {
            ok: false as const,
            status: 'conflict' as const,
            message: 'An account with this email already exists. Sign in with your password or phone first to link Google securely.',
          };
        }

        // 3. Create new account strictly with a public non-privileged role.
        userRes = await client.query(
          `INSERT INTO users (
             full_name, email, phone, password_hash, role,
             preferred_locale, preferred_calendar, is_active,
             email_verified, email_verified_at, google_sub, google_linked_at, avatar_url
           )
           VALUES ($1, $2, NULL, NULL, $3, $4, 'ETHIOPIAN', TRUE, TRUE, NOW(), $5, NOW(), $6)
           RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                     preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at,
                     google_sub, mfa_enabled, mfa_secret_encrypted, mfa_recovery_hashes`,
          [
            verified.name,
            verified.email,
            requestedRole,
            body.preferredLocale === 'en' ? 'en' : 'am',
            verified.sub,
            verified.picture,
          ],
        );
        isNewUser = true;
      }

      const row = userRes.rows[0];
      const user = sanitizeUserRow(row);
      if (!user.isActive || user.deletedAt) {
        return { ok: false as const, status: 'forbidden' as const, message: 'Account is deactivated. Contact administrator.' };
      }

      // Preserve MFA enforcement for privileged accounts (e.g. bootstrapped SUPER_ADMIN with TOTP enabled).
      if (!isNewUser && row.mfa_enabled) {
        const candidate = String(body.mfaCode || '').trim();
        if (!candidate) {
          return { ok: false as const, status: 'unauthorized' as const, message: 'MFA code required.' };
        }
        const secret = decryptMfaSecret(String(row.mfa_secret_encrypted || ''));
        const totpOk = verifyTotpCode(secret, candidate, { window: 1 });
        if (!totpOk) {
          const recHash = hashRecoveryCode(candidate);
          const hashes: string[] = Array.isArray(row.mfa_recovery_hashes) ? row.mfa_recovery_hashes : [];
          if (hashes.includes(recHash)) {
            await client.query(
              'UPDATE users SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $1) WHERE id = $2',
              [recHash, user.id],
            );
            await this.auth.logAudit(user, 'MFA_RECOVERY_CODE_USED', 'users', user.id, { via: 'google' }, client);
          } else {
            await this.auth.logAudit(user, 'FAILED_MFA_LOGIN', 'users', user.id, { via: 'google' }, client);
            return { ok: false as const, status: 'unauthorized' as const, message: 'Invalid MFA code.' };
          }
        }
      }

      await applySecurityContextTx(client, toDbSecurityContext(user));

      if (isNewUser && requestedRole === 'DONOR') {
        const donorCode = `BL-ET-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const qrPublicToken = `QR-${crypto.randomUUID().slice(0, 12)}`;
        await client.query(
          `INSERT INTO donor_profiles (
             user_id, donor_code, full_name, date_of_birth, sex,
             self_reported_blood_type, verified_blood_type, blood_type_verified,
             deferral_status, home_area_type, qr_public_token
           )
           VALUES ($1, $2, $3, '1998-01-01', 'M', 'UNKNOWN', 'UNKNOWN', FALSE, 'UNKNOWN', 'URBAN', $4)`,
          [user.id, donorCode, user.fullName, qrPublicToken],
        );
      }

      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      const pair = await this.issuePersistedTokenPair(client, user, body.deviceId || 'web');
      await this.auth.logAudit(user, isNewUser ? 'GOOGLE_USER_REGISTERED' : 'GOOGLE_USER_LOGIN', 'users', user.id, { role: user.role }, client);
      return { ok: true as const, data: { ...pair, user, isNewUser } };
    });

    if (!txOut.ok) {
      if (txOut.status === 'conflict') throw new ConflictException(txOut.message);
      if (txOut.status === 'forbidden') throw new ForbiddenException(txOut.message);
      throw new UnauthorizedException(txOut.message);
    }

    setRefreshCookie(res, txOut.data.refreshToken);
    return txOut.data;
  }

  @Post('auth/google/link')
  @HttpCode(200)
  async linkGoogleAccount(@Req() req: Request, @Body() body: LinkGoogleDto) {
    const actor = await this.auth.authenticateRequest(req);
    const verified = await this.googleAuth.verifyIdToken(body.idToken);

    const txOut = await this.db.withTransaction(async (client) => {
      const subTaken = await client.query(
        'SELECT id FROM users WHERE google_sub = $1 AND id <> $2 LIMIT 1',
        [verified.sub, actor.id],
      );
      if ((subTaken.rowCount ?? 0) > 0) {
        return { ok: false as const, message: 'This Google account is already linked to another user.' };
      }

      const uRes = await client.query('SELECT id, email, google_sub FROM users WHERE id = $1 FOR UPDATE', [actor.id]);
      if (uRes.rowCount === 0) return { ok: false as const, message: 'User not found.' };
      const cur = uRes.rows[0];
      if (cur.google_sub && cur.google_sub !== verified.sub) {
        return { ok: false as const, message: 'Your account is already linked to a different Google identity.' };
      }
      if (cur.email && String(cur.email).toLowerCase() !== verified.email) {
        return { ok: false as const, message: 'Verified Google email must match your account email to link safely.' };
      }

      const emailTaken = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
        [verified.email, actor.id],
      );
      if ((emailTaken.rowCount ?? 0) > 0) {
        return { ok: false as const, message: 'This email is already registered to another account.' };
      }

      await client.query(
        `UPDATE users
         SET google_sub = $1,
             google_linked_at = COALESCE(google_linked_at, NOW()),
             email = COALESCE(email, $2),
             email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW())
         WHERE id = $3`,
        [verified.sub, verified.email, actor.id],
      );
      await this.auth.logAudit(actor, 'GOOGLE_ACCOUNT_LINKED', 'users', actor.id, { emailHash: sha256Hex(verified.email).slice(0, 16) }, client);
      return { ok: true as const };
    });

    if (!txOut.ok) {
      throw new ConflictException(txOut.message);
    }
    return { linked: true, email: verified.email };
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: LoginDto,
  ) {
    await this.enforceLimit('auth-login', req.ip || 'local');
    const identifier = String(body.identifier || body.email || body.phone || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!identifier || !password) throw new BadRequestException('Email/phone and password are required.');

    // SEC-13: Per-account temporary lockout check (5 failed attempts / 15 min)
    const lockoutMax = Number(process.env.LOGIN_LOCKOUT_MAX || 5);
    const idHash = sha256Hex(identifier).slice(0, 24);
    await this.enforceLimit('auth-login-account', idHash, Math.max(lockoutMax + 5, 10), 15 * 60_000);

    const result = await this.db.withTransaction(async (client) => {
      const resDb = await client.query(
        `SELECT id, full_name, email, phone, password_hash, role, facility_id, assigned_facility_ids,
                preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at,
                mfa_enabled, mfa_secret_encrypted, mfa_recovery_hashes
         FROM users
         WHERE LOWER(email) = $1 OR phone = $2
         LIMIT 1`,
        [identifier, identifier],
      );
      if (resDb.rowCount === 0 || !resDb.rows[0].password_hash || !verifyPassword(password, resDb.rows[0].password_hash)) {
        // SEC-13 + SEC-23: Track failed attempt and record non-sensitive audit entry
        await this.redis.checkRateLimit('auth-login-fail', idHash, lockoutMax, 15 * 60_000);
        await this.auth.logAudit(
          resDb.rowCount ? { id: String(resDb.rows[0].id), role: String(resDb.rows[0].role) } : null,
          'FAILED_LOGIN',
          'users',
          resDb.rowCount ? String(resDb.rows[0].id) : null,
          { identifierHash: idHash },
          client,
        );
        throw new UnauthorizedException('Invalid credentials.');
      }
      const row = resDb.rows[0];
      const user = sanitizeUserRow(row);
      if (!user.isActive || user.deletedAt) {
        throw new ForbiddenException('Account is deactivated. Contact administrator.');
      }

      // SEC-18: Enforce TOTP MFA / single-use recovery code when enabled on the account
      if (row.mfa_enabled) {
        const candidate = String(body.mfaCode || '').trim();
        if (!candidate) {
          throw new UnauthorizedException('MFA code required.');
        }
        const secret = decryptMfaSecret(String(row.mfa_secret_encrypted || ''));
        const totpOk = verifyTotpCode(secret, candidate, { window: 1 });
        let recoveryUsed = false;
        if (!totpOk) {
          const recHash = hashRecoveryCode(candidate);
          const hashes: string[] = Array.isArray(row.mfa_recovery_hashes) ? row.mfa_recovery_hashes : [];
          if (hashes.includes(recHash)) {
            recoveryUsed = true;
            await client.query(
              'UPDATE users SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $1) WHERE id = $2',
              [recHash, user.id],
            );
          } else {
            await this.auth.logAudit(user, 'FAILED_MFA_LOGIN', 'users', user.id, {}, client);
            throw new UnauthorizedException('Invalid MFA code.');
          }
        }
        if (recoveryUsed) {
          await this.auth.logAudit(user, 'MFA_RECOVERY_CODE_USED', 'users', user.id, {}, client);
        }
      } else if (
        String(process.env.MFA_ENFORCE_ADMINS || '').toLowerCase() === 'true' &&
        ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user.role)
      ) {
        throw new ForbiddenException('MFA enrollment is required for administrator accounts.');
      }
      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      const pair = await this.issuePersistedTokenPair(client, user, body.deviceId || 'web');
      await this.auth.logAudit(user, 'USER_LOGIN', 'users', user.id, {}, client);
      return { ...pair, user };
    });
    setRefreshCookie(res, result.refreshToken);
    return result;
  }

  @Post('auth/logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: LogoutDto) {
    // SEC-13: Rate limit logout endpoint
    await this.enforceLimit('auth-logout', req.ip || 'local');
    const cookieToken = parseCookieHeader(req.headers.cookie as string | undefined, REFRESH_COOKIE_NAME);
    const tokenToRevoke = body?.refreshToken || cookieToken;
    if (tokenToRevoke) {
      await this.db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL',
        [sha256Hex(tokenToRevoke)],
      );
    }
    clearRefreshCookie(res);
    return { loggedOut: true };
  }

  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: RefreshDto) {
    // SEC-13: Rate limit refresh token rotation
    await this.enforceLimit('auth-refresh', req.ip || 'local');
    const cookieToken = parseCookieHeader(req.headers.cookie as string | undefined, REFRESH_COOKIE_NAME);
    const rawRefresh = body?.refreshToken || cookieToken || '';
    if (!rawRefresh) throw new UnauthorizedException('Missing refresh token');
    let claims: Record<string, any>;
    try {
      claims = this.tokens.verifyJwt(rawRefresh);
    } catch (err) {
      clearRefreshCookie(res);
      throw new UnauthorizedException(err instanceof Error ? err.message : 'Invalid refresh token');
    }
    if (claims.type !== 'refresh') throw new UnauthorizedException('Not a refresh token');

    const pair = await this.db.withTransaction(async (client) => {
      const oldHash = sha256Hex(rawRefresh);
      const tokRes = await client.query(
        `SELECT id, user_id, device_id, expires_at, revoked_at
         FROM refresh_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [oldHash],
      );
      if (tokRes.rowCount === 0 || tokRes.rows[0].revoked_at || new Date(tokRes.rows[0].expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedException('Refresh token revoked or unknown');
      }
      const userRes = await client.query(
        `SELECT id, phone, role, is_active, deleted_at FROM users WHERE id = $1`,
        [tokRes.rows[0].user_id],
      );
      if (userRes.rowCount === 0 || !userRes.rows[0].is_active || userRes.rows[0].deleted_at) {
        throw new UnauthorizedException('Account inactive');
      }
      const user = userRes.rows[0];
      const nextPair = this.tokens.issueTokenPair({ id: user.id, role: user.role, phone: user.phone }, tokRes.rows[0].device_id || 'api');
      const expiresAt = new Date(Date.now() + nextPair.refreshExpiresInSeconds * 1000).toISOString();
      const ins = await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, device_id, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [user.id, sha256Hex(nextPair.refreshToken), tokRes.rows[0].device_id || 'api', expiresAt],
      );
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2',
        [ins.rows[0].id, tokRes.rows[0].id],
      );
      return nextPair;
    });
    setRefreshCookie(res, pair.refreshToken);
    return pair;
  }

  @Post('auth/change-password')
  @HttpCode(200)
  async changePassword(@Req() req: Request, @Body() body: ChangePasswordDto) {
    const actor = await this.auth.authenticateRequest(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');

    return this.db.withTransaction(async (client) => {
      const res = await client.query('SELECT password_hash FROM users WHERE id = $1 FOR UPDATE', [actor.id]);
      if (res.rowCount === 0) throw new NotFoundException('User not found.');
      if (!res.rows[0].password_hash || !verifyPassword(currentPassword, res.rows[0].password_hash)) {
        throw new UnauthorizedException('Current password is incorrect.');
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        throw new BadRequestException('New password must be at least 8 characters and include a number and special character.');
      }
      if (currentPassword === newPassword) {
        throw new BadRequestException('New password must differ from current password.');
      }
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), actor.id]);
      const rev = await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [actor.id],
      );
      await this.auth.logAudit(actor, 'PASSWORD_CHANGED', 'users', actor.id, { revokedTokens: rev.rowCount ?? 0 }, client);
      return { changed: true, revokedTokens: rev.rowCount ?? 0 };
    });
  }

  @Post('auth/forgot-password')
  @HttpCode(200)
  async forgotPassword(@Req() req: Request, @Body() body: ForgotPasswordDto) {
    await this.enforceLimit('auth-forgot', req.ip || 'local');
    const email = String(body.email || '').trim().toLowerCase();
    const res = await this.db.query('SELECT id FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1', [email]);
    let devResetToken: string | undefined;
    if ((res.rowCount ?? 0) > 0) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      // SEC-19: Keyed HMAC-SHA256 for password reset tokens
      await this.db.query(
        'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [res.rows[0].id, hmacSha256Hex(rawToken), expiresAt],
      );
      devResetToken = rawToken;
    }
    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
    return {
      message: 'If an account matches that email, a password reset instruction has been issued.',
      ...(!isProd && devResetToken ? { devResetToken } : {}),
    };
  }

  @Post('auth/reset-password')
  @HttpCode(200)
  async resetPassword(@Req() req: Request, @Body() body: ResetPasswordDto) {
    // SEC-13: Rate limit reset-password attempts
    await this.enforceLimit('auth-reset', req.ip || 'local');
    const newPassword = String(body.newPassword || '');
    // SEC-12: Enforce uniform strong password policy
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      throw new BadRequestException('New password must be at least 8 characters and include a number and special character.');
    }

    return this.db.withTransaction(async (client) => {
      const tokHash = hmacSha256Hex(String(body.token || ''));
      const res = await client.query(
        `SELECT id, user_id, expires_at, consumed_at
         FROM password_reset_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokHash],
      );
      if (res.rowCount === 0 || res.rows[0].consumed_at || new Date(res.rows[0].expires_at).getTime() <= Date.now()) {
        await this.auth.logAudit(null, 'FAILED_PASSWORD_RESET', 'password_reset_tokens', null, { tokenHashPrefix: tokHash.slice(0, 12) }, client);
        throw new BadRequestException('Invalid or expired reset token.');
      }
      const userId = String(res.rows[0].user_id);
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), userId]);
      await client.query('UPDATE password_reset_tokens SET consumed_at = NOW() WHERE id = $1', [res.rows[0].id]);
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      await this.auth.logAudit({ id: userId, role: 'DONOR' }, 'PASSWORD_RESET', 'users', userId, {}, client);
      return { reset: true };
    });
  }

  @Post('auth/mfa/enroll')
  @HttpCode(200)
  async enrollMfa(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
    const secret = generateTotpSecret();
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = recoveryCodes.map(hashRecoveryCode);
    await this.db.query(
      `UPDATE users
       SET mfa_secret_encrypted = $1, mfa_recovery_hashes = $2, mfa_enabled = FALSE
       WHERE id = $3`,
      [encryptMfaSecret(secret), recoveryHashes, actor.id],
    );
    await this.auth.logAudit(actor, 'MFA_ENROLLMENT_STARTED', 'users', actor.id);
    return {
      secret,
      otpauthUri: buildOtpAuthUri({ account: actor.email || actor.phone, secret }),
      recoveryCodes,
      message: 'Confirm enrollment by submitting a 6-digit TOTP code to POST /api/v1/auth/mfa/verify-enroll.',
    };
  }

  @Post('auth/mfa/verify-enroll')
  @HttpCode(200)
  async verifyEnrollMfa(@Req() req: Request, @Body() body: VerifyMfaDto) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']);
    const res = await this.db.query('SELECT mfa_secret_encrypted FROM users WHERE id = $1', [actor.id]);
    if (res.rowCount === 0 || !res.rows[0].mfa_secret_encrypted) {
      throw new BadRequestException('No pending MFA enrollment found.');
    }
    const secret = decryptMfaSecret(String(res.rows[0].mfa_secret_encrypted));
    if (!verifyTotpCode(secret, body.code, { window: 1 })) {
      throw new UnauthorizedException('Invalid TOTP code.');
    }
    await this.db.query('UPDATE users SET mfa_enabled = TRUE, mfa_enrolled_at = NOW() WHERE id = $1', [actor.id]);
    await this.auth.logAudit(actor, 'MFA_ENABLED', 'users', actor.id);
    return { mfaEnabled: true };
  }

  @Post('auth/mfa/disable')
  @HttpCode(200)
  async disableMfa(@Req() req: Request, @Body() body: DisableMfaDto) {
    const actor = await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      'SELECT password_hash, mfa_enabled, mfa_secret_encrypted, mfa_recovery_hashes FROM users WHERE id = $1',
      [actor.id],
    );
    if (res.rowCount === 0) throw new NotFoundException('User not found.');
    const row = res.rows[0];
    if (!row.password_hash || !verifyPassword(body.password, row.password_hash)) {
      throw new UnauthorizedException('Password is incorrect.');
    }
    if (!row.mfa_enabled) return { mfaEnabled: false };
    const secret = decryptMfaSecret(String(row.mfa_secret_encrypted || ''));
    const recHash = hashRecoveryCode(body.code);
    const hashes: string[] = Array.isArray(row.mfa_recovery_hashes) ? row.mfa_recovery_hashes : [];
    if (!verifyTotpCode(secret, body.code, { window: 1 }) && !hashes.includes(recHash)) {
      throw new UnauthorizedException('Invalid MFA code.');
    }
    await this.db.query(
      `UPDATE users SET mfa_enabled = FALSE, mfa_secret_encrypted = NULL, mfa_recovery_hashes = ARRAY[]::TEXT[], mfa_enrolled_at = NULL
       WHERE id = $1`,
      [actor.id],
    );
    await this.auth.logAudit(actor, 'MFA_DISABLED', 'users', actor.id);
    return { mfaEnabled: false };
  }

  @Post('auth/fayda/verify')
  @HttpCode(200)
  async verifyFayda(@Req() req: Request, @Body() body: { fan: string }) {
    const actor = await this.auth.authenticateRequest(req);
    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
    const mode = String(process.env.FAYDA_MODE || 'sandbox').toLowerCase();
    // SEC-01: Never use the sandbox mock to mark accounts verified in production.
    if (isProd || mode !== 'sandbox') {
      throw new ServiceUnavailableException('Fayda identity verification service is not enabled for this environment.');
    }
    const result = this.fayda.verifySandboxFan(body.fan);
    if (!result.verified || !result.faydaRefHash) {
      throw new BadRequestException(result.reason || 'Fayda verification failed.');
    }
    await this.db.query('UPDATE users SET fayda_verified = TRUE, fayda_ref_hash = $1 WHERE id = $2', [result.faydaRefHash, actor.id]);
    await this.auth.logAudit(actor, 'FAYDA_SANDBOX_VERIFIED', 'users', actor.id, { provider: result.provider });
    return result;
  }

  @Get('auth/me')
  async me(@Req() req: Request) {
    const user = await this.auth.authenticateRequest(req);
    const donorRes = await this.db.queryWithContext(
      toDbSecurityContext(user),
      `SELECT user_id, donor_code, full_name, date_of_birth, sex, weight_kg, last_hemoglobin_gdl,
              self_reported_blood_type, verified_blood_type, blood_type_verified, deferral_status,
              deferral_reason_codes, deferred_until, last_donation_at, total_verified_donations,
              home_area_type, qr_public_token, anonymised_at
       FROM donor_profiles WHERE user_id = $1`,
      [user.id],
    );
    const facRes = user.facilityId
      ? await this.db.query(
          `SELECT id, code, name, name_am, facility_type, area_type, region, city, address, contact_phone
           FROM facilities WHERE id = $1`,
          [user.facilityId],
        )
      : { rows: [] };
    return { user, donor: donorRes.rows[0] || null, facility: facRes.rows[0] || null };
  }

  @Patch('profile')
  async updateProfile(
    @Req() req: Request,
    @Body() body: { fullName?: string; preferredLocale?: string; preferredCalendar?: string },
  ) {
    const actor = await this.auth.authenticateRequest(req);
    const sets: string[] = [];
    const params: unknown[] = [];
    if (body.fullName && String(body.fullName).trim().length >= 2) {
      params.push(String(body.fullName).trim());
      sets.push(`full_name = $${params.length}`);
    }
    if (body.preferredLocale && ['am', 'en', 'om', 'ti'].includes(body.preferredLocale)) {
      params.push(body.preferredLocale);
      sets.push(`preferred_locale = $${params.length}`);
    }
    if (body.preferredCalendar && ['GREGORIAN', 'ETHIOPIAN'].includes(body.preferredCalendar)) {
      params.push(body.preferredCalendar);
      sets.push(`preferred_calendar = $${params.length}`);
    }
    if (sets.length > 0) {
      params.push(actor.id);
      const res = await this.db.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        params,
      );
      await this.auth.logAudit(actor, 'PROFILE_UPDATED', 'users', actor.id);
      return { user: sanitizeUserRow(res.rows[0]) };
    }
    return { user: actor };
  }

  @Patch('profile/avatar')
  async uploadAvatar(@Req() req: Request, @Body() body: { avatarDataUrl: string }) {
    const actor = await this.auth.authenticateRequest(req);
    const dataUrl = String(body.avatarDataUrl || '');
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      throw new BadRequestException('Avatar must be a valid PNG, JPG, or WEBP base64 image.');
    }
    const rawBytes = Buffer.from(match[2], 'base64').length;
    if (rawBytes === 0 || rawBytes > MAX_AVATAR_BYTES) {
      throw new BadRequestException('Avatar file size must be 2 MB or less.');
    }
    const res = await this.db.query(
      `UPDATE users SET avatar_url = $1 WHERE id = $2
       RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                 preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
      [dataUrl, actor.id],
    );
    await this.auth.logAudit(actor, 'PROFILE_AVATAR_UPDATED', 'users', actor.id, { mime: `image/${match[1]}`, bytes: rawBytes });
    return { user: sanitizeUserRow(res.rows[0]), bytes: rawBytes };
  }

  @Delete('profile/avatar')
  async removeAvatar(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      `UPDATE users SET avatar_url = NULL WHERE id = $1
       RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                 preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
      [actor.id],
    );
    await this.auth.logAudit(actor, 'PROFILE_AVATAR_REMOVED', 'users', actor.id);
    return { user: sanitizeUserRow(res.rows[0]) };
  }
}
