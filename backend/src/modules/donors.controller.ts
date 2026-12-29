import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import crypto from 'node:crypto';
import { QrCardService } from '../core/auth-and-security.mjs';
import { computeEarnedBadges } from '../core/pdpp-and-badges.mjs';
import { gregorianToEthiopian } from '../core/localization.mjs';
import { DatabaseService, toDbSecurityContext } from '../infrastructure/database.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';

function mapDonorRow(d: Record<string, any>) {
  return {
    userId: d.user_id,
    donorCode: d.donor_code,
    fullName: d.full_name,
    dateOfBirth: d.date_of_birth,
    sex: d.sex,
    weightKg: d.weight_kg !== null ? Number(d.weight_kg) : null,
    lastHemoglobinGdl: d.last_hemoglobin_gdl !== null ? Number(d.last_hemoglobin_gdl) : null,
    selfReportedBloodType: d.self_reported_blood_type,
    verifiedBloodType: d.verified_blood_type,
    bloodTypeVerified: Boolean(d.blood_type_verified),
    deferralStatus: d.deferral_status,
    deferralReasonCodes: d.deferral_reason_codes || [],
    deferredUntil: d.deferred_until,
    lastDonationAt: d.last_donation_at,
    totalVerifiedDonations: Number(d.total_verified_donations || 0),
    homeAreaType: d.home_area_type,
    qrPublicToken: d.qr_public_token,
    anonymisedAt: d.anonymised_at,
  };
}

@Controller()
export class DonorsController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(QrCardService) private readonly qr: QrCardService,
  ) {}

  @Get('donor/me')
  async myDonor(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const [dRes, aRes] = await Promise.all([
      this.db.queryWithContext(toDbSecurityContext(actor), 'SELECT * FROM donor_profiles WHERE user_id = $1', [actor.id]),
      this.db.query(
        `SELECT id, donor_id AS "donorId", facility_id AS "facilityId", drive_id AS "driveId",
                scheduled_at AS "scheduledAt", status, qr_checkin_token AS "qrCheckinToken",
                checked_in_at AS "checkedInAt", cancelled_at AS "cancelledAt"
         FROM appointments WHERE donor_id = $1 ORDER BY scheduled_at DESC`,
        [actor.id],
      ),
    ]);
    const donor = dRes.rowCount ? mapDonorRow(dRes.rows[0]) : null;
    const badges = donor ? computeEarnedBadges(donor.totalVerifiedDonations, donor.donorCode) : [];
    const qrCard = donor ? this.qr.issueCard(donor) : null;
    return { donor, appointments: aRes.rows, badges, qrCard };
  }

  @Get('donors')
  async listDonors(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    // Align strictly with 006_db_security_rls.sql donor_profiles_isolation policy
    // (hospital roles do not receive national donor listing access).
    this.auth.requireAnyRole(actor, [
      'ADMIN',
      'BLOOD_BANK_ADMIN',
      'BLOOD_BANK_STAFF',
      'MEDICAL_STAFF',
      'LAB_TECH',
    ]);
    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      'SELECT * FROM donor_profiles WHERE anonymised_at IS NULL ORDER BY created_at DESC LIMIT 200',
    );
    return { donors: res.rows.map(mapDonorRow) };
  }

  @Post('donors/register')
  async registerDonorProfile(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    const donorCode = `BL-ET-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const qrPublicToken = `QR-${crypto.randomUUID().slice(0, 12)}`;
    const fullName = String(body.fullName || actor.fullName || actor.phone).trim();
    const dob = String(body.dateOfBirth || '1998-01-01');
    const sex = body.sex === 'F' ? 'F' : 'M';
    const selfBt = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].includes(String(body.selfReportedBloodType || ''))
      ? String(body.selfReportedBloodType)
      : 'UNKNOWN';
    const area = body.homeAreaType === 'RURAL' ? 'RURAL' : 'URBAN';

    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `INSERT INTO donor_profiles (
         user_id, donor_code, full_name, date_of_birth, sex, weight_kg,
         self_reported_blood_type, verified_blood_type, blood_type_verified,
         deferral_status, home_area_type, qr_public_token
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'UNKNOWN', FALSE, 'UNKNOWN', $8, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         weight_kg = COALESCE(EXCLUDED.weight_kg, donor_profiles.weight_kg),
         self_reported_blood_type = EXCLUDED.self_reported_blood_type,
         home_area_type = EXCLUDED.home_area_type
       RETURNING *`,
      [actor.id, donorCode, fullName, dob, sex, body.weightKg ? Number(body.weightKg) : null, selfBt, area, qrPublicToken],
    );
    await this.auth.logAudit(actor, 'DONOR_REGISTERED', 'donor_profiles', actor.id);
    return { donor: mapDonorRow(res.rows[0]) };
  }

  @Post('donors/:donorId/verify-blood-type')
  @HttpCode(200)
  async verifyBloodType(
    @Req() req: Request,
    @Param('donorId') donorId: string,
    @Body() body: { bloodType: string },
  ) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'donor:verify_blood_type');
    const bt = String(body.bloodType || '');
    if (!['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].includes(bt)) {
      throw new BadRequestException('Invalid verified blood type');
    }
    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `UPDATE donor_profiles
       SET verified_blood_type = $1, blood_type_verified = TRUE
       WHERE user_id = $2
       RETURNING *`,
      [bt, donorId],
    );
    if (res.rowCount === 0) throw new NotFoundException('Donor not found');
    await this.auth.logAudit(actor, 'BLOOD_TYPE_VERIFIED', 'donor_profiles', donorId, { bloodType: bt });
    return { donor: mapDonorRow(res.rows[0]) };
  }

  @Get('donors/:donorId/qr-card')
  async getQrCard(@Req() req: Request, @Param('donorId') donorId: string) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireDonorAccess(actor, donorId);
    const res = await this.db.queryWithContext(toDbSecurityContext(actor), 'SELECT * FROM donor_profiles WHERE user_id = $1', [donorId]);
    if (res.rowCount === 0) throw new NotFoundException('Donor not found');
    const donor = mapDonorRow(res.rows[0]);
    return { qrCard: this.qr.issueCard(donor) };
  }

  @Get('donors/:donorId/badges')
  async getBadges(@Req() req: Request, @Param('donorId') donorId: string) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireDonorAccess(actor, donorId);
    const res = await this.db.queryWithContext(toDbSecurityContext(actor), 'SELECT * FROM donor_profiles WHERE user_id = $1', [donorId]);
    if (res.rowCount === 0) throw new NotFoundException('Donor not found');
    const donor = mapDonorRow(res.rows[0]);
    return { badges: computeEarnedBadges(donor.totalVerifiedDonations, donor.donorCode) };
  }

  @Post('appointments')
  async bookAppointment(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    const idempotencyKey = body.idempotencyKey || (req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : null);
    const scheduledAt = body.scheduledAt || new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      if (idempotencyKey) {
        const existing = await client.query(
          `SELECT id, donor_id AS "donorId", facility_id AS "facilityId", drive_id AS "driveId",
                  scheduled_at AS "scheduledAt", status, qr_checkin_token AS "qrCheckinToken"
           FROM appointments WHERE idempotency_key = $1`,
          [idempotencyKey],
        );
        if ((existing.rowCount ?? 0) > 0) {
          return { appointment: existing.rows[0], deduplicated: true };
        }
      }

      const dCheck = await client.query('SELECT user_id FROM donor_profiles WHERE user_id = $1', [actor.id]);
      if (dCheck.rowCount === 0) throw new BadRequestException('Register a donor profile before booking an appointment.');

      let facilityId = body.facilityId ? String(body.facilityId) : null;
      const driveId = body.driveId ? String(body.driveId) : null;
      if (!facilityId && driveId) {
        const dr = await client.query('SELECT facility_id FROM mobile_drives WHERE id = $1', [driveId]);
        if (dr.rowCount) facilityId = dr.rows[0].facility_id;
      }
      if (!facilityId) {
        const fRes = await client.query("SELECT id FROM facilities WHERE facility_type = 'BLOOD_BANK' AND deleted_at IS NULL LIMIT 1");
        if (fRes.rowCount === 0) throw new BadRequestException('No active blood bank facility found.');
        facilityId = fRes.rows[0].id;
      }

      const qrCheckinToken = `CHK-${crypto.randomUUID().slice(0, 12)}`;
      const ins = await client.query(
        `INSERT INTO appointments (donor_id, facility_id, drive_id, scheduled_at, status, qr_checkin_token, idempotency_key)
         VALUES ($1, $2, $3, $4, 'BOOKED', $5, $6)
         RETURNING id, donor_id AS "donorId", facility_id AS "facilityId", drive_id AS "driveId",
                   scheduled_at AS "scheduledAt", status, qr_checkin_token AS "qrCheckinToken"`,
        [actor.id, facilityId, driveId, scheduledAt, qrCheckinToken, idempotencyKey],
      );
      if (driveId) {
        await client.query(
          'UPDATE mobile_drives SET booked_count = LEAST(capacity, booked_count + 1) WHERE id = $1',
          [driveId],
        );
      }
      await this.auth.emitNotification(
        {
          recipientUserId: actor.id,
          kind: 'APPOINTMENT_BOOKED',
          title: 'Appointment Confirmed',
          titleAm: 'ቀጠሮዎ ተረጋግጧል',
          body: `Your donation appointment is scheduled for ${scheduledAt.slice(0, 10)}.`,
          bodyAm: `የደም ልገሳ ቀጠሮዎ ለ ${scheduledAt.slice(0, 10)} ተይዟል።`,
        },
        client,
      );
      return { appointment: ins.rows[0], deduplicated: false };
    });
  }

  @Post('appointments/:id/cancel')
  @HttpCode(200)
  async cancelAppointment(@Req() req: Request, @Param('id') id: string, @Body() body: { reason?: string }) {
    const actor = await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      `UPDATE appointments
       SET status = 'CANCELLED', cancelled_at = NOW(), cancellation_reason = $1
       WHERE id = $2 AND (donor_id = $3 OR $4 IN ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN'))
       RETURNING id, status, cancelled_at AS "cancelledAt"`,
      [body.reason || null, id, actor.id, actor.role],
    );
    if (res.rowCount === 0) throw new NotFoundException('Appointment not found or not permitted');
    return { appointment: res.rows[0] };
  }

  @Post('appointments/check-in')
  @HttpCode(200)
  async checkIn(@Req() req: Request, @Body() body: { qrToken?: string; qrCheckinToken?: string }) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'appointments:checkin');
    const tok = String(body.qrCheckinToken || body.qrToken || '');
    const res = await this.db.query(
      `UPDATE appointments
       SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_in_by = $1
       WHERE qr_checkin_token = $2 AND status = 'BOOKED'
       RETURNING id, donor_id AS "donorId", status, checked_in_at AS "checkedInAt"`,
      [actor.id, tok],
    );
    if (res.rowCount === 0) throw new NotFoundException('Booked appointment with that check-in token not found');
    await this.auth.logAudit(actor, 'APPOINTMENT_CHECKIN', 'appointments', res.rows[0].id);
    return { appointment: res.rows[0] };
  }

  @Post('campaigns/:id/volunteer')
  async registerVolunteer(@Req() req: Request, @Param('id') driveId: string, @Body() body: { roleNote?: string }) {
    const actor = await this.auth.authenticateRequest(req);
    return this.db.withTransaction(async (client) => {
      const dr = await client.query('SELECT id, title FROM mobile_drives WHERE id = $1', [driveId]);
      if (dr.rowCount === 0) throw new NotFoundException('Campaign not found');
      const ins = await client.query(
        `INSERT INTO volunteer_registrations (user_id, drive_id, role_note, status)
         VALUES ($1, $2, $3, 'REGISTERED')
         ON CONFLICT (user_id, drive_id) DO UPDATE SET role_note = COALESCE(EXCLUDED.role_note, volunteer_registrations.role_note)
         RETURNING id, user_id AS "userId", drive_id AS "driveId", role_note AS "roleNote", status, created_at AS "createdAt"`,
        [actor.id, driveId, body.roleNote || 'Donor check-in support'],
      );
      await this.auth.emitNotification(
        {
          recipientUserId: actor.id,
          kind: 'VOLUNTEER_CONFIRMED',
          title: 'Volunteer Registration Confirmed',
          titleAm: 'የበጎ ፈቃድ ምዝገባ ተረጋግጧል',
          body: `Registered for campaign: ${dr.rows[0].title}`,
          bodyAm: `ለዘመቻ ተመዝግበዋል፡ ${dr.rows[0].title}`,
        },
        client,
      );
      return { registration: ins.rows[0] };
    });
  }

  @Get('volunteer/my-registrations')
  async myVolunteerRegistrations(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      `SELECT v.id, v.drive_id AS "driveId", v.role_note AS "roleNote", v.status, v.created_at AS "createdAt",
              d.title, d.title_am AS "titleAm", d.venue, d.starts_at AS "startsAt"
       FROM volunteer_registrations v
       JOIN mobile_drives d ON d.id = v.drive_id
       WHERE v.user_id = $1
       ORDER BY d.starts_at ASC`,
      [actor.id],
    );
    return {
      registrations: res.rows.map((r) => ({ ...r, startsAtEthiopian: gregorianToEthiopian(r.startsAt) })),
    };
  }
}
