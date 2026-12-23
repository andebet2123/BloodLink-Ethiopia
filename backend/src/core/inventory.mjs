/**
 * BloodLink Ethiopia — Inventory FEFO & Unit Lifecycle Service
 * Enforces: COLLECTED -> QUARANTINE -> AVAILABLE -> RESERVED -> ISSUED | DISCARDED | EXPIRED
 * Safety Gate: Units CANNOT enter AVAILABLE/RESERVED/ISSUED without TTI overall NEGATIVE.
 * Expiry Alerts: 3 days for RBC/WHOLE_BLOOD, 1 day for PLATELETS (configurable).
 */

import { DEFAULT_ELIGIBILITY_RULES } from './eligibility.mjs';

export const UNIT_STATUS = Object.freeze({
  COLLECTED: 'COLLECTED',
  QUARANTINE: 'QUARANTINE',
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  ISSUED: 'ISSUED',
  DISCARDED: 'DISCARDED',
  EXPIRED: 'EXPIRED',
});

export const ALLOWED_UNIT_TRANSITIONS = Object.freeze({
  COLLECTED: ['QUARANTINE', 'DISCARDED'],
  QUARANTINE: ['AVAILABLE', 'DISCARDED', 'EXPIRED'],
  AVAILABLE: ['RESERVED', 'DISCARDED', 'EXPIRED'],
  RESERVED: ['ISSUED', 'AVAILABLE', 'DISCARDED', 'EXPIRED'],
  ISSUED: [],
  DISCARDED: [],
  EXPIRED: [],
});

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRequestProgress(request) {
  const fulfilled = (request.unitsReserved || 0) + (request.unitsIssued || 0);
  const progressPercent = request.unitsRequested > 0
    ? Math.min(100, Number(((fulfilled / request.unitsRequested) * 100).toFixed(1)))
    : 0;
  let status = request.status;
  if (status !== 'CANCELLED' && status !== 'EXPIRED') {
    if ((request.unitsIssued || 0) >= request.unitsRequested) status = 'FULFILLED';
    else if (fulfilled > 0) status = 'PARTIALLY_FULFILLED';
    else status = 'OPEN';
  }
  return {
    ...request,
    progressPercent,
    status,
  };
}

export class InventoryFefoService {
  constructor(rules = DEFAULT_ELIGIBILITY_RULES) {
    this.rules = { ...DEFAULT_ELIGIBILITY_RULES, ...rules };
  }

  /**
   * Sort available units strictly by earliest expiry date (FEFO).
   */
  listAvailableFefo(units, { bloodType, componentType } = {}, now = new Date()) {
    return units
      .filter((u) => {
        if (u.status !== UNIT_STATUS.AVAILABLE) return false;
        if (u.ttiOverallStatus !== 'NEGATIVE') return false;
        if (new Date(u.expiresAt).getTime() <= now.getTime()) return false;
        if (bloodType && u.bloodType !== bloodType) return false;
        if (componentType && u.componentType !== componentType) return false;
        return true;
      })
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
  }

  /**
   * Enforce strict lifecycle state machine + TTI release gate.
   * @param {Record<string, any>} unit
   * @param {string} targetStatus
   * @param {{ actorUserId?: string | null, reason?: string | null, requestId?: string | null, now?: Date }} [options]
   */
  transitionUnit(unit, targetStatus, { actorUserId = null, reason = null, requestId = null, now = new Date() } = {}) {
    const allowed = ALLOWED_UNIT_TRANSITIONS[unit.status] || [];
    if (!allowed.includes(targetStatus)) {
      throw new Error(`Invalid unit transition: ${unit.status} -> ${targetStatus}`);
    }
    if (['AVAILABLE', 'RESERVED', 'ISSUED'].includes(targetStatus) && unit.ttiOverallStatus !== 'NEGATIVE') {
      throw new Error(`TTI safety gate blocked transition to ${targetStatus}: status is ${unit.ttiOverallStatus}`);
    }
    if (targetStatus === 'RESERVED' && !requestId) {
      throw new Error('requestId is required when reserving a blood unit');
    }
    if (targetStatus === 'DISCARDED' && !reason) {
      throw new Error('reason is required when discarding a blood unit');
    }

    const updated = {
      ...unit,
      status: targetStatus,
      reservedForRequestId: targetStatus === 'RESERVED' ? requestId : targetStatus === 'AVAILABLE' ? null : unit.reservedForRequestId,
      issuedAt: targetStatus === 'ISSUED' ? now.toISOString() : unit.issuedAt,
      discardedReason: targetStatus === 'DISCARDED' ? reason : unit.discardedReason,
      version: (unit.version || 1) + 1,
      updatedAt: now.toISOString(),
    };

    const historyEntry = {
      unitId: unit.id,
      fromStatus: unit.status,
      toStatus: targetStatus,
      actorUserId,
      reason,
      createdAt: now.toISOString(),
    };

    return { unit: updated, historyEntry };
  }

  /**
   * Record Lab TTI panel. If any marker is REACTIVE or INDETERMINATE:
   *  - Auto-discards the unit
   *  - Triggers privacy-safe counseling notification (never reveals marker/result in message!)
   * @param {Record<string, any>} unit
   * @param {Record<string, any>} panel
   * @param {{ actorUserId?: string | null, now?: Date }} [options]
   */
  recordTtiResults(unit, panel, { actorUserId = null, now = new Date() } = {}) {
    const markers = [panel.hiv, panel.hbv, panel.hcv, panel.syphilis];
    if (markers.some((m) => !['NEGATIVE', 'REACTIVE', 'INDETERMINATE'].includes(m))) {
      throw new Error('All TTI markers (hiv, hbv, hcv, syphilis) must be NEGATIVE, REACTIVE, or INDETERMINATE');
    }

    const hasReactive = markers.includes('REACTIVE');
    const hasIndeterminate = markers.includes('INDETERMINATE');
    const overall = hasReactive ? 'REACTIVE' : hasIndeterminate ? 'INDETERMINATE' : 'NEGATIVE';

    const testedUnit = {
      ...unit,
      ttiHiv: panel.hiv,
      ttiHbv: panel.hbv,
      ttiHcv: panel.hcv,
      ttiSyphilis: panel.syphilis,
      ttiOverallStatus: overall,
      ttiTestedBy: actorUserId,
      ttiTestedAt: now.toISOString(),
    };

    if (overall === 'NEGATIVE') {
      const transitioned = this.transitionUnit(testedUnit, UNIT_STATUS.AVAILABLE, {
        actorUserId,
        reason: 'TTI panel all negative — cleared for release',
        now,
      });
      return { ...transitioned, privateCounselingRequired: false, notificationKey: null };
    }

    const transitioned = this.transitionUnit(
      { ...testedUnit, counselingNotifiedAt: now.toISOString() },
      UNIT_STATUS.DISCARDED,
      {
        actorUserId,
        reason: overall === 'REACTIVE' ? 'TTI_SAFETY_DISCARD' : 'TTI_INDETERMINATE_DISCARD',
        now,
      },
    );

    return {
      ...transitioned,
      privateCounselingRequired: true,
      notificationKey: 'PRIVATE_COUNSELING_INVITE',
    };
  }

  /**
   * Compute expiry alerts: <= 3 days for RBC/WHOLE_BLOOD, <= 1 day for PLATELETS.
   */
  getExpiryAlerts(units, now = new Date()) {
    const rbcWindowMs = (this.rules.rbcExpiryAlertDays ?? 3) * DAY_MS;
    const plateletWindowMs = (this.rules.plateletExpiryAlertDays ?? 1) * DAY_MS;

    return units
      .filter((u) => [UNIT_STATUS.AVAILABLE, UNIT_STATUS.RESERVED].includes(u.status))
      .map((u) => {
        const remainingMs = new Date(u.expiresAt).getTime() - now.getTime();
        if (remainingMs <= 0) return null;
        const thresholdMs = u.componentType === 'PLATELETS' ? plateletWindowMs : rbcWindowMs;
        if (remainingMs > thresholdMs) return null;
        return {
          unitId: u.id,
          unitCode: u.unitCode,
          bloodType: u.bloodType,
          componentType: u.componentType,
          status: u.status,
          expiresAt: u.expiresAt,
          hoursRemaining: Number((remainingMs / (60 * 60 * 1000)).toFixed(1)),
          alertLevel: u.componentType === 'PLATELETS' ? 'CRITICAL_1D' : 'WARNING_3D',
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.hoursRemaining - b.hoursRemaining);
  }
}
