import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ROLES,
  canManageTargetRole,
  hashPassword,
  isSuperAdminRole,
  isValidEthiopianPhone,
} from '../core/auth-and-security.mjs';
import { DatabaseService } from '../infrastructure/database.service.js';
import { AuthGuardService, sanitizeUserRow } from '../infrastructure/auth-guard.service.js';
import { UpdateUserRoleDto, UpdateUserStatusDto } from '../dto/security.dto.js';

@Controller('admin')
export class AdminController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
  ) {}

  @Get('users')
  async listUsers(@Req() req: Request, @Query('includeDeleted') includeDeleted?: string) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    const showDeleted = includeDeleted === 'true' && isSuperAdminRole(actor.role);
    const res = await this.db.query(
      `SELECT id, full_name, email, phone, role, facility_id, assigned_facility_ids,
              preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at
       FROM users
       ${showDeleted ? '' : 'WHERE deleted_at IS NULL'}
       ORDER BY created_at DESC
       LIMIT 300`,
    );
    return { users: res.rows.map(sanitizeUserRow) };
  }

  @Post('users')
  async createUser(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    const targetRole = String(body.role || 'DONOR').toUpperCase();
    if (!(Object.values(ROLES) as string[]).includes(targetRole)) {
      throw new BadRequestException('Invalid role.');
    }
    if (!canManageTargetRole(actor.role, targetRole)) {
      throw new ForbiddenException(`Forbidden: ${actor.role} cannot create role ${targetRole}.`);
    }
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const password = String(body.password || '');
    if (fullName.length < 2) throw new BadRequestException('Full name is required.');
    if (!isValidEthiopianPhone(phone)) throw new BadRequestException('Valid Ethiopian phone is required.');
    if (password.length < 8) throw new BadRequestException('Password must be at least 8 characters.');

    return this.db.withTransaction(async (client) => {
      const dup = await client.query(
        'SELECT id FROM users WHERE phone = $1 OR ($2::text IS NOT NULL AND LOWER(email) = $2)',
        [phone, email],
      );
      if ((dup.rowCount ?? 0) > 0) throw new ConflictException('Account with this phone or email already exists.');
      const ins = await client.query(
        `INSERT INTO users (full_name, email, phone, password_hash, role, facility_id, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        [fullName, email, phone, hashPassword(password), targetRole, body.facilityId || null],
      );
      const user = sanitizeUserRow(ins.rows[0]);
      await this.auth.logAudit(actor, 'ADMIN_USER_CREATED', 'users', user.id, { role: targetRole }, client);
      return { user };
    });
  }

  @Patch('users/:id')
  async updateUser(@Req() req: Request, @Param('id') id: string, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);

    return this.db.withTransaction(async (client) => {
      const targetRes = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id]);
      if (targetRes.rowCount === 0) throw new NotFoundException('User not found');
      const target = targetRes.rows[0];
      if (!canManageTargetRole(actor.role, target.role)) {
        throw new ForbiddenException(`Forbidden: cannot modify ${target.role}.`);
      }
      if (body.role && !canManageTargetRole(actor.role, String(body.role).toUpperCase())) {
        throw new ForbiddenException(`Forbidden: cannot assign role ${body.role}.`);
      }
      const nextRole = body.role ? String(body.role).toUpperCase() : target.role;
      const upd = await client.query(
        `UPDATE users
         SET full_name = COALESCE($1, full_name),
             role = $2,
             facility_id = COALESCE($3, facility_id),
             is_active = COALESCE($4, is_active)
         WHERE id = $5
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        [
          body.fullName ? String(body.fullName).trim() : null,
          nextRole,
          body.facilityId !== undefined ? body.facilityId : null,
          typeof body.isActive === 'boolean' ? body.isActive : null,
          id,
        ],
      );
      await this.auth.logAudit(actor, 'ADMIN_USER_UPDATED', 'users', id, { role: nextRole }, client);
      return { user: sanitizeUserRow(upd.rows[0]) };
    });
  }

  @Delete('users/:id')
  async softDeleteUser(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    if (actor.id === id) throw new BadRequestException('Cannot delete your own active account.');

    return this.db.withTransaction(async (client) => {
      const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1 FOR UPDATE', [id]);
      if (targetRes.rowCount === 0) throw new NotFoundException('User not found');
      if (!canManageTargetRole(actor.role, targetRes.rows[0].role)) {
        throw new ForbiddenException(`Forbidden: cannot archive ${targetRes.rows[0].role}.`);
      }
      // DB trigger `trg_prevent_last_super_admin` also protects last active Super Admin at database layer!
      const upd = await client.query(
        `UPDATE users SET deleted_at = NOW(), deleted_by = $1, is_active = FALSE WHERE id = $2
         RETURNING id, deleted_at AS "deletedAt", is_active AS "isActive"`,
        [actor.id, id],
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await this.auth.logAudit(actor, 'USER_SOFT_DELETED', 'users', id, {}, client);
      return { archived: true, user: upd.rows[0] };
    });
  }

  @Patch('users/:id/restore')
  async restoreUser(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.auth.authenticateRequest(req);
    if (!isSuperAdminRole(actor.role)) throw new ForbiddenException('Only Super Admin can restore archived accounts.');
    const upd = await this.db.query(
      `UPDATE users SET deleted_at = NULL, deleted_by = NULL, is_active = TRUE WHERE id = $1
       RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                 preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
      [id],
    );
    if (upd.rowCount === 0) throw new NotFoundException('User not found');
    await this.auth.logAudit(actor, 'USER_RESTORED', 'users', id);
    return { user: sanitizeUserRow(upd.rows[0]) };
  }

  @Patch('users/:id/role')
  async updateUserRole(@Req() req: Request, @Param('id') id: string, @Body() body: UpdateUserRoleDto) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    const nextRole = String(body.role || '').toUpperCase();
    if (!(Object.values(ROLES) as string[]).includes(nextRole)) throw new BadRequestException('Invalid role.');

    return this.db.withTransaction(async (client) => {
      const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1 FOR UPDATE', [id]);
      if (targetRes.rowCount === 0) throw new NotFoundException('User not found');
      if (!canManageTargetRole(actor.role, targetRes.rows[0].role) || !canManageTargetRole(actor.role, nextRole)) {
        throw new ForbiddenException(`Forbidden: cannot transition ${targetRes.rows[0].role} -> ${nextRole}.`);
      }
      const upd = await client.query(
        `UPDATE users SET role = $1 WHERE id = $2
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        [nextRole, id],
      );
      await this.auth.logAudit(actor, 'USER_ROLE_CHANGED', 'users', id, { from: targetRes.rows[0].role, to: nextRole }, client);
      return { user: sanitizeUserRow(upd.rows[0]) };
    });
  }

  @Patch('users/:id/status')
  async updateUserStatus(@Req() req: Request, @Param('id') id: string, @Body() body: UpdateUserStatusDto) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    // SEC-20: Prevent self-deactivation explicitly
    if (id === actor.id && !body.isActive) {
      throw new ForbiddenException('You cannot deactivate your own account.');
    }
    return this.db.withTransaction(async (client) => {
      const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1 FOR UPDATE', [id]);
      if (targetRes.rowCount === 0) throw new NotFoundException('User not found');
      if (!canManageTargetRole(actor.role, targetRes.rows[0].role)) {
        throw new ForbiddenException('Forbidden: insufficient privilege.');
      }
      const upd = await client.query(
        `UPDATE users SET is_active = $1 WHERE id = $2
         RETURNING id, full_name, email, phone, role, facility_id, assigned_facility_ids,
                   preferred_locale, preferred_calendar, is_active, fayda_verified, avatar_url, deleted_at`,
        [Boolean(body.isActive), id],
      );
      if (!body.isActive) {
        await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      }
      await this.auth.logAudit(actor, 'USER_STATUS_CHANGED', 'users', id, { isActive: Boolean(body.isActive) }, client);
      return { user: sanitizeUserRow(upd.rows[0]) };
    });
  }

  @Get('audit-logs')
  async auditLogs(
    @Req() req: Request,
    @Query('action') action?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'audit:read');
    const conds: string[] = [];
    const params: unknown[] = [];
    if (action) {
      params.push(action.toUpperCase());
      conds.push(`UPPER(action) LIKE '%' || $${params.length} || '%'`);
    }
    if (q) {
      params.push(q.toLowerCase());
      conds.push(`(LOWER(action) LIKE '%' || $${params.length} || '%' OR LOWER(resource_type) LIKE '%' || $${params.length} || '%')`);
    }
    const max = Math.min(500, Math.max(1, Number(limit || 100)));
    params.push(max);
    const res = await this.db.query(
      `SELECT id, actor_user_id AS "actorUserId", actor_role AS "actorRole", action,
              resource_type AS "resourceType", resource_id AS "resourceId", metadata, created_at AS "createdAt"
       FROM audit_logs
       ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params,
    );
    return { logs: res.rows };
  }

  @Get('contact-messages')
  async contactMessages(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'contact:read');
    const res = await this.db.query(
      `SELECT id, name, email, subject, message, status, handled_by AS "handledBy", created_at AS "createdAt"
       FROM contact_messages ORDER BY created_at DESC LIMIT 200`,
    );
    return { messages: res.rows };
  }

  @Patch('contact-messages/:id')
  async updateContactMessage(@Req() req: Request, @Param('id') id: string, @Body() body: { status: string }) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'contact:update');
    const st = String(body.status || '').toUpperCase();
    if (!['OPEN', 'IN_REVIEW', 'RESOLVED'].includes(st)) throw new BadRequestException('Invalid status');
    const res = await this.db.query(
      `UPDATE contact_messages SET status = $1, handled_by = $2 WHERE id = $3
       RETURNING id, status, handled_by AS "handledBy", updated_at AS "updatedAt"`,
      [st, actor.id, id],
    );
    if (res.rowCount === 0) throw new NotFoundException('Message not found');
    return { message: res.rows[0] };
  }

  @Get('settings')
  async getSettings(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    if (!isSuperAdminRole(actor.role)) throw new ForbiddenException('Only Super Admin can view full system settings.');
    const res = await this.db.query('SELECT setting_key, value_json, is_public, updated_at FROM system_settings');
    const settings: Record<string, unknown> = {};
    for (const row of res.rows) settings[row.setting_key] = row.value_json;
    return { settings, entries: res.rows };
  }

  @Put('settings')
  async updateSettings(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const actor = await this.auth.authenticateRequest(req);
    if (!isSuperAdminRole(actor.role)) throw new ForbiddenException('Only Super Admin can modify system settings.');
    const PUBLIC_KEYS = new Set([
      'organizationName', 'organizationNameAm', 'contactEmail', 'contactPhone',
      'emergencyHotline', 'address', 'addressAm', 'supportHours', 'socialLinks',
    ]);
    await this.db.withTransaction(async (client) => {
      for (const [key, val] of Object.entries(body || {})) {
        await client.query(
          `INSERT INTO system_settings (setting_key, value_json, is_public, updated_by)
           VALUES ($1, $2::jsonb, $3, $4)
           ON CONFLICT (setting_key) DO UPDATE SET value_json = EXCLUDED.value_json, is_public = EXCLUDED.is_public, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [key.slice(0, 64), JSON.stringify(val), PUBLIC_KEYS.has(key), actor.id],
        );
      }
      await this.auth.logAudit(actor, 'SYSTEM_SETTINGS_UPDATED', 'system_settings', 'global', { keys: Object.keys(body || {}) }, client);
    });
    return { updated: true };
  }
}
