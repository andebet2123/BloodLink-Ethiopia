import {
  BadRequestException,
  Body,
  Controller,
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
import { InventoryFefoService } from '../core/inventory.mjs';
import { renderPrivacySafeNotification } from '../core/localization.mjs';
import { DatabaseService, toDbSecurityContext } from '../infrastructure/database.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';
import { EventsService } from '../infrastructure/events.service.js';
import { listRequestsByFacilityScope, reserveFefoUnitTx } from '../infrastructure/pg-repositories.mjs';

function mapUnit(u: Record<string, any>) {
  return {
    id: u.id,
    unitCode: u.unit_code,
    donorId: u.donor_id,
    facilityId: u.facility_id,
    bloodType: u.blood_type,
    componentType: u.component_type,
    status: u.status,
    volumeMl: Number(u.volume_ml),
    collectedAt: u.collected_at,
    expiresAt: u.expires_at,
    ttiOverallStatus: u.tti_overall_status,
    reservedForRequestId: u.reserved_for_request_id,
    version: Number(u.version || 1),
  };
}

@Controller()
export class RequestsInventoryController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(InventoryFefoService) private readonly inventory: InventoryFefoService,
  ) {}

  @Get('requests')
  async listRequests(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const rows = await this.db.withSecurityContext(toDbSecurityContext(actor), (client) =>
      listRequestsByFacilityScope(client, {
        role: actor.role,
        facilityId: actor.facilityId,
        requesterUserId: actor.id,
      }),
    );
    return {
      requests: rows.map((r: Record<string, any>) => ({
        id: r.id,
        requestCode: r.request_code,
        hospitalFacilityId: r.hospital_facility_id,
        urgency: r.urgency,
        bloodType: r.blood_type,
        componentType: r.component_type,
        unitsRequested: Number(r.units_requested),
        unitsReserved: Number(r.units_reserved),
        unitsIssued: Number(r.units_issued),
        status: r.status,
        patientRefCode: r.patient_ref_code,
        neededBy: r.needed_by,
        progressPct: Math.min(100, Math.round(((Number(r.units_reserved) + Number(r.units_issued)) / Math.max(1, Number(r.units_requested))) * 100)),
      })),
    };
  }

  @Post('requests')
  async createRequest(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'requests:create');
    if (body.patientName || body.patient_name) {
      throw new BadRequestException('Privacy violation: patientName is forbidden. Supply anonymized patientRefCode only.');
    }
    const bt = String(body.bloodType || '');
    if (!['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].includes(bt)) {
      throw new BadRequestException('Valid bloodType is required.');
    }
    const urgency = ['CRITICAL', 'URGENT', 'ROUTINE'].includes(String(body.urgency || '')) ? String(body.urgency) : 'ROUTINE';
    const componentType = ['RBC', 'WHOLE_BLOOD', 'PLATELETS', 'PLASMA', 'CRYOPRECIPITATE'].includes(String(body.componentType || ''))
      ? String(body.componentType)
      : 'RBC';
    const unitsRequested = Math.max(1, Number(body.unitsRequested || 1));
    const patientRefCode = String(body.patientRefCode || `PT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`);
    const neededBy = body.neededBy || new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    const requestCode = `REQ-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      // Facility isolation: HOSPITAL_ADMIN/HOSPITAL_STAFF cannot create requests under another hospital
      let hospitalId = actor.facilityId;
      if (!hospitalId && (actor.role === 'SUPER_ADMIN' || actor.role === 'SYSTEM_ADMIN' || actor.role === 'ADMIN' || actor.role === 'REQUESTER')) {
        hospitalId = body.hospitalFacilityId || null;
      }
      if (!hospitalId) {
        const h = await client.query("SELECT id FROM facilities WHERE facility_type = 'HOSPITAL' AND deleted_at IS NULL LIMIT 1");
        hospitalId = h.rows[0]?.id;
      }
      const bb = await client.query("SELECT id FROM facilities WHERE facility_type = 'BLOOD_BANK' AND deleted_at IS NULL LIMIT 1");

      const ins = await client.query(
        `INSERT INTO blood_requests (
           request_code, hospital_facility_id, blood_bank_facility_id, urgency, blood_type,
           component_type, units_requested, status, patient_ref_code, ward_label, needed_by,
           created_by, requester_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', $8, $9, $10, $11, $12)
         RETURNING id, request_code AS "requestCode", hospital_facility_id AS "hospitalFacilityId",
                   urgency, blood_type AS "bloodType", component_type AS "componentType",
                   units_requested AS "unitsRequested", units_reserved AS "unitsReserved",
                   units_issued AS "unitsIssued", status, patient_ref_code AS "patientRefCode", needed_by AS "neededBy"`,
        [
          requestCode,
          hospitalId,
          bb.rows[0]?.id || null,
          urgency,
          bt,
          componentType,
          unitsRequested,
          patientRefCode,
          body.wardLabel || null,
          neededBy,
          actor.id,
          actor.role === 'REQUESTER' ? actor.id : null,
        ],
      );
      const created = ins.rows[0];
      if (urgency === 'CRITICAL') {
        await client.query(
          `INSERT INTO system_alerts (alert_key, level, status, category, facility_id, resource_type, resource_id, title, title_am, message, message_am)
           VALUES ($1, 'CRITICAL', 'PENDING', 'EMERGENCY_REQUEST', $2, 'blood_requests', $3, $4, $5, $6, $7)
           ON CONFLICT (alert_key) DO NOTHING`,
          [
            `critical-req-${created.id}`,
            hospitalId,
            created.id,
            `Critical ${bt} ${componentType} Request`,
            `አስቸኳይ የ${bt} ${componentType} ጥያቄ`,
            `${unitsRequested} unit(s) needed urgently (Ref: ${patientRefCode}).`,
            `${unitsRequested} ከረጢት በአስቸኳይ ያስፈልጋል (መለያ፡ ${patientRefCode})።`,
          ],
        );
      }
      await this.auth.emitNotification(
        {
          recipientRole: 'BLOOD_BANK_ADMIN',
          kind: 'BLOOD_REQUEST',
          title: `${urgency} Blood Request (${bt})`,
          titleAm: `${urgency} የደም ጥያቄ (${bt})`,
          body: `${unitsRequested} ${componentType} unit(s) requested (Ref: ${patientRefCode}).`,
          bodyAm: `${unitsRequested} ${componentType} ከረጢት ተጠይቋል (መለያ፡ ${patientRefCode})።`,
        },
        client,
      );
      await this.auth.logAudit(actor, 'REQUEST_CREATED', 'blood_requests', created.id, { urgency, bloodType: bt }, client);
      this.events.broadcast('request.updated', { action: 'created', requestId: created.id, urgency, bloodType: bt });
      return { request: created };
    });
  }

  @Post('requests/:id/match')
  @HttpCode(200)
  async matchAndReserve(@Req() req: Request, @Param('id') id: string, @Body() body: { reserveOne?: boolean } = {}) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'requests:match');

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const rRes = await client.query('SELECT * FROM blood_requests WHERE id = $1 FOR UPDATE', [id]);
      if (rRes.rowCount === 0) throw new NotFoundException('Blood request not found');
      const r = rRes.rows[0];
      // SEC-04: Facility-scoped roles may only match requests belonging to their facility or assigned blood bank.
      if (!this.auth.isNationalScopeRole(actor.role)) {
        const allowed = this.auth.getAllowedFacilityIds(actor) || [];
        const ownsHospital = r.hospital_facility_id && allowed.includes(String(r.hospital_facility_id));
        const ownsBloodBank = r.blood_bank_facility_id && allowed.includes(String(r.blood_bank_facility_id));
        if (!ownsHospital && !ownsBloodBank) {
          throw new NotFoundException('Blood request not found');
        }
      }

      const compatRes = await client.query(
        `SELECT donor_blood_type FROM blood_compatibility
         WHERE recipient_blood_type = $1 AND component_type = $2 AND is_compatible = TRUE
         ORDER BY priority_rank ASC`,
        [r.blood_type, r.component_type],
      );
      const compatTypes = compatRes.rows.map((x) => x.donor_blood_type);

      const unitsRes = await client.query(
        `SELECT * FROM blood_units
         WHERE blood_type = ANY($1) AND component_type = $2
           AND status = 'AVAILABLE' AND tti_overall_status = 'NEGATIVE' AND expires_at > NOW()
         ORDER BY expires_at ASC`,
        [compatTypes.length ? compatTypes : [r.blood_type], r.component_type],
      );

      let reservedUnit = null;
      if (body.reserveOne && Number(r.units_reserved) + Number(r.units_issued) < Number(r.units_requested)) {
        reservedUnit = await reserveFefoUnitTx(client, {
          requestId: r.id,
          bloodType: r.blood_type,
          componentType: r.component_type,
          actorUserId: actor.id,
        });
      }

      const donorsRes = await client.query(
        `SELECT user_id, donor_code, verified_blood_type, home_area_type, last_notification_at
         FROM donor_profiles
         WHERE verified_blood_type = ANY($1) AND blood_type_verified = TRUE
           AND deferral_status = 'ELIGIBLE' AND anonymised_at IS NULL
           AND ($2 = 'CRITICAL' OR last_notification_at IS NULL OR last_notification_at < NOW() - INTERVAL '72 hours')
         LIMIT 100`,
        [compatTypes.length ? compatTypes : [r.blood_type], r.urgency],
      );

      if (reservedUnit) {
        this.events.broadcast('inventory.updated', { action: 'reserved', unitId: reservedUnit.id, requestId: r.id });
        this.events.broadcast('request.updated', { action: 'matched', requestId: r.id });
      }
      return {
        requestId: r.id,
        compatibleDonorTypes: compatTypes,
        antiFatigueBypassed: r.urgency === 'CRITICAL',
        fefoAvailableUnits: unitsRes.rows.map(mapUnit),
        reservedUnit: reservedUnit ? { id: reservedUnit.id, unitCode: reservedUnit.unit_code } : null,
        matchedDonorCount: donorsRes.rowCount ?? 0,
        matchedDonors: donorsRes.rows,
      };
    });
  }

  @Get('inventory/units')
  async listUnits(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'inventory:read');
    // SEC-04: Scope inventory reads to actor's facility unless national role.
    const scopedFacility = this.auth.resolveScopedFacilityParam(actor, null);
    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `SELECT * FROM blood_units
       WHERE ($1::uuid IS NULL OR facility_id = $1)
       ORDER BY expires_at ASC LIMIT 300`,
      [scopedFacility],
    );
    return { units: res.rows.map(mapUnit) };
  }

  @Post('inventory/units')
  async collectUnit(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'inventory:collect');
    const bt = String(body.bloodType || '');
    if (!['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].includes(bt)) {
      throw new BadRequestException('Valid bloodType is required.');
    }
    const componentType = ['RBC', 'WHOLE_BLOOD', 'PLATELETS', 'PLASMA', 'CRYOPRECIPITATE'].includes(String(body.componentType || ''))
      ? String(body.componentType)
      : 'RBC';
    const collectedAt = body.collectedAt || new Date().toISOString();
    const defaultShelfDays = componentType === 'PLATELETS' ? 5 : 42;
    const expiresAt = body.expiresAt || new Date(new Date(collectedAt).getTime() + defaultShelfDays * 86400 * 1000).toISOString();
    const unitCode = String(body.unitCode || `UNIT-ET-${crypto.randomBytes(3).toString('hex').toUpperCase()}`);

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      let facilityId = body.facilityId || actor.facilityId;
      if (!facilityId) {
        const f = await client.query("SELECT id FROM facilities WHERE facility_type = 'BLOOD_BANK' LIMIT 1");
        facilityId = f.rows[0]?.id;
      }
      const ins = await client.query(
        `INSERT INTO blood_units (unit_code, donor_id, facility_id, blood_type, component_type, status, volume_ml, collected_at, expires_at, tti_overall_status)
         VALUES ($1, $2, $3, $4, $5, 'QUARANTINE', $6, $7, $8, 'PENDING')
         RETURNING *`,
        [unitCode, body.donorId || null, facilityId, bt, componentType, Number(body.volumeMl || 450), collectedAt, expiresAt],
      );
      await client.query(
        `INSERT INTO unit_status_history (unit_id, from_status, to_status, actor_user_id, reason)
         VALUES ($1, 'COLLECTED', 'QUARANTINE', $2, 'Initial quarantine pending TTI panel')`,
        [ins.rows[0].id, actor.id],
      );
      await this.auth.logAudit(actor, 'UNIT_COLLECTED', 'blood_units', ins.rows[0].id, { unitCode, bloodType: bt }, client);
      this.events.broadcast('inventory.updated', { action: 'collected', unitId: ins.rows[0].id, bloodType: bt });
      return { unit: mapUnit(ins.rows[0]) };
    });
  }

  @Post('inventory/units/:id/transition')
  @HttpCode(200)
  async transitionUnit(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { targetStatus: string; reason?: string; requestId?: string },
  ) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'inventory:transition');

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const uRes = await client.query('SELECT * FROM blood_units WHERE id = $1 FOR UPDATE', [id]);
      if (uRes.rowCount === 0) throw new NotFoundException('Unit not found');
      const cur = uRes.rows[0];
      // SEC-04: Prevent cross-facility unit transitions.
      this.auth.assertFacilityAccess(actor, cur.facility_id);
      const domainUnit = mapUnit(cur);
      const result = this.inventory.transitionUnit(domainUnit, body.targetStatus, {
        actorUserId: actor.id,
        reason: body.reason || null,
        requestId: body.requestId || null,
      });

      const upd = await client.query(
        `UPDATE blood_units
         SET status = $1, reserved_for_request_id = COALESCE($2, reserved_for_request_id),
             discarded_reason = $3, issued_at = CASE WHEN $1 = 'ISSUED' THEN NOW() ELSE issued_at END,
             version = version + 1
         WHERE id = $4
         RETURNING *`,
        [result.unit.status, body.requestId || null, body.targetStatus === 'DISCARDED' ? body.reason || 'Manual discard' : cur.discarded_reason, id],
      );
      await client.query(
        `INSERT INTO unit_status_history (unit_id, from_status, to_status, actor_user_id, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, cur.status, result.unit.status, actor.id, body.reason || null],
      );
      await this.auth.logAudit(actor, 'UNIT_TRANSITION', 'blood_units', id, { from: cur.status, to: result.unit.status }, client);
      this.events.broadcast('inventory.updated', { action: 'transition', unitId: id, status: result.unit.status });
      return { unit: mapUnit(upd.rows[0]), historyEntry: result.historyEntry };
    });
  }

  @Post('inventory/units/:id/tti')
  @HttpCode(200)
  async recordTti(@Req() req: Request, @Param('id') id: string, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'inventory:tti');

    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const uRes = await client.query('SELECT * FROM blood_units WHERE id = $1 FOR UPDATE', [id]);
      if (uRes.rowCount === 0) throw new NotFoundException('Unit not found');
      const cur = uRes.rows[0];
      // SEC-04: Prevent cross-facility TTI tampering.
      this.auth.assertFacilityAccess(actor, cur.facility_id);
      const rawPanel = (body.panel && typeof body.panel === 'object') ? body.panel : body;
      const panel = {
        hiv: String(rawPanel.hiv || 'NEGATIVE').toUpperCase(),
        hbv: String(rawPanel.hbv || 'NEGATIVE').toUpperCase(),
        hcv: String(rawPanel.hcv || 'NEGATIVE').toUpperCase(),
        syphilis: String(rawPanel.syphilis || 'NEGATIVE').toUpperCase(),
      };
      const result = this.inventory.recordTtiResults(mapUnit(cur), panel, { actorUserId: actor.id });
      const overallStatus = (result.unit as Record<string, any>).ttiOverallStatus;

      const upd = await client.query(
        `UPDATE blood_units
         SET status = $1, tti_overall_status = $2,
             tti_hiv = $3, tti_hbv = $4, tti_hcv = $5, tti_syphilis = $6,
             tti_tested_by = $7, tti_tested_at = NOW(),
             counseling_notified_at = CASE WHEN $8 THEN NOW() ELSE counseling_notified_at END,
             version = version + 1
         WHERE id = $9
         RETURNING *`,
        [
          result.unit.status,
          overallStatus,
          panel.hiv,
          panel.hbv,
          panel.hcv,
          panel.syphilis,
          actor.id,
          Boolean(result.privateCounselingRequired),
          id,
        ],
      );
      await client.query(
        `INSERT INTO unit_status_history (unit_id, from_status, to_status, actor_user_id, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, cur.status, result.unit.status, actor.id, 'TTI lab panel completed'],
      );
      let counselingNotification = null;
      if (result.privateCounselingRequired && cur.donor_id) {
        const am = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'am');
        const en = renderPrivacySafeNotification('PRIVATE_COUNSELING_INVITE', 'en');
        counselingNotification = am;
        await this.auth.emitNotification(
          {
            recipientUserId: cur.donor_id,
            kind: 'PRIVATE_COUNSELING',
            title: en.title,
            titleAm: am.title,
            body: en.body,
            bodyAm: am.body,
          },
          client,
        );
      }
      await this.auth.logAudit(actor, 'UNIT_TTI_RECORDED', 'blood_units', id, { status: result.unit.status }, client);
      this.events.broadcast('inventory.updated', { action: 'tti', unitId: id, status: result.unit.status });
      return { unit: mapUnit(upd.rows[0]), privateCounselingRequired: result.privateCounselingRequired, counselingNotification };
    });
  }

  @Get('inventory/alerts/expiring')
  async expiringAlerts(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'inventory:read');
    // SEC-04: Scope expiry alerts to actor's facility unless national role.
    const scopedFacility = this.auth.resolveScopedFacilityParam(actor, null);
    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `SELECT id, unit_code AS "unitCode", blood_type AS "bloodType", component_type AS "componentType",
              expires_at AS "expiresAt",
              CASE WHEN component_type = 'PLATELETS' AND expires_at <= NOW() + INTERVAL '1 day' THEN 'CRITICAL_1D'
                   ELSE 'WARNING_3D' END AS "alertLevel"
       FROM blood_units
       WHERE status = 'AVAILABLE'
         AND ($1::uuid IS NULL OR facility_id = $1)
         AND (
           (component_type = 'PLATELETS' AND expires_at <= NOW() + INTERVAL '1 day')
           OR (component_type IN ('RBC', 'WHOLE_BLOOD') AND expires_at <= NOW() + INTERVAL '3 days')
         )
       ORDER BY expires_at ASC`,
      [scopedFacility],
    );
    return { alerts: res.rows };
  }
}
