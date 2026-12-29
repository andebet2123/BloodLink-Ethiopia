import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { createStructuredLogger } from './logger.mjs';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: true;
  name: string;
  picture: string | null;
}

const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

/**
 * Verifies Google OAuth 2.0 / OpenID Connect ID tokens on the backend using
 * Google's official `google-auth-library`.
 * Validates cryptographic signature (JWKS), issuer, audience, expiration, and email_verified=true.
 * Never exposes GOOGLE_CLIENT_SECRET to frontend code.
 */
@Injectable()
export class GoogleAuthService {
  private readonly logger = createStructuredLogger('bloodlink-google-auth');
  private readonly oauthClient: OAuth2Client;

  constructor(oauthClient?: OAuth2Client) {
    this.oauthClient = oauthClient || new OAuth2Client();
  }

  getAllowedAudiences(env: NodeJS.ProcessEnv = process.env): string[] {
    const raw = [env.GOOGLE_CLIENT_ID || '', env.GOOGLE_ALLOWED_CLIENT_IDS || '']
      .join(',')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(raw));
  }

  getPublicConfig(env: NodeJS.ProcessEnv = process.env): { enabled: boolean; clientId: string | null } {
    const audiences = this.getAllowedAudiences(env);
    const primary = String(env.GOOGLE_CLIENT_ID || '').trim() || audiences[0] || null;
    return { enabled: Boolean(primary), clientId: primary };
  }

  async verifyIdToken(idToken: string, env: NodeJS.ProcessEnv = process.env): Promise<VerifiedGoogleIdentity> {
    const audiences = this.getAllowedAudiences(env);
    if (audiences.length === 0) {
      throw new ServiceUnavailableException('Google Sign-In is not configured on this server.');
    }
    const token = String(idToken || '').trim();
    if (!token || token.split('.').length !== 3) {
      throw new UnauthorizedException('Invalid Google ID token format.');
    }

    let payload: Record<string, any> | undefined;
    try {
      const ticket = await this.oauthClient.verifyIdToken({
        idToken: token,
        audience: audiences,
      });
      payload = ticket.getPayload() as Record<string, any> | undefined;
    } catch (err) {
      this.logger.warn('Google ID token verification rejected', {
        reason: err instanceof Error ? err.message : 'verification failed',
      });
      throw new UnauthorizedException('Invalid or expired Google ID token.');
    }

    if (!payload) {
      throw new UnauthorizedException('Google ID token payload is empty.');
    }
    const iss = String(payload.iss || '');
    if (!VALID_GOOGLE_ISSUERS.has(iss)) {
      throw new UnauthorizedException('Invalid Google token issuer.');
    }
    const exp = Number(payload.exp || 0);
    if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) {
      throw new UnauthorizedException('Google ID token has expired.');
    }
    const aud = String(payload.aud || '');
    if (!audiences.includes(aud)) {
      throw new UnauthorizedException('Google ID token audience mismatch.');
    }
    const sub = String(payload.sub || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    if (!sub) {
      throw new UnauthorizedException('Google ID token is missing subject identifier.');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new UnauthorizedException('Google ID token is missing a valid email.');
    }
    if (payload.email_verified !== true) {
      throw new UnauthorizedException('Google email address must be verified.');
    }

    return {
      sub,
      email,
      emailVerified: true,
      name: String(payload.name || email.split('@')[0] || 'BloodLink User').trim().slice(0, 160),
      picture: typeof payload.picture === 'string' && payload.picture.startsWith('https://')
        ? payload.picture
        : null,
    };
  }
}
