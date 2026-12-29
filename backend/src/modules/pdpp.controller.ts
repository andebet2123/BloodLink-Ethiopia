import { Controller, Get, HttpCode, Inject, NotFoundException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import crypto from 'node:crypto';
import { PdppService } from '../core/pdpp-and-badges.mjs';
import { DatabaseService } from '../infrastructure/database.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';

/**
 * PDPP (Proclamation No. 1321/2024) — PostgreSQL-backed Data Subject Rights.
 * Supports BOTH canonical `/pdpp/me/*` routes AND legacy `/pdpp/*` aliases without breaking clients.
 */
@Controller('pdpp')
export class PdppController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(PdppService) private readonly pdpp: PdppService,
  ) {}

  private async runExportForUser(userId: string, role: string) {
    const ctx = { userId, role };
    const [uRes, dRes, aRes, sRes, cRes] = await Promise.all([
      this.db.query(
        'SELECT id, full_name, email, phone, role, preferred_locale, preferred_calendar, created_at FROM users WHERE id = $1',
        [userId],
      ),
      this.db.queryWithContext(ctx, 'SELECT * FROM donor_profiles WHERE user_id = $1', [userId]),
      this.db.query('SELECT * FROM appointments WHERE donor_id = $1 ORDER BY scheduled_at DESC', [userId]),
      this.db.query('SELECT * FROM donor_screenings WHERE donor_id = $1 ORDER BY created_at DESC', [userId]),
      this.db.query('SELECT * FROM pdpp_consents WHERE user_id = $1 ORDER BY granted_at DESC', [userId]),
    ]);
    if (uRes.rowCount === 0) throw new NotFoundException('User not found');

    const u = uRes.rows[0];
    const d = dRes.rows[0] || null;
    const payload = this.pdpp.buildDataExport({
      user: {
        id: u.id,
        phone: u.phone,
        role: u.role,
        preferredLocale: u.preferred_locale,
        preferredCalendar: u.preferred_calendar,
        faydaVerified: Boolean(u.fayda_verified),
      },
      donor: d
        ? {
            donorCode: d.donor_code,
            fullName: d.full_name,
            dateOfBirth: d.date_of_birth,
            sex: d.sex,
            selfReportedBloodType: d.self_reported_blood_type,
            verifiedBloodType: d.verified_blood_type,
            bloodTypeVerified: Boolean(d.blood_type_verified),
            deferralStatus: d.deferral_status,
            totalVerifiedDonations: Number(d.total_verified_donations || 0),
          }
        : null,
      appointments: aRes.rows as never[],
      screenings: sRes.rows as never[],
      consents: cRes.rows as never[],
    });
    await this.db.query(
      `INSERT INTO pdpp_requests (user_id, request_type, status, export_payload_json, processed_at)
       VALUES ($1, 'DATA_EXPORT', 'COMPLETED', $2::jsonb, NOW())`,
      [userId, JSON.stringify(payload)],
    );
    return payload;
  }

  private async runErasureForUser(userId: string, role: string) {
    return this.db.withSecurityContext({ userId, role }, async (client) => {
      const uRes = await client.query('SELECT id, phone, role FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (uRes.rowCount === 0) throw new NotFoundException('User not found');
      const anonTag = crypto.randomBytes(6).toString('hex');
      const anonPhone = `anon_${anonTag}`;

      await client.query(
        `UPDATE users
         SET phone = $1, email = NULL, full_name = 'Anonymised User', password_hash = NULL,
             fayda_ref_hash = NULL, avatar_url = NULL, is_active = FALSE, anonymised_at = NOW()
         WHERE id = $2`,
        [anonPhone, userId],
      );
      await client.query(
        `UPDATE donor_profiles
         SET full_name = 'Anonymised Donor', fcm_token = NULL, home_location = NULL, anonymised_at = NOW()
         WHERE user_id = $1`,
        [userId],
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      await client.query(
        `INSERT INTO pdpp_requests (user_id, request_type, status, processed_at, notes)
         VALUES ($1, 'DATA_DELETION', 'COMPLETED', NOW(), 'Personal identifiers anonymised; medical audit chain retained.')`,
        [userId],
      );
      await this.auth.logAudit({ id: userId, role }, 'PDPP_ERASURE_ANONYMISED', 'users', userId, {}, client);
      return { anonymised: true, userId, legalBasis: 'PDPP Proc. 1321/2024', processedAtUtc: new Date().toISOString() };
    });
  }

  @Get('me/export')
  async exportMe(@Req() req: Request) {
    const user = await this.auth.authenticateRequest(req);
    return this.runExportForUser(user.id, user.role);
  }

  @Post('me/delete')
  @HttpCode(202)
  async deleteMe(@Req() req: Request) {
    const user = await this.auth.authenticateRequest(req);
    return this.runErasureForUser(user.id, user.role);
  }

  // Backward-compatible aliases (authenticated strictly to the caller's own DB record)
  @Post('export')
  @HttpCode(200)
  async exportAlias(@Req() req: Request) {
    const user = await this.auth.authenticateRequest(req);
    return this.runExportForUser(user.id, user.role);
  }

  @Post('delete')
  @HttpCode(202)
  async deleteAlias(@Req() req: Request) {
    const user = await this.auth.authenticateRequest(req);
    return this.runErasureForUser(user.id, user.role);
  }
}
