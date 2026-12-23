import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BloodCompatibilityRepository } from '../src/core/compatibility.mjs';
import { MatchingService } from '../src/core/matching.mjs';

const NOW = new Date('2026-12-21T07:00:00Z');
const H_12_AGO = new Date(NOW.getTime() - 12 * 3600 * 1000).toISOString();

describe('BloodCompatibilityRepository (Lookup Table)', () => {
  it('supports universal RBC donor O- and recipient AB+ via lookup table', () => {
    const repo = new BloodCompatibilityRepository();
    const oNeg = repo.getCompatibleDonorTypes('O-', 'RBC');
    assert.deepEqual(oNeg.map((x) => x.donorBloodType), ['O-']);

    const abPos = repo.getCompatibleDonorTypes('AB+', 'RBC');
    assert.equal(abPos.length, 8);
    assert.equal(abPos[0].donorBloodType, 'AB+');
  });

  it('applies reverse ABO rule for PLASMA (AB compatible for O recipient)', () => {
    const repo = new BloodCompatibilityRepository();
    assert.equal(repo.isCompatible('O+', 'AB+', 'PLASMA'), true);
    assert.equal(repo.isCompatible('O+', 'AB+', 'RBC'), false);
  });
});

describe('MatchingService', () => {
  const urbanFacility = { id: 'f-urban', areaType: 'URBAN', location: { lat: 9.0108, lon: 38.7525 } };
  const ruralFacility = { id: 'f-rural', areaType: 'RURAL', location: { lat: 8.9833, lon: 37.85 } };

  const donors = [
    {
      id: 'd-near-fresh',
      donorCode: 'BL-1',
      verifiedBloodType: 'O-',
      bloodTypeVerified: true,
      deferralStatus: 'ELIGIBLE',
      homeLocation: { lat: 9.02, lon: 38.755 }, // ~1 km
      lastNotificationAt: null,
    },
    {
      id: 'd-near-fatigue',
      donorCode: 'BL-2',
      verifiedBloodType: 'O-',
      bloodTypeVerified: true,
      deferralStatus: 'ELIGIBLE',
      homeLocation: { lat: 9.015, lon: 38.756 }, // ~0.6 km
      lastNotificationAt: H_12_AGO, // within 72h
    },
    {
      id: 'd-unverified',
      donorCode: 'BL-3',
      selfReportedBloodType: 'O-',
      verifiedBloodType: 'UNKNOWN',
      bloodTypeVerified: false,
      deferralStatus: 'ELIGIBLE',
      homeLocation: { lat: 9.012, lon: 38.751 },
    },
    {
      id: 'd-rural-18km',
      donorCode: 'BL-4',
      verifiedBloodType: 'O-',
      bloodTypeVerified: true,
      deferralStatus: 'ELIGIBLE',
      homeLocation: { lat: 8.95, lon: 38.01 }, // ~18 km from Ambo
      lastNotificationAt: null,
    },
  ];

  it('enforces 10km urban radius and 72h anti-fatigue for ROUTINE requests', () => {
    const svc = new MatchingService();
    const res = svc.matchForRequest({
      request: { id: 'r1', urgency: 'ROUTINE', bloodType: 'O-', componentType: 'RBC' },
      facility: urbanFacility,
      donors,
      units: [],
      now: NOW,
    });
    assert.equal(res.radiusKm, 10);
    assert.equal(res.antiFatigueApplied, true);
    assert.deepEqual(res.matchedDonors.map((d) => d.donorId), ['d-near-fresh']);
    assert.ok(res.diagnostics.excludedByAntiFatigue.includes('d-near-fatigue'));
    assert.equal(res.diagnostics.excludedByUnverifiedCount, 1);
  });

  it('bypasses 72h anti-fatigue for CRITICAL requests and groups waves', () => {
    const svc = new MatchingService();
    const res = svc.matchForRequest({
      request: { id: 'r2', urgency: 'CRITICAL', bloodType: 'O-', componentType: 'RBC' },
      facility: urbanFacility,
      donors,
      units: [],
      now: NOW,
    });
    assert.equal(res.antiFatigueApplied, false);
    assert.equal(res.matchedDonors.length, 2);
    assert.equal(res.waves[0].waveNumber, 1);
    assert.equal(res.waves[0].donors.length, 2);
  });

  it('uses 50km radius for RURAL facilities', () => {
    const svc = new MatchingService();
    const res = svc.matchForRequest({
      request: { id: 'r3', urgency: 'URGENT', bloodType: 'O+', componentType: 'RBC' },
      facility: ruralFacility,
      donors,
      units: [],
      now: NOW,
    });
    assert.equal(res.radiusKm, 50);
    assert.deepEqual(res.matchedDonors.map((d) => d.donorId), ['d-rural-18km']);
  });

  it('partitions 100 eligible donors across 3 waves (25 / 50 / 25)', () => {
    const svc = new MatchingService();
    const crowd = Array.from({ length: 100 }, (_, i) => ({
      id: `d-crowd-${i}`,
      donorCode: `BL-C-${i}`,
      verifiedBloodType: 'O-',
      bloodTypeVerified: true,
      deferralStatus: 'ELIGIBLE',
      homeLocation: { lat: 9.0108 + i * 0.0002, lon: 38.7525 },
      lastNotificationAt: null,
    }));
    const res = svc.matchForRequest({
      request: { id: 'r-wave', urgency: 'URGENT', bloodType: 'O-', componentType: 'RBC' },
      facility: urbanFacility,
      donors: crowd,
      units: [],
      now: NOW,
    });
    assert.equal(res.waves.length, 3);
    assert.equal(res.waves[0].donors.length, 25);
    assert.equal(res.waves[1].donors.length, 50);
    assert.equal(res.waves[2].donors.length, 25);
  });
});
