import { Body, Controller, Get, Inject, NotFoundException, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { EligibilityService } from '../core/eligibility.mjs';
import { DatabaseService, toDbSecurityContext } from '../infrastructure/database.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';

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

@Controller()
export class EligibilityController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
  ) {}

  private async loadActiveRules() {
    const res = await this.db.query('SELECT * FROM eligibility_rules WHERE is_active = TRUE ORDER BY version DESC LIMIT 1');
    if (res.rowCount === 0) return new EligibilityService().rules;
    return rowToRules(res.rows[0]);
  }

  @Get('eligibility-rules')
  async getRules(@Req() req: Request) {
    await this.auth.authenticateRequest(req);
    return this.loadActiveRules();
  }

  @Put('eligibility-rules')
  async updateRules(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'rules:write');

    return this.db.withTransaction(async (client) => {
      const curRes = await client.query('SELECT * FROM eligibility_rules WHERE is_active = TRUE ORDER BY version DESC LIMIT 1 FOR UPDATE');
      const cur = curRes.rowCount ? rowToRules(curRes.rows[0]) : new EligibilityService().rules;
      const merged = new EligibilityService(cur).updateRules(body);

      const maxVerRes = await client.query('SELECT COALESCE(MAX(version), 0)::int AS v FROM eligibility_rules');
      const nextVersion = Number(maxVerRes.rows[0].v) + 1;
      await client.query('UPDATE eligibility_rules SET is_active = FALSE WHERE is_active = TRUE');
      const ins = await client.query(
        `INSERT INTO eligibility_rules (
           version, is_active, min_age_years, max_age_years, min_weight_kg,
           min_hb_male_gdl, min_hb_female_gdl, interval_days_male, interval_days_female,
           temp_deferral_tattoo_days, temp_deferral_surgery_days, temp_deferral_fever_days,
           temp_deferral_medication_days, temp_deferral_pregnancy_days,
           urban_radius_km, rural_radius_km, anti_fatigue_hours,
           rbc_expiry_alert_days, platelet_expiry_alert_days, wave_sizes, updated_by
         ) VALUES ($1, TRUE, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         RETURNING *`,
        [
          nextVersion,
          merged.minAgeYears,
          merged.maxAgeYears,
          merged.minWeightKg,
          merged.minHbMaleGdl,
          merged.minHbFemaleGdl,
          merged.intervalDaysMale,
          merged.intervalDaysFemale,
          merged.tempDeferralTattooDays,
          merged.tempDeferralSurgeryDays,
          merged.tempDeferralFeverDays,
          merged.tempDeferralMedicationDays,
          merged.tempDeferralPregnancyDays,
          merged.urbanRadiusKm,
          merged.ruralRadiusKm,
          merged.antiFatigueHours,
          merged.rbcExpiryAlertDays,
          merged.plateletExpiryAlertDays,
          merged.waveSizes,
          actor.id,
        ],
      );
      await this.auth.logAudit(actor, 'RULES_UPDATED', 'eligibility_rules', String(nextVersion), { version: nextVersion }, client);
      return rowToRules(ins.rows[0]);
    });
  }

  @Post('donors/:donorId/screenings')
  async screenDonor(
    @Req() req: Request,
    @Param('donorId') donorId: string,
    @Body() body: Record<string, any>,
  ) {
    const actor = await this.auth.authenticateRequest(req);
    // SEC-02: Explicit allow-list (blocks REQUESTER/VOLUNTEER from screening other donors)
    this.auth.requireDonorAccess(actor, donorId);

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const dRes = await client.query('SELECT * FROM donor_profiles WHERE user_id = $1 FOR UPDATE', [donorId]);
      if (dRes.rowCount === 0) throw new NotFoundException('Donor not found');
      const dRow = dRes.rows[0];
      const rulesRes = await client.query('SELECT * FROM eligibility_rules WHERE is_active = TRUE ORDER BY version DESC LIMIT 1');
      const rules = rulesRes.rowCount ? rowToRules(rulesRes.rows[0]) : new EligibilityService().rules;
      const service = new EligibilityService(rules);

      const screeningInput = (body.screening && typeof body.screening === 'object') ? body.screening : body;
      const donorObj = {
        dateOfBirth: dRow.date_of_birth,
        sex: dRow.sex,
        weightKg: dRow.weight_kg !== null ? Number(dRow.weight_kg) : null,
        lastHemoglobinGdl: dRow.last_hemoglobin_gdl !== null ? Number(dRow.last_hemoglobin_gdl) : null,
        lastDonationAt: dRow.last_donation_at,
        deferralStatus: dRow.deferral_status,
      };
      const evaluation = service.evaluate(donorObj, screeningInput);

      await client.query(
        `UPDATE donor_profiles
         SET deferral_status = $1, deferral_reason_codes = $2, deferred_until = $3
         WHERE user_id = $4`,
        [evaluation.status, evaluation.reasons || [], evaluation.deferredUntil || null, donorId],
      );
      const idempKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey ? body.idempotencyKey : null;
      const scrRes = await client.query(
        `INSERT INTO donor_screenings (donor_id, rules_version, responses, computed_status, deferral_reason_codes, deferred_until, idempotency_key)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id, computed_status AS status, created_at AS "createdAt"`,
        [
          donorId,
          rules.version,
          JSON.stringify(screeningInput),
          evaluation.status,
          evaluation.reasons || [],
          evaluation.deferredUntil || null,
          idempKey,
        ],
      );
      await this.auth.logAudit(actor, 'DONOR_SCREENED', 'donor_profiles', donorId, { status: evaluation.status }, client);
      return { donorId, evaluation, screeningId: scrRes.rows[0]?.id || null };
    });
  }
}
