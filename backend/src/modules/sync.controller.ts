import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import crypto from 'node:crypto';
import type pg from 'pg';
import { EligibilityService } from '../core/eligibility.mjs';
import { hasPermission } from '../core/auth-and-security.mjs';
import { DatabaseService, toDbSecurityContext } from '../infrastructure/database.service.js';
import { AuthGuardService, type AuthUser } from '../infrastructure/auth-guard.service.js';
import { EventsService } from '../infrastructure/events.service.js';

interface SyncActionInput {
  idempotencyKey?: string;
  method?: string;
  path?: string;
  body?: Record<string, any>;
}

interface SyncItemResult {
  idempotencyKey: string;
  method: string;
  path: string;
  status: number;
  outcome: 'SYNCED' | 'DUPLICATE' | 'VALIDATION_FAILED' | 'UNAUTHORIZED' | 'NOT_FOUND' | 'CONFLICT' | 'UNSUPPORTED_ACTION';
  deduplicated: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

class SyncActionError extends Error {
  constructor(
    public readonly status: number,
    public readonly outcome: SyncItemResult['outcome'],
    message: string,
  ) {
    super(message);
  }
}

function normalizeSyncPath(rawPath: string): string {
  let p = String(rawPath || '').trim().split('?')[0];
  p = p.replace(/^\/api\/v1(?=\/|$)/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  return p.replace(/\/+$/, '') || '/';
}

function rowToRules(r: Record<string, any>) {
  return {
    version: Number(r.version),
    minAgeYears: Number(r.min_age_years),
    maxAgeYears: Number(r.max_age_years),
    minWeightKg: Number(r.min_weight_kg),
    minHbMaleGdl: Number(r.min_hb_male_gdl),
    minHbFemaleGdl: Number(r.min_hb_female_gdl),
    intervalDaysMale: Number(r.interval_days_male),
    intervalDaysFemale: Number(r.interval_days_female),
    tempDeferralTattooDays: Number(r.temp_deferral_tattoo_days),
    tempDeferralSurgeryDays: Number(r.temp_deferral_surgery_days),
    tempDeferralFeverDays: Number(r.temp_deferral_fever_days),
    tempDeferralMedicationDays: Number(r.temp_deferral_medication_days),
    tempDeferralPregnancyDays: Number(r.temp_deferral_pregnancy_days),
    urbanRadiusKm: Number(r.urban_radius_km),
    ruralRadiusKm: Number(r.rural_radius_km),
    antiFatigueHours: Number(r.anti_fatigue_hours),
    rbcExpiryAlertDays: Number(r.rbc_expiry_alert_days),
    plateletExpiryAlertDays: Number(r.platelet_expiry_alert_days),
    waveSizes: Array.isArray(r.wave_sizes) ? r.wave_sizes.map(Number) : [25, 50, 100],
  };
}

/**
 * Transactional, Allowlisted Offline Sync Dispatcher.
 * - Executes real PostgreSQL side effects using authenticated DB user (never trusts payload role/userId/facilityId).
 * - Uses per-item transactions + pg_advisory_xact_lock(hashtextextended(key, 0)) to prevent concurrent duplicate execution.
 * - Preserves mobile OfflineSyncQueue response contract: { total, deduplicatedCount, results }.
 */
@Controller('sync')
export class SyncController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  private async dispatchAllowlistedAction(
    client: pg.PoolClient,
    actor: AuthUser,
    method: string,
    path: string,
    rawBody: Record<string, any>,
    idempotencyKey: string,
  ): Promise<{ status: number; data: Record<string, unknown>; sse?: { type: string; payload: Record<string, unknown> } }> {
    const body = rawBody && typeof rawBody === 'object' ? rawBody : {};

    // 1. POST /appointments — book appointment strictly for authenticated donor
    if (method === 'POST' && path === '/appointments') {
      const donorCheck = await client.query('SELECT user_id FROM donor_profiles WHERE user_id = $1', [actor.id]);
      if (donorCheck.rowCount === 0) {
        throw new SyncActionError(400, 'VALIDATION_FAILED', 'Donor profile must be registered before booking an appointment.');
      }

      const scheduledAt = body.scheduledAt ? new Date(String(body.scheduledAt)) : new Date(Date.now() + 24 * 3600 * 1000);
      if (Number.isNaN(scheduledAt.getTime())) {
        throw new SyncActionError(400, 'VALIDATION_FAILED', 'Invalid scheduledAt timestamp.');
      }

      const driveId = body.driveId ? String(body.driveId) : null;
      let facilityId = body.facilityId ? String(body.facilityId) : null;
      if (driveId) {
        const dr = await client.query('SELECT id, facility_id, booked_count, capacity FROM mobile_drives WHERE id = $1 FOR UPDATE', [driveId]);
        if (dr.rowCount === 0) {
          throw new SyncActionError(404, 'NOT_FOUND', 'Mobile drive not found.');
        }
        if (Number(dr.rows[0].booked_count) >= Number(dr.rows[0].capacity)) {
          throw new SyncActionError(409, 'CONFLICT', 'Drive is already at full capacity.');
        }
        facilityId = dr.rows[0].facility_id;
      }
      if (!facilityId) {
        const fRes = await client.query("SELECT id FROM facilities WHERE facility_type = 'BLOOD_BANK' AND deleted_at IS NULL LIMIT 1");
        if (fRes.rowCount === 0) {
          throw new SyncActionError(404, 'NOT_FOUND', 'No active blood bank facility found.');
        }
        facilityId = fRes.rows[0].id;
      }

      const qrCheckinToken = `CHK-${crypto.randomUUID().slice(0, 12)}`;
      const ins = await client.query(
        `INSERT INTO appointments (donor_id, facility_id, drive_id, scheduled_at, status, qr_checkin_token, idempotency_key)
         VALUES ($1, $2, $3, $4, 'BOOKED', $5, $6)
         RETURNING id, donor_id AS "donorId", facility_id AS "facilityId", drive_id AS "driveId",
                   scheduled_at AS "scheduledAt", status, qr_checkin_token AS "qrCheckinToken"`,
        [actor.id, facilityId, driveId, scheduledAt.toISOString(), qrCheckinToken, idempotencyKey],
      );
      if (driveId) {
        await client.query('UPDATE mobile_drives SET booked_count = LEAST(capacity, booked_count + 1) WHERE id = $1', [driveId]);
      }
      await this.auth.emitNotification(
        {
          recipientUserId: actor.id,
          kind: 'APPOINTMENT_BOOKED',
          title: 'Appointment Confirmed',
          titleAm: 'ቀጠሮዎ ተረጋግጧል',
          body: `Your donation appointment is scheduled for ${scheduledAt.toISOString().slice(0, 10)}.`,
          bodyAm: `የደም ልገሳ ቀጠሮዎ ለ ${scheduledAt.toISOString().slice(0, 10)} ተይዟል።`,
        },
        client,
      );
      await this.auth.logAudit(actor, 'SYNC_APPOINTMENT_BOOKED', 'appointments', ins.rows[0].id, { idempotencyKey }, client);
      return { status: 201, data: { appointment: ins.rows[0] } };
    }

    // 2. POST /appointments/:id/cancel — cancel owned/permitted appointment
    const cancelMatch = path.match(/^\/appointments\/([^/]+)\/cancel$/);
    if (method === 'POST' && cancelMatch) {
      const apptId = cancelMatch[1];
      const existing = await client.query('SELECT id, donor_id, status FROM appointments WHERE id = $1 FOR UPDATE', [apptId]);
      if (existing.rowCount === 0) throw new SyncActionError(404, 'NOT_FOUND', 'Appointment not found.');
      const isAllowed =
        existing.rows[0].donor_id === actor.id ||
        ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN'].includes(actor.role);
      if (!isAllowed) throw new SyncActionError(403, 'UNAUTHORIZED', 'Forbidden: cannot cancel another donor appointment.');
      if (existing.rows[0].status === 'CANCELLED') {
        throw new SyncActionError(409, 'CONFLICT', 'Appointment is already cancelled.');
      }
      const upd = await client.query(
        `UPDATE appointments SET status = 'CANCELLED', cancelled_at = NOW(), cancellation_reason = $1
         WHERE id = $2 RETURNING id, status, cancelled_at AS "cancelledAt"`,
        [body.reason ? String(body.reason).slice(0, 240) : null, apptId],
      );
      await this.auth.logAudit(actor, 'SYNC_APPOINTMENT_CANCELLED', 'appointments', apptId, { idempotencyKey }, client);
      return { status: 200, data: { appointment: upd.rows[0] } };
    }

    // 3. POST /appointments/check-in — staff QR check-in (permission gated)
    if (method === 'POST' && path === '/appointments/check-in') {
      if (!hasPermission(actor.role, 'appointments:checkin')) {
        throw new SyncActionError(403, 'UNAUTHORIZED', 'Forbidden: missing permission appointments:checkin.');
      }
      const tok = String(body.qrCheckinToken || body.qrToken || '').trim();
      if (!tok) throw new SyncActionError(400, 'VALIDATION_FAILED', 'qrCheckinToken is required.');
      const upd = await client.query(
        `UPDATE appointments
         SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_in_by = $1
         WHERE qr_checkin_token = $2 AND status = 'BOOKED'
         RETURNING id, donor_id AS "donorId", status, checked_in_at AS "checkedInAt"`,
        [actor.id, tok],
      );
      if (upd.rowCount === 0) {
        throw new SyncActionError(409, 'CONFLICT', 'Booked appointment with that check-in token not found.');
      }
      await this.auth.logAudit(actor, 'SYNC_APPOINTMENT_CHECKIN', 'appointments', upd.rows[0].id, { idempotencyKey }, client);
      return { status: 200, data: { appointment: upd.rows[0] } };
    }

    // 4. POST /donors/:donorId/screenings — eligibility self-screening persisted in DB
    const screenMatch = path.match(/^\/donors\/([^/]+)\/screenings$/);
    if (method === 'POST' && screenMatch) {
      const targetDonorId = screenMatch[1];
      if (!this.auth.canAccessDonorRecord(actor, targetDonorId)) {
        throw new SyncActionError(403, 'UNAUTHORIZED', 'Forbidden: cannot submit screening for another donor.');
      }
      const dRes = await client.query('SELECT * FROM donor_profiles WHERE user_id = $1 FOR UPDATE', [targetDonorId]);
      if (dRes.rowCount === 0) throw new SyncActionError(404, 'NOT_FOUND', 'Donor profile not found.');
      const rulesRes = await client.query('SELECT * FROM eligibility_rules WHERE is_active = TRUE ORDER BY version DESC LIMIT 1');
      const rules = rulesRes.rowCount ? rowToRules(rulesRes.rows[0]) : new EligibilityService().rules;
      const screeningInput = body.screening && typeof body.screening === 'object' ? body.screening : body;
      const dRow = dRes.rows[0];
      const evaluation = new EligibilityService(rules).evaluate(
        {
          dateOfBirth: dRow.date_of_birth,
          sex: dRow.sex,
          weightKg: dRow.weight_kg !== null ? Number(dRow.weight_kg) : null,
          lastHemoglobinGdl: dRow.last_hemoglobin_gdl !== null ? Number(dRow.last_hemoglobin_gdl) : null,
          lastDonationAt: dRow.last_donation_at,
          deferralStatus: dRow.deferral_status,
        },
        screeningInput,
      );
      await client.query(
        `UPDATE donor_profiles SET deferral_status = $1, deferral_reason_codes = $2, deferred_until = $3 WHERE user_id = $4`,
        [evaluation.status, evaluation.reasons || [], evaluation.deferredUntil || null, targetDonorId],
      );
      const scrRes = await client.query(
        `INSERT INTO donor_screenings (donor_id, rules_version, responses, computed_status, deferral_reason_codes, deferred_until, idempotency_key)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
         RETURNING id, computed_status AS status, created_at AS "createdAt"`,
        [
          targetDonorId,
          rules.version,
          JSON.stringify(screeningInput),
          evaluation.status,
          evaluation.reasons || [],
          evaluation.deferredUntil || null,
          idempotencyKey,
        ],
      );
      await this.auth.logAudit(actor, 'SYNC_DONOR_SCREENED', 'donor_profiles', targetDonorId, { status: evaluation.status }, client);
      return { status: 201, data: { screeningId: scrRes.rows[0].id, evaluation } };
    }

    // 5. POST /campaigns/:id/volunteer — campaign volunteer signup
    const volMatch = path.match(/^\/campaigns\/([^/]+)\/volunteer$/);
    if (method === 'POST' && volMatch) {
      const driveId = volMatch[1];
      const dr = await client.query('SELECT id, title FROM mobile_drives WHERE id = $1', [driveId]);
      if (dr.rowCount === 0) throw new SyncActionError(404, 'NOT_FOUND', 'Campaign not found.');
      const ins = await client.query(
        `INSERT INTO volunteer_registrations (user_id, drive_id, role_note, status)
         VALUES ($1, $2, $3, 'REGISTERED')
         ON CONFLICT (user_id, drive_id) DO UPDATE SET role_note = COALESCE(EXCLUDED.role_note, volunteer_registrations.role_note)
         RETURNING id, user_id AS "userId", drive_id AS "driveId", role_note AS "roleNote", status`,
        [actor.id, driveId, body.roleNote ? String(body.roleNote).slice(0, 160) : 'Donor check-in support'],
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
      return { status: 201, data: { registration: ins.rows[0] } };
    }

    throw new SyncActionError(400, 'UNSUPPORTED_ACTION', `Unsupported sync action: ${method} ${path}`);
  }

  @Post('batch')
  @HttpCode(200)
  async syncBatch(@Req() req: Request, @Body() body: { actions: SyncActionInput[] }) {
    const actor = await this.auth.authenticateRequest(req);
    const actions = Array.isArray(body.actions) ? body.actions : [];
    const results: SyncItemResult[] = [];
    const pendingEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];

    for (const action of actions) {
      const idempotencyKey = String(action?.idempotencyKey || '').trim();
      const method = String(action?.method || 'POST').toUpperCase();
      const path = normalizeSyncPath(String(action?.path || ''));

      if (!idempotencyKey || idempotencyKey.length < 4) {
        results.push({
          idempotencyKey,
          method,
          path,
          status: 400,
          outcome: 'VALIDATION_FAILED',
          deduplicated: false,
          error: 'idempotencyKey (>= 4 chars) is required.',
        });
        continue;
      }

      try {
        const itemResult = await this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
          // Serialize concurrent retries on the same idempotencyKey!
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [idempotencyKey]);
          const existing = await client.query(
            'SELECT response_status, response_json FROM sync_idempotency_log WHERE idempotency_key = $1',
            [idempotencyKey],
          );
          if ((existing.rowCount ?? 0) > 0) {
            const stored = existing.rows[0].response_json as Record<string, unknown>;
            return {
              ...(stored as unknown as SyncItemResult),
              status: Number(existing.rows[0].response_status),
              outcome: 'DUPLICATE' as const,
              deduplicated: true,
            };
          }

          const executed = await this.dispatchAllowlistedAction(client, actor, method, path, action.body || {}, idempotencyKey);
          const record: SyncItemResult = {
            idempotencyKey,
            method,
            path,
            status: executed.status,
            outcome: 'SYNCED',
            deduplicated: false,
            data: executed.data,
          };
          await client.query(
            `INSERT INTO sync_idempotency_log (idempotency_key, user_id, method, path, response_status, response_json)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [idempotencyKey, actor.id, method, path, executed.status, JSON.stringify(record)],
          );
          if (executed.sse) pendingEvents.push(executed.sse);
          return record;
        });
        results.push(itemResult);
      } catch (err: any) {
        if (err instanceof SyncActionError) {
          results.push({
            idempotencyKey,
            method,
            path,
            status: err.status,
            outcome: err.outcome,
            deduplicated: false,
            error: err.message,
          });
        } else {
          const isPgInvalidInput = err?.code === '22P02';
          results.push({
            idempotencyKey,
            method,
            path,
            status: isPgInvalidInput ? 400 : 500,
            outcome: isPgInvalidInput ? 'VALIDATION_FAILED' : 'CONFLICT',
            deduplicated: false,
            error: isPgInvalidInput ? 'Malformed identifier or input field.' : (err instanceof Error ? err.message : 'Sync execution failed'),
          });
        }
      }
    }

    for (const ev of pendingEvents) {
      await this.events.broadcast(ev.type, ev.payload);
    }

    return {
      total: results.length,
      syncedCount: results.filter((r) => r.outcome === 'SYNCED').length,
      deduplicatedCount: results.filter((r) => r.deduplicated).length,
      failedCount: results.filter((r) => r.status >= 400).length,
      results,
    };
  }
}

