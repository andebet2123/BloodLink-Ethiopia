import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EligibilityService, DEFERRAL_STATUS } from '../src/core/eligibility.mjs';

const NOW = new Date('2026-12-21T07:00:00Z');

const BASE_DONOR = {
  dateOfBirth: '1995-05-10',
  sex: 'M',
  weightKg: 65,
  lastHemoglobinGdl: 14.2,
  deferralStatus: 'UNKNOWN',
  lastDonationAt: '2026-08-01T07:00:00Z', // 142 days ago
};

describe('EligibilityService', () => {
  it('marks valid donor as ELIGIBLE', () => {
    const svc = new EligibilityService();
    const res = svc.evaluate(BASE_DONOR, {}, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.ELIGIBLE);
    assert.deepEqual(res.reasons, []);
    assert.equal(res.deferredUntil, null);
  });

  it('temporarily defers male donor below donation interval (90d)', () => {
    const svc = new EligibilityService();
    const res = svc.evaluate({ ...BASE_DONOR, lastDonationAt: '2026-11-15T07:00:00Z' }, {}, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.ok(res.reasons.includes('DONATION_INTERVAL_NOT_MET'));
    assert.ok(res.deferredUntil);
  });

  it('enforces configurable rules (raising min weight to 70kg defers 65kg donor)', () => {
    const svc = new EligibilityService();
    svc.updateRules({ minWeightKg: 70 });
    const res = svc.evaluate(BASE_DONOR, {}, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.ok(res.reasons.includes('UNDER_MIN_WEIGHT'));
    assert.equal(res.rulesVersion, 2);
  });

  it('applies sex-specific hemoglobin threshold (12.0 F / 13.0 M)', () => {
    const svc = new EligibilityService();
    const female = svc.evaluate({ ...BASE_DONOR, sex: 'F', lastHemoglobinGdl: 12.2, lastDonationAt: null }, {}, NOW);
    const male = svc.evaluate({ ...BASE_DONOR, sex: 'M', lastHemoglobinGdl: 12.2, lastDonationAt: null }, {}, NOW);
    assert.equal(female.status, DEFERRAL_STATUS.ELIGIBLE);
    assert.equal(male.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.ok(male.reasons.includes('LOW_HEMOGLOBIN'));
  });

  it('permanently defers confirmed TTI or severe cardiac history', () => {
    const svc = new EligibilityService();
    const res = svc.evaluate(BASE_DONOR, { chronicTransmissibleInfection: true }, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.PERMANENTLY_DEFERRED);
  });

  it('returns UNKNOWN when hemoglobin or weight is missing', () => {
    const svc = new EligibilityService();
    const res = svc.evaluate({ ...BASE_DONOR, weightKg: null, lastHemoglobinGdl: null }, {}, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.UNKNOWN);
    assert.ok(res.reasons.includes('MISSING_WEIGHT'));
    assert.ok(res.reasons.includes('MISSING_HEMOGLOBIN'));
  });

  it('defers temporarily for recent tattoo in self-screening', () => {
    const svc = new EligibilityService();
    const res = svc.evaluate(BASE_DONOR, { recentTattooOrPiercing: true }, NOW);
    assert.equal(res.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.ok(res.reasons.includes('RECENT_TATTOO_OR_PIERCING'));
  });

  it('enforces 18-65 age boundaries and 45kg/50kg weight thresholds', () => {
    const svc = new EligibilityService();
    const age17 = svc.evaluate({ ...BASE_DONOR, dateOfBirth: '2009-12-22', lastDonationAt: null }, {}, NOW);
    const age18 = svc.evaluate({ ...BASE_DONOR, dateOfBirth: '2008-12-20', lastDonationAt: null }, {}, NOW);
    const age65 = svc.evaluate({ ...BASE_DONOR, dateOfBirth: '1961-12-20', lastDonationAt: null }, {}, NOW);
    const age66 = svc.evaluate({ ...BASE_DONOR, dateOfBirth: '1960-12-20', lastDonationAt: null }, {}, NOW);
    assert.equal(age17.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.equal(age18.status, DEFERRAL_STATUS.ELIGIBLE);
    assert.equal(age65.status, DEFERRAL_STATUS.ELIGIBLE);
    assert.equal(age66.status, DEFERRAL_STATUS.PERMANENTLY_DEFERRED);

    const w45 = svc.evaluate({ ...BASE_DONOR, weightKg: 45, lastDonationAt: null }, {}, NOW);
    assert.equal(w45.status, DEFERRAL_STATUS.ELIGIBLE);
    svc.updateRules({ minWeightKg: 50 });
    const w45With50Rule = svc.evaluate({ ...BASE_DONOR, weightKg: 45, lastDonationAt: null }, {}, NOW);
    assert.equal(w45With50Rule.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.ok(w45With50Rule.reasons.includes('UNDER_MIN_WEIGHT'));
  });

  it('supports configurable 12-week (84d) male / 16-week (112d) female intervals', () => {
    const svc = new EligibilityService({ intervalDaysMale: 84, intervalDaysFemale: 112 });
    const male80d = svc.evaluate({ ...BASE_DONOR, sex: 'M', lastDonationAt: new Date(NOW.getTime() - 80 * 86400000).toISOString() }, {}, NOW);
    const male85d = svc.evaluate({ ...BASE_DONOR, sex: 'M', lastDonationAt: new Date(NOW.getTime() - 85 * 86400000).toISOString() }, {}, NOW);
    const female110d = svc.evaluate({ ...BASE_DONOR, sex: 'F', lastHemoglobinGdl: 12.1, lastDonationAt: new Date(NOW.getTime() - 110 * 86400000).toISOString() }, {}, NOW);
    const female113d = svc.evaluate({ ...BASE_DONOR, sex: 'F', lastHemoglobinGdl: 12.1, lastDonationAt: new Date(NOW.getTime() - 113 * 86400000).toISOString() }, {}, NOW);
    assert.equal(male80d.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.equal(male85d.status, DEFERRAL_STATUS.ELIGIBLE);
    assert.equal(female110d.status, DEFERRAL_STATUS.TEMPORARILY_DEFERRED);
    assert.equal(female113d.status, DEFERRAL_STATUS.ELIGIBLE);
  });
});
