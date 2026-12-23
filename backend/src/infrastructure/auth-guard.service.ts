import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type pg from 'pg';
import { AuthTokenService, RBAC_PERMISSIONS, hasPermission, isSuperAdminRole } from '../core/auth-and-security.mjs';
import { DatabaseService } from './database.service.js';
import { redactSensitive } from './logger.mjs';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string;
  role: string;
  facilityId: string | null;
  assignedFacilityIds: string[];
  preferredLocale: string;
  preferredCalendar: string;
  isActive: boolean;
  faydaVerified: boolean;
  avatarUrl: string | null;
  deletedAt: string | null;
  permissions: string[];
}

export const NOTIF_FORBIDDEN_RE = /\b(hiv|hbv|hcv|syphilis|reactive|positive for|patient name|aids)\b/i;

export function sanitizeUserRow(u: Record<string, any>): AuthUser {
  const role = String(u.role || 'DONOR');
  return {
    id: String(u.id),
    fullName: String(u.full_name || u.phone),
    email: u.email ? String(u.email) : null,
    phone: String(u.phone),
    role,
    facilityId: u.facility_id ? String(u.facility_id) : null,
    assignedFacilityIds: Array.isArray(u.assigned_facility_ids) ? u.assigned_facility_ids.map(String) : [],
    preferredLocale: String(u.preferred_locale || 'am'),
    preferredCalendar: String(u.preferred_calendar || 'ETHIOPIAN'),
    isActive: Boolean(u.is_active),
    faydaVerified: Boolean(u.fayda_verified),
    avatarUrl: u.avatar_url ? String(u.avatar_url) : null,
    deletedAt: u.deleted_at ? new Date(u.deleted_at).toISOString() : null,
    permissions: (RBAC_PERMISSIONS as Record<string, string[]>)[role] || [],
  };
}

export function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Resolves JWT signature + live PostgreSQL user record.
 * Never trusts role/facility/privilege claims from request bodies or stale tokens.
 */
@Injectable()
export class AuthGuardService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthTokenService) private readonly tokens: AuthTokenService,
  ) {}

  async authenticateToken(rawToken: string | undefined | null): Promise<AuthUser> {
    if (!rawToken) throw new UnauthorizedException('Unauthorized');
    let claims: Record<string, any>;
    try {
      claims = this.tokens.verifyJwt(rawToken);
    } catch (err) {
      throw new UnauthorizedException(err instanceof Error ? err.message : 'Invalid token');
    }
    if (claims.type !== 'access' || !claims.sub) {
      throw new UnauthorizedException('Invalid access token');
    }
    const res = await this.db.query(
      `SELECT id, full_name, email, phone, role, facility_id, assigned_facility_ids,
              preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at
       FROM users
       WHERE id = $1`,
      [claims.sub],
    );
    if (res.rowCount === 0) {
      throw new UnauthorizedException('Account not found');
    }
    const user = sanitizeUserRow(res.rows[0]);
    if (!user.isActive || user.deletedAt) {
      throw new ForbiddenException('Account is deactivated or archived.');
    }
    return user;
  }

  async authenticateRequest(req: Request): Promise<AuthUser> {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.authenticateToken(authHeader.slice(7));
  }

  requirePerm(user: AuthUser, perm: string): void {
    if (!hasPermission(user.role, perm)) {
      throw new ForbiddenException(`Forbidden: missing permission ${perm}`);
    }
  }

  requireAnyRole(user: AuthUser, allowedRoles: string[]): void {
    if (isSuperAdminRole(user.role)) return;
    if (!allowedRoles.includes(user.role)) {
      throw new ForbiddenException('Forbidden: insufficient role');
    }
  }

  /**
   * SEC-02: Explicit allow-list for accessing/mutating a specific donor's private records.
   * Prevents self-registered REQUESTER/VOLUNTEER accounts from bypassing a `role === 'DONOR'` check.
   */
  canAccessDonorRecord(user: AuthUser, targetDonorId: string): boolean {
    if (user.id === targetDonorId) return true;
    return [
      'SUPER_ADMIN',
      'SYSTEM_ADMIN',
      'ADMIN',
      'BLOOD_BANK_ADMIN',
      'BLOOD_BANK_STAFF',
      'MEDICAL_STAFF',
      'LAB_TECH',
    ].includes(user.role);
  }

  requireDonorAccess(user: AuthUser, targetDonorId: string): void {
    if (!this.canAccessDonorRecord(user, targetDonorId)) {
      throw new ForbiddenException('Forbidden: cannot access another donor record');
    }
  }

  /**
   * SEC-04: Facility-level isolation helper.
   * National roles (SUPER_ADMIN/SYSTEM_ADMIN/ADMIN) may scope across facilities;
   * facility-bound roles are restricted strictly to their assigned facilityId(s).
   */
  isNationalScopeRole(role: string): boolean {
    return isSuperAdminRole(role) || role === 'ADMIN';
  }

  getAllowedFacilityIds(user: AuthUser): string[] | null {
    if (this.isNationalScopeRole(user.role)) return null;
    const ids = new Set<string>();
    if (user.facilityId) ids.add(user.facilityId);
    for (const id of user.assignedFacilityIds || []) {
      if (id) ids.add(id);
    }
    return [...ids];
  }

  assertFacilityAccess(user: AuthUser, targetFacilityId: string | null | undefined): void {
    const allowed = this.getAllowedFacilityIds(user);
    if (allowed === null) return;
    if (!targetFacilityId || !allowed.includes(String(targetFacilityId))) {
      throw new ForbiddenException('Forbidden: record belongs to another facility');
    }
  }

  resolveScopedFacilityParam(user: AuthUser, requestedFacilityId?: string | null): string | null {
    const allowed = this.getAllowedFacilityIds(user);
    if (allowed === null) return requestedFacilityId || null;
    if (requestedFacilityId) {
      if (!allowed.includes(requestedFacilityId)) {
        throw new ForbiddenException('Forbidden: requested facility is outside your assigned scope');
      }
      return requestedFacilityId;
    }
    if (allowed.length === 0) {
      throw new ForbiddenException('Forbidden: no facility assigned to this account');
    }
    return allowed[0];
  }

  async logAudit(
    actor: Pick<AuthUser, 'id' | 'role'> | null,
    action: string,
    resourceType: string,
    resourceId: string | null,
    metadata: Record<string, unknown> = {},
    client?: pg.PoolClient,
  ): Promise<void> {
    const safeMeta = redactSensitive(metadata);
    const sql = `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, metadata)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb)`;
    const params = [actor?.id || null, actor?.role || null, action, resourceType, resourceId || null, JSON.stringify(safeMeta)];
    if (client) {
      await client.query(sql, params);
    } else {
      await this.db.query(sql, params);
    }
  }

  async emitNotification(
    params: {
      recipientUserId?: string | null;
      recipientRole?: string | null;
      kind?: string;
      title: string;
      titleAm?: string;
      body: string;
      bodyAm?: string;
    },
    client?: pg.PoolClient,
  ): Promise<Record<string, any>> {
    const combined = `${params.title || ''} ${params.body || ''}`;
    if (NOTIF_FORBIDDEN_RE.test(combined)) {
      throw new Error('PDPP Privacy Guard blocked sensitive medical term in notification');
    }
    const sql = `INSERT INTO app_notifications (recipient_user_id, recipient_role, kind, title, title_am, body, body_am, privacy_verified)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
                 RETURNING id, recipient_user_id, recipient_role, kind, title, title_am, body, body_am, read_by_user_ids, privacy_verified, created_at`;
    const vals = [
      params.recipientUserId || null,
      params.recipientRole || null,
      params.kind || 'INFO',
      params.title,
      params.titleAm || params.title,
      params.body,
      params.bodyAm || params.body,
    ];
    const res = client ? await client.query(sql, vals) : await this.db.query(sql, vals);
    return res.rows[0];
  }
}
