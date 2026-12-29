import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { BLOOD_TYPES } from '../core/compatibility.mjs';
import { PAYMENT_STATUS, PaymentService } from '../core/payments.mjs';
import { isSuperAdminRole } from '../core/auth-and-security.mjs';
import { DatabaseService, toDbSecurityContext } from '../infrastructure/database.service.js';
import { AuthGuardService, toCsv } from '../infrastructure/auth-guard.service.js';
import { sha256Hex } from '../core/auth-and-security.mjs';
import { EventsService } from '../infrastructure/events.service.js';
import { insertPaymentIdempotent } from '../infrastructure/pg-repositories.mjs';
import { InitiatePaymentDto, UpdateAlertStatusDto } from '../dto/security.dto.js';

const RARE_BLOOD_TYPES = ['O-', 'AB-', 'B-'];

// SEC-05: Strict payment state transitions allowed via external webhook (never regresses terminal states).
const ALLOWED_WEBHOOK_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['PROCESSING', 'SUCCESS', 'FAILED', 'CANCELLED'],
  PROCESSING: ['SUCCESS', 'FAILED', 'CANCELLED'],
  SUCCESS: [],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: [],
};

@Controller()
export class OpsController {
  private readonly payments = new PaymentService();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  // =========================================================================
  // REAL-TIME SSE STREAM (Authenticated)
  // =========================================================================
  @Post('events/ticket')
  @HttpCode(200)
  async issueEventsTicket(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    return this.events.issueTicket(actor.id);
  }

  @Get('events/stream')
  async streamEvents(@Req() req: Request, @Res() res: Response, @Query('ticket') ticket?: string) {
    // SEC-07: Accept Authorization Bearer header OR short-lived single-use opaque ?ticket= (never JWT in URL query string!).
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      await this.auth.authenticateToken(authHeader.slice(7));
    } else {
      const userId = this.events.consumeTicket(ticket);
      if (!userId) {
        throw new UnauthorizedException('Valid Authorization header or single-use SSE ticket required');
      }
      const uRes = await this.db.query('SELECT id, is_active, deleted_at FROM users WHERE id = $1', [userId]);
      if (uRes.rowCount === 0 || !uRes.rows[0].is_active || uRes.rows[0].deleted_at) {
        throw new UnauthorizedException('Account inactive');
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestampUtc: new Date().toISOString() })}\n\n`);
    this.events.addClient(res);

    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(ping);
        this.events.removeClient(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(ping);
      this.events.removeClient(res);
    });
  }

  // =========================================================================
  // NOTIFICATIONS (Persistent PostgreSQL)
  // =========================================================================
  private async listVisibleNotifications(actor: { id: string; role: string; facilityId: string | null }) {
    const superAdmin = isSuperAdminRole(actor.role);
    const res = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `SELECT id, recipient_user_id AS "recipientUserId", recipient_role AS "recipientRole", kind,
              title, title_am AS "titleAm", body, body_am AS "bodyAm",
              ($1::uuid = ANY(read_by_user_ids)) AS "isRead",
              privacy_verified AS "privacyVerified", created_at AS "sentAt"
       FROM app_notifications
       WHERE recipient_user_id = $1
          OR recipient_role = $2
          OR ($3 = TRUE AND recipient_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN'))
       ORDER BY created_at DESC
       LIMIT 100`,
      [actor.id, actor.role, superAdmin],
    );
    const unreadCount = res.rows.filter((n) => !n.isRead).length;
    return { notifications: res.rows, unreadCount };
  }

  @Get('notifications')
  async notifications(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    return this.listVisibleNotifications(actor);
  }

  @Get('notifications/me')
  async myNotifications(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    return this.listVisibleNotifications(actor);
  }

  @Patch('notifications/read-all')
  async markAllRead(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const upd = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `UPDATE app_notifications
       SET read_by_user_ids = array_append(read_by_user_ids, $1::uuid)
       WHERE NOT ($1::uuid = ANY(read_by_user_ids))
         AND (
           recipient_user_id = $1
           OR recipient_role = $2
           OR ($3 = TRUE AND recipient_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN'))
         )`,
      [actor.id, actor.role, isSuperAdminRole(actor.role)],
    );
    return { markedRead: upd.rowCount ?? 0 };
  }

  @Patch('notifications/:id/read')
  async markOneRead(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.auth.authenticateRequest(req);
    // SEC-11: Enforce recipient ownership/role scoping so arbitrary notification IDs cannot be marked read.
    const upd = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `UPDATE app_notifications
       SET read_by_user_ids = CASE WHEN $1::uuid = ANY(read_by_user_ids) THEN read_by_user_ids ELSE array_append(read_by_user_ids, $1::uuid) END
       WHERE id = $2
         AND (
           recipient_user_id = $1
           OR recipient_role = $3
           OR ($4 = TRUE AND recipient_role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN'))
         )`,
      [actor.id, id, actor.role, isSuperAdminRole(actor.role)],
    );
    if (upd.rowCount === 0) {
      throw new NotFoundException('Notification not found');
    }
    return { id, isRead: true };
  }

  // =========================================================================
  // ALERT CENTER & RARE BLOOD ALERTS
  // =========================================================================
  @Get('alerts')
  async listAlerts(@Req() req: Request, @Query('level') level?: string, @Query('status') status?: string) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'MEDICAL_STAFF']);
    const conds: string[] = [];
    const params: unknown[] = [];
    // SEC-04: Scope alerts to actor's assigned facility unless national role.
    const scopedFacility = this.auth.resolveScopedFacilityParam(actor, null);
    if (scopedFacility) {
      params.push(scopedFacility);
      conds.push(`facility_id = $${params.length}`);
    }
    if (level && level !== 'ALL') {
      params.push(level.toUpperCase());
      conds.push(`level = $${params.length}`);
    }
    if (status && status !== 'ALL') {
      params.push(status.toUpperCase());
      conds.push(`status = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT id, alert_key AS "alertKey", level, status, category, facility_id AS "facilityId",
              resource_type AS "resourceType", resource_id AS "resourceId", title, title_am AS "titleAm",
              message, message_am AS "messageAm", created_at AS "createdAt"
       FROM system_alerts
       ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
       ORDER BY created_at DESC LIMIT 200`,
      params,
    );
    return { alerts: res.rows };
  }

  @Patch('alerts/:id/status')
  async updateAlertStatus(@Req() req: Request, @Param('id') id: string, @Body() body: UpdateAlertStatusDto) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN']);
    const st = String(body.status || '').toUpperCase();
    if (!['PENDING', 'CONFIRMED', 'RESOLVED'].includes(st)) throw new BadRequestException('Invalid alert status');
    // SEC-04: Verify facility ownership before updating alert status.
    const existingRes = await this.db.query('SELECT facility_id FROM system_alerts WHERE id = $1', [id]);
    if (existingRes.rowCount === 0) throw new NotFoundException('Alert not found');
    this.auth.assertFacilityAccess(actor, existingRes.rows[0].facility_id);
    const upd = await this.db.query(
      `UPDATE system_alerts
       SET status = $1,
           confirmed_by = CASE WHEN $1 = 'CONFIRMED' THEN $2 ELSE confirmed_by END,
           confirmed_at = CASE WHEN $1 = 'CONFIRMED' THEN NOW() ELSE confirmed_at END,
           resolved_by = CASE WHEN $1 = 'RESOLVED' THEN $2 ELSE resolved_by END,
           resolved_at = CASE WHEN $1 = 'RESOLVED' THEN NOW() ELSE resolved_at END
       WHERE id = $3
       RETURNING id, status, updated_at AS "updatedAt"`,
      [st, actor.id, id],
    );
    if (upd.rowCount === 0) throw new NotFoundException('Alert not found');
    this.events.broadcast('alert.updated', { alertId: id, status: st });
    return { alert: upd.rows[0] };
  }

  @Get('alerts/rare-blood')
  async rareBloodAlerts(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const stockRes = await this.db.query('SELECT blood_type, cnt FROM get_public_stock_by_type()');
    const reqRes = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `SELECT blood_type, COUNT(*)::int AS cnt FROM blood_requests
       WHERE urgency = 'CRITICAL' AND status NOT IN ('FULFILLED', 'CANCELLED')
       GROUP BY blood_type`,
    );
    const stockMap = new Map(stockRes.rows.map((r) => [r.blood_type, Number(r.cnt)]));
    const reqMap = new Map(reqRes.rows.map((r) => [r.blood_type, Number(r.cnt)]));
    const alerts = RARE_BLOOD_TYPES.map((bt) => {
      const availableUnits = stockMap.get(bt) || 0;
      const criticalOpenRequests = reqMap.get(bt) || 0;
      if (availableUnits <= 1 || criticalOpenRequests > 0) {
        return { bloodType: bt, availableUnits, criticalOpenRequests, severity: criticalOpenRequests > 0 ? 'CRITICAL' : 'LOW_STOCK' };
      }
      return null;
    }).filter(Boolean);
    return { rareBloodAlerts: alerts };
  }

  // =========================================================================
  // PLUGGABLE PAYMENTS (Voluntary Support Only — Persistent Idempotency)
  // =========================================================================
  @Get('payments/providers')
  providers() {
    return { providers: this.payments.listProviders(), freeDonationPolicy: true };
  }

  @Post('payments/webhook')
  @HttpCode(200)
  async webhook(@Req() req: Request, @Body() body: Record<string, any>) {
    // SEC-05: Header-only HMAC signature (never accept body.signature).
    const signature = String(req.headers['x-bloodlink-signature'] || '');
    const eventIdHeader = String(req.headers['x-bloodlink-event-id'] || '').trim();
    const timestampHeader = String(req.headers['x-bloodlink-timestamp'] || '').trim();
    const txRef = String(body.txRef || '');
    const targetStatus = String(body.status || '');

    if (!signature) {
      throw new UnauthorizedException('Missing X-BloodLink-Signature header');
    }

    // SEC-05: Replay freshness check (±5 minutes window) when timestamp header is sent (required in production).
    let eventTimestampIso: string | null = null;
    if (timestampHeader) {
      const tsMs = Number(timestampHeader) || Date.parse(timestampHeader);
      if (!Number.isFinite(tsMs)) {
        throw new BadRequestException('Invalid X-BloodLink-Timestamp header');
      }
      const skewMs = Math.abs(Date.now() - tsMs);
      if (skewMs > 5 * 60 * 1000) {
        throw new UnauthorizedException('Stale or future-dated webhook timestamp rejected');
      }
      eventTimestampIso = new Date(tsMs).toISOString();
    } else if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
      throw new BadRequestException('X-BloodLink-Timestamp header is required in production');
    }

    return this.db.withTransaction(async (client) => {
      const pRes = await client.query('SELECT * FROM get_payment_for_webhook($1)', [txRef]);
      if (pRes.rowCount === 0) throw new NotFoundException('Payment not found');
      const p = pRes.rows[0];
      const valid = this.payments.verifyEventSignature({
        txRef: p.tx_ref,
        status: targetStatus,
        amountEtb: Number(p.amount_etb),
        signature,
      });
      if (!valid) {
        await this.auth.logAudit(null, 'PAYMENT_WEBHOOK_SIGNATURE_REJECTED', 'payments', p.id, {}, client);
        throw new UnauthorizedException('Invalid webhook signature');
      }
      if (!(Object.values(PAYMENT_STATUS) as string[]).includes(targetStatus)) {
        throw new BadRequestException('Invalid payment status');
      }

      // SEC-05: Persistent replay protection (event nonce AND signature uniqueness).
      const sigHash = sha256Hex(signature);
      const replayKey = eventIdHeader || sha256Hex(`${p.tx_ref}|${targetStatus}|${Number(p.amount_etb).toFixed(2)}|${signature}`);
      const dupSig = await client.query(
        'SELECT event_id FROM payment_webhook_events WHERE payment_id = $1 AND signature_hash = $2 LIMIT 1',
        [p.id, sigHash],
      );
      if ((dupSig.rowCount ?? 0) > 0) {
        await this.auth.logAudit(null, 'PAYMENT_WEBHOOK_REPLAY_REJECTED', 'payments', p.id, { replayKey, reason: 'duplicate_signature' }, client);
        throw new ConflictException('Duplicate webhook event rejected (replay protection)');
      }
      const replayIns = await client.query(
        `INSERT INTO payment_webhook_events (event_id, payment_id, tx_ref, target_status, signature_hash, event_timestamp)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [replayKey, p.id, p.tx_ref, targetStatus, sigHash, eventTimestampIso],
      );
      if (replayIns.rowCount === 0) {
        await this.auth.logAudit(null, 'PAYMENT_WEBHOOK_REPLAY_REJECTED', 'payments', p.id, { replayKey }, client);
        throw new ConflictException('Duplicate webhook event rejected (replay protection)');
      }

      // SEC-05: Strict payment state machine (terminal states like REFUNDED/SUCCESS can never regress).
      const allowedNext = ALLOWED_WEBHOOK_TRANSITIONS[String(p.status)] || [];
      if (!allowedNext.includes(targetStatus)) {
        await this.auth.logAudit(null, 'PAYMENT_WEBHOOK_INVALID_TRANSITION', 'payments', p.id, { from: p.status, to: targetStatus }, client);
        throw new ConflictException(`Invalid payment transition: ${p.status} -> ${targetStatus}`);
      }

      const upd = await client.query(
        'SELECT * FROM apply_webhook_payment_status($1, $2::payment_status, $3::payment_status, $4)',
        [p.id, p.status, targetStatus, signature],
      );
      if (p.user_id) {
        await this.auth.emitNotification(
          {
            recipientUserId: p.user_id,
            kind: 'PAYMENT_STATUS',
            title: `Payment ${targetStatus}`,
            titleAm: `የክፍያ ሁኔታ፡ ${targetStatus}`,
            body: `Transaction ${p.tx_ref} (${p.amount_etb} ETB) is now ${targetStatus}.`,
            bodyAm: `ግብይት ${p.tx_ref} (${p.amount_etb} ETB) ${targetStatus} ሆኗል።`,
          },
          client,
        );
      }
      this.events.broadcast('payment.updated', { paymentId: p.id, status: targetStatus });
      return { payment: upd.rows[0] };
    });
  }

  @Get('payments')
  async listPayments(@Req() req: Request) {
    const actor = await this.auth.authenticateRequest(req);
    const isAdmin = isSuperAdminRole(actor.role) || actor.role === 'ADMIN';
    const ctx = toDbSecurityContext(actor);
    const res = isAdmin
      ? await this.db.queryWithContext(ctx, 'SELECT * FROM payments ORDER BY created_at DESC LIMIT 200')
      : await this.db.queryWithContext(ctx, 'SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [actor.id]);
    return { payments: res.rows };
  }

  @Post('payments/initiate')
  async initiatePayment(@Req() req: Request, @Body() body: InitiatePaymentDto) {
    const actor = await this.auth.authenticateRequest(req);
    this.payments.assertNoSensitivePayload(body);
    const amountEtb = Number(body.amountEtb || 0);
    if (!Number.isFinite(amountEtb) || amountEtb <= 0) throw new BadRequestException('Valid positive amountEtb is required.');
    const provider = String(body.provider || 'TELEBIRR').toUpperCase();
    const purpose = String(body.purpose || 'CAMPAIGN_SUPPORT').toUpperCase();
    if (!['CAMPAIGN_SUPPORT', 'OPERATIONAL_SERVICE', 'EQUIPMENT_SPONSORSHIP'].includes(purpose)) {
      throw new BadRequestException('Invalid payment purpose.');
    }
    // SEC-21: Validate referenced facility exists and is active when caller has no bound facility
    const targetFacilityId = actor.facilityId || (body.facilityId ? String(body.facilityId).trim() : null);
    if (!actor.facilityId && targetFacilityId) {
      const facRes = await this.db.query(
        'SELECT id FROM facilities WHERE id = $1 AND deleted_at IS NULL AND is_active = TRUE LIMIT 1',
        [targetFacilityId],
      );
      if (facRes.rowCount === 0) {
        throw new BadRequestException('Referenced facility does not exist or is inactive.');
      }
    }
    const idempotencyKey = String(req.headers['idempotency-key'] || body.idempotencyKey || crypto.randomUUID());
    const isSandbox = String(process.env.PAYMENT_MODE || 'sandbox').toLowerCase() !== 'live';
    const initiated = this.payments.initiatePayment({
      provider,
      amountEtb,
      purpose,
      idempotencyKey,
      userId: actor.id,
      facilityId: (targetFacilityId || undefined) as any,
      description: String(body.description || 'Voluntary support'),
      rawPayload: body,
    });
    const txRef = initiated.txRef;

    const result = await this.db.withSecurityContext(toDbSecurityContext(actor), (client) =>
      insertPaymentIdempotent(client, {
        txRef,
        idempotencyKey,
        userId: actor.id,
        facilityId: targetFacilityId || null,
        provider,
        purpose,
        amountEtb,
        currency: 'ETB',
        status: 'PENDING',
        gatewayReference: initiated.gatewayReference,
        isSandbox,
        description: String(body.description || 'Voluntary support'),
      }),
    );
    return { ...result, freeDonationNotice: 'Blood donation is always free and voluntary.' };
  }

  @Post('payments/:id/sandbox-verify')
  @HttpCode(200)
  async sandboxVerify(@Req() req: Request, @Param('id') id: string, @Body() body: { outcome?: string }) {
    if (String(process.env.PAYMENT_MODE || 'sandbox').toLowerCase() === 'live') {
      throw new ForbiddenException('Sandbox verification is disabled in live payment mode.');
    }
    const actor = await this.auth.authenticateRequest(req);
    const outcome = body.outcome === 'FAILED' ? 'FAILED' : 'SUCCESS';
    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const pRes = await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [id]);
      if (pRes.rowCount === 0) throw new NotFoundException('Payment not found');
      const p = pRes.rows[0];
      if (p.user_id !== actor.id && !isSuperAdminRole(actor.role) && actor.role !== 'ADMIN') {
        throw new ForbiddenException('Forbidden');
      }
      const sig = this.payments.signEvent({ txRef: p.tx_ref, status: outcome, amountEtb: Number(p.amount_etb) });
      const upd = await client.query(
        'UPDATE payments SET status = $1, server_signature = $2 WHERE id = $3 RETURNING *',
        [outcome, sig, id],
      );
      this.events.broadcast('payment.updated', { paymentId: id, status: outcome });
      return { payment: upd.rows[0] };
    });
  }

  @Post('payments/:id/refund')
  @HttpCode(200)
  async refundPayment(@Req() req: Request, @Param('id') id: string, @Body() body: { reason?: string }) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    return this.db.withSecurityContext(toDbSecurityContext(actor), async (client) => {
      const pRes = await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [id]);
      if (pRes.rowCount === 0) throw new NotFoundException('Payment not found');
      if (pRes.rows[0].status !== 'SUCCESS') throw new BadRequestException('Only SUCCESS payments can be refunded.');
      const upd = await client.query(
        `UPDATE payments SET status = 'REFUNDED', refund_reason = $1, refunded_by = $2, refunded_at = NOW()
         WHERE id = $3 RETURNING *`,
        [body.reason || 'Administrative refund', actor.id, id],
      );
      await this.auth.logAudit(actor, 'PAYMENT_REFUNDED', 'payments', id, { reason: body.reason || null }, client);
      this.events.broadcast('payment.updated', { paymentId: id, status: 'REFUNDED' });
      return { payment: upd.rows[0] };
    });
  }

  @Get('payments/:id/receipt')
  async paymentReceipt(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.auth.authenticateRequest(req);
    const pRes = await this.db.queryWithContext(toDbSecurityContext(actor), 'SELECT * FROM payments WHERE id = $1', [id]);
    if (pRes.rowCount === 0) throw new NotFoundException('Payment not found');
    const p = pRes.rows[0];
    if (p.user_id !== actor.id && !isSuperAdminRole(actor.role) && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Forbidden');
    }
    return {
      receipt: {
        txRef: p.tx_ref,
        provider: p.provider,
        purpose: p.purpose,
        amountEtb: Number(p.amount_etb),
        currency: p.currency,
        status: p.status,
        isSandbox: p.is_sandbox,
        issuedAtUtc: new Date().toISOString(),
        disclaimer: 'Blood donation is always free and voluntary. This receipt covers approved support/service only.',
      },
    };
  }

  // =========================================================================
  // ANALYTICS (Live PostgreSQL — 5 Dimensions)
  // =========================================================================
  @Get('analytics/summary')
  async analyticsSummary(@Req() req: Request, @Query('facilityId') facilityId?: string) {
    const actor = await this.auth.authenticateRequest(req);
    // SEC-04: Restrict operational/financial analytics to management roles & enforce facility scope.
    this.auth.requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'MEDICAL_STAFF']);
    const fac = this.auth.resolveScopedFacilityParam(actor, facilityId);
    const ctx = toDbSecurityContext(actor);
    const [countsRes, stockRes, urgencyRes, payRes] = await Promise.all([
      this.db.queryWithContext(
        ctx,
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE deleted_at IS NULL) AS "totalUsers",
           (SELECT COUNT(*)::int FROM donor_profiles WHERE deferral_status = 'ELIGIBLE' AND anonymised_at IS NULL) AS "activeDonors",
           (SELECT COUNT(*)::int FROM facilities WHERE deleted_at IS NULL) AS "totalFacilities",
           (SELECT COUNT(*)::int FROM blood_requests WHERE status NOT IN ('FULFILLED','CANCELLED') AND ($1::uuid IS NULL OR hospital_facility_id = $1)) AS "openRequests",
           (SELECT COUNT(*)::int FROM blood_units WHERE status = 'AVAILABLE' AND tti_overall_status = 'NEGATIVE' AND expires_at > NOW() AND ($1::uuid IS NULL OR facility_id = $1)) AS "availableUnits",
           (SELECT COUNT(*)::int FROM blood_units WHERE status = 'QUARANTINE' AND ($1::uuid IS NULL OR facility_id = $1)) AS "quarantineUnits",
           (SELECT COUNT(*)::int FROM contact_messages WHERE status = 'OPEN') AS "openContactMessages"`,
        [fac],
      ),
      this.db.queryWithContext(
        ctx,
        `SELECT blood_type, status, COUNT(*)::int AS cnt FROM blood_units
         WHERE ($1::uuid IS NULL OR facility_id = $1)
         GROUP BY blood_type, status`,
        [fac],
      ),
      this.db.queryWithContext(
        ctx,
        `SELECT urgency, status, COUNT(*)::int AS cnt FROM blood_requests
         WHERE ($1::uuid IS NULL OR hospital_facility_id = $1)
         GROUP BY urgency, status`,
        [fac],
      ),
      this.db.queryWithContext(
        ctx,
        `SELECT status, COUNT(*)::int AS cnt, COALESCE(SUM(amount_etb), 0)::numeric AS total
         FROM payments WHERE ($1::uuid IS NULL OR facility_id = $1) GROUP BY status`,
        [fac],
      ),
    ]);

    const stockByType: Record<string, number> = Object.fromEntries(BLOOD_TYPES.map((bt) => [bt, 0]));
    for (const r of stockRes.rows) {
      if (r.status === 'AVAILABLE') stockByType[r.blood_type] = (stockByType[r.blood_type] || 0) + Number(r.cnt);
    }
    const requestsByUrgency = { CRITICAL: 0, URGENT: 0, ROUTINE: 0 } as Record<string, number>;
    const requestsByStatus = { OPEN: 0, PARTIALLY_FULFILLED: 0, FULFILLED: 0, CANCELLED: 0, EXPIRED: 0 } as Record<string, number>;
    for (const r of urgencyRes.rows) {
      requestsByUrgency[r.urgency] = (requestsByUrgency[r.urgency] || 0) + Number(r.cnt);
      requestsByStatus[r.status] = (requestsByStatus[r.status] || 0) + Number(r.cnt);
    }
    const paymentCounts: Record<string, number> = { SUCCESS: 0, PENDING: 0, PROCESSING: 0, FAILED: 0, CANCELLED: 0, REFUNDED: 0 };
    let totalRevenueEtb = 0;
    for (const r of payRes.rows) {
      paymentCounts[r.status] = Number(r.cnt);
      if (r.status === 'SUCCESS') totalRevenueEtb = Number(r.total);
    }

    return {
      ...countsRes.rows[0],
      stockByType,
      requestsByUrgency,
      requestsByStatus,
      lowStockTypes: BLOOD_TYPES.filter((bt) => (stockByType[bt] || 0) <= 1),
      financialAnalytics: { counts: paymentCounts, totalRevenueEtb },
    };
  }

  // =========================================================================
  // REPORTS & PDPP-SAFE CSV EXPORT (Facility-scoped, NO patientName or raw TTI)
  // =========================================================================
  @Get('reports/summary')
  async reportsSummary(@Req() req: Request, @Query('facilityId') facilityId?: string) {
    const actor = await this.auth.authenticateRequest(req);
    // SEC-22: Restrict operational reports to authorized staff/admin roles and enforce facility scope.
    this.auth.requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF']);
    const scopedFacility = this.auth.resolveScopedFacilityParam(actor, facilityId);
    const reqRes = await this.db.queryWithContext(
      toDbSecurityContext(actor),
      `SELECT request_code, hospital_facility_id, urgency, blood_type, component_type,
              units_requested, units_reserved, units_issued, status, patient_ref_code, needed_by
       FROM blood_requests
       WHERE ($1::uuid IS NULL OR hospital_facility_id = $1)
       ORDER BY needed_by DESC LIMIT 200`,
      [scopedFacility],
    );
    return {
      facilityScope: scopedFacility,
      privacyRule: 'PDPP Proc. 1321/2024: No patientName or raw TTI values included.',
      requests: reqRes.rows,
    };
  }

  @Get('reports/export')
  async exportReport(
    @Req() req: Request,
    @Res() res: Response,
    @Query('type') type = 'requests',
    @Query('facilityId') facilityId?: string,
  ) {
    const actor = await this.auth.authenticateRequest(req);
    // SEC-22: Restrict CSV exports to authorized staff/admin roles and enforce facility scope.
    this.auth.requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF']);
    const scopedFacility = this.auth.resolveScopedFacilityParam(actor, facilityId);

    const ctx = toDbSecurityContext(actor);
    let csv = '';
    if (type === 'inventory') {
      const r = await this.db.queryWithContext(
        ctx,
        `SELECT unit_code, blood_type, component_type, status, volume_ml, expires_at
         FROM blood_units
         WHERE ($1::uuid IS NULL OR facility_id = $1)
         ORDER BY expires_at ASC`,
        [scopedFacility],
      );
      csv = toCsv(['unit_code', 'blood_type', 'component_type', 'status', 'volume_ml', 'expires_at'], r.rows);
    } else if (type === 'payments') {
      this.auth.requireAnyRole(actor, ['ADMIN']);
      const r = await this.db.queryWithContext(
        ctx,
        'SELECT tx_ref, provider, purpose, amount_etb, currency, status, is_sandbox, created_at FROM payments ORDER BY created_at DESC',
      );
      csv = toCsv(['tx_ref', 'provider', 'purpose', 'amount_etb', 'currency', 'status', 'is_sandbox', 'created_at'], r.rows);
    } else if (type === 'audit') {
      this.auth.requireAnyRole(actor, ['ADMIN']);
      const r = await this.db.query(
        'SELECT created_at, actor_role, action, resource_type, resource_id FROM audit_logs ORDER BY created_at DESC LIMIT 500',
      );
      csv = toCsv(['created_at', 'actor_role', 'action', 'resource_type', 'resource_id'], r.rows);
    } else {
      const r = await this.db.queryWithContext(
        ctx,
        `SELECT request_code, urgency, blood_type, component_type, units_requested, units_reserved, units_issued, status, patient_ref_code, needed_by
         FROM blood_requests
         WHERE ($1::uuid IS NULL OR hospital_facility_id = $1)
         ORDER BY needed_by DESC`,
        [scopedFacility],
      );
      csv = toCsv(
        ['request_code', 'urgency', 'blood_type', 'component_type', 'units_requested', 'units_reserved', 'units_issued', 'status', 'patient_ref_code', 'needed_by'],
        r.rows,
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bloodlink-${type}.csv"`);
    res.send(csv);
  }
}
