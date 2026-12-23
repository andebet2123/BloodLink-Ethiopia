import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryFefoService, calculateRequestProgress } from '../src/core/inventory.mjs';

const NOW = new Date('2026-12-21T07:00:00Z');
const addHours = (h) => new Date(NOW.getTime() + h * 3600 * 1000).toISOString();

describe('InventoryFefoService', () => {
  it('orders AVAILABLE units strictly FEFO (earliest expiry first)', () => {
    const svc = new InventoryFefoService();
    const units = [
      { id: 'late', bloodType: 'O-', componentType: 'RBC', status: 'AVAILABLE', ttiOverallStatus: 'NEGATIVE', expiresAt: addHours(240) },
      { id: 'early', bloodType: 'O-', componentType: 'RBC', status: 'AVAILABLE', ttiOverallStatus: 'NEGATIVE', expiresAt: addHours(48) },
      { id: 'quar', bloodType: 'O-', componentType: 'RBC', status: 'QUARANTINE', ttiOverallStatus: 'PENDING', expiresAt: addHours(12) },
    ];
    const fefo = svc.listAvailableFefo(units, { bloodType: 'O-', componentType: 'RBC' }, NOW);
    assert.deepEqual(fefo.map((u) => u.id), ['early', 'late']);
  });

  it('blocks transition to AVAILABLE if TTI is not NEGATIVE', () => {
    const svc = new InventoryFefoService();
    const unit = { id: 'u1', status: 'QUARANTINE', ttiOverallStatus: 'PENDING' };
    assert.throws(() => svc.transitionUnit(unit, 'AVAILABLE'), /TTI safety gate/);
  });

  it('auto-releases QUARANTINE unit to AVAILABLE on all-NEGATIVE TTI panel', () => {
    const svc = new InventoryFefoService();
    const unit = { id: 'u2', status: 'QUARANTINE', ttiOverallStatus: 'PENDING', version: 1 };
    const res = svc.recordTtiResults(
      unit,
      { hiv: 'NEGATIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' },
      { actorUserId: 'lab-1', now: NOW },
    );
    assert.equal(res.unit.status, 'AVAILABLE');
    assert.equal(res.privateCounselingRequired, false);
  });

  it('auto-discards unit and flags PRIVATE counseling on REACTIVE TTI', () => {
    const svc = new InventoryFefoService();
    const unit = { id: 'u3', status: 'QUARANTINE', ttiOverallStatus: 'PENDING', version: 1 };
    const res = svc.recordTtiResults(
      unit,
      { hiv: 'REACTIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' },
      { actorUserId: 'lab-1', now: NOW },
    );
    assert.equal(res.unit.status, 'DISCARDED');
    assert.equal(res.privateCounselingRequired, true);
    assert.equal(res.notificationKey, 'PRIVATE_COUNSELING_INVITE');
  });

  it('flags expiry alerts at <= 3 days RBC and <= 1 day PLATELETS', () => {
    const svc = new InventoryFefoService();
    const units = [
      { id: 'rbc-soon', unitCode: 'U1', bloodType: 'O-', componentType: 'RBC', status: 'AVAILABLE', expiresAt: addHours(50) },
      { id: 'rbc-ok', unitCode: 'U2', bloodType: 'O-', componentType: 'RBC', status: 'AVAILABLE', expiresAt: addHours(120) },
      { id: 'plt-soon', unitCode: 'U3', bloodType: 'A+', componentType: 'PLATELETS', status: 'AVAILABLE', expiresAt: addHours(18) },
      { id: 'plt-ok', unitCode: 'U4', bloodType: 'A+', componentType: 'PLATELETS', status: 'AVAILABLE', expiresAt: addHours(36) },
    ];
    const alerts = svc.getExpiryAlerts(units, NOW);
    assert.deepEqual(alerts.map((a) => a.unitId), ['plt-soon', 'rbc-soon']);
    assert.equal(alerts[0].alertLevel, 'CRITICAL_1D');
    assert.equal(alerts[1].alertLevel, 'WARNING_3D');
  });

  it('computes live blood request fulfillment progress', () => {
    const req = calculateRequestProgress({
      unitsRequested: 4,
      unitsReserved: 1,
      unitsIssued: 2,
      status: 'OPEN',
    });
    assert.equal(req.progressPercent, 75);
    assert.equal(req.status, 'PARTIALLY_FULFILLED');
  });

  it('walks full lifecycle COLLECTED -> QUARANTINE -> AVAILABLE -> RESERVED -> ISSUED and blocks invalid jumps', () => {
    const svc = new InventoryFefoService();
    const u0 = { id: 'life-1', status: 'COLLECTED', ttiOverallStatus: 'PENDING', version: 1 };
    assert.throws(() => svc.transitionUnit(u0, 'ISSUED'), /Invalid unit transition/);

    const { unit: u1 } = svc.transitionUnit(u0, 'QUARANTINE', { now: NOW });
    assert.equal(u1.status, 'QUARANTINE');

    const { unit: u2 } = svc.recordTtiResults(
      u1,
      { hiv: 'NEGATIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' },
      { actorUserId: 'lab-1', now: NOW },
    );
    assert.equal(u2.status, 'AVAILABLE');

    const { unit: u3 } = svc.transitionUnit(u2, 'RESERVED', { requestId: 'req-1', now: NOW });
    assert.equal(u3.status, 'RESERVED');
    assert.equal(u3.reservedForRequestId, 'req-1');

    const { unit: u4 } = svc.transitionUnit(u3, 'ISSUED', { now: NOW });
    assert.equal(u4.status, 'ISSUED');
    assert.ok(u4.issuedAt);
    assert.throws(() => svc.transitionUnit(u4, 'AVAILABLE'), /Invalid unit transition/);
  });
});
