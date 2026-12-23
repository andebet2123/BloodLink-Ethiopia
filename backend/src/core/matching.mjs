/**
 * BloodLink Ethiopia — MatchingService
 * Uses DB-backed BloodCompatibilityRepository (no hardcoded ABO/Rh ifs),
 * geospatial radius (10 km urban / 50 km rural), anti-fatigue (72h except CRITICAL),
 * wave notifications, and FEFO inventory matching.
 */

import { BloodCompatibilityRepository } from './compatibility.mjs';
import { DEFERRAL_STATUS, DEFAULT_ELIGIBILITY_RULES } from './eligibility.mjs';

const EARTH_RADIUS_KM = 6371;
const HOUR_MS = 60 * 60 * 1000;

export function haversineKm(a, b) {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function partitionIntoWaves(items, waveSizes = [25, 50, 100]) {
  const waves = [];
  let cursor = 0;
  for (let i = 0; i < waveSizes.length && cursor < items.length; i += 1) {
    const size = waveSizes[i];
    const slice = items.slice(cursor, cursor + size);
    if (slice.length > 0) {
      waves.push({ waveNumber: i + 1, donors: slice });
      cursor += slice.length;
    }
  }
  if (cursor < items.length) {
    waves.push({ waveNumber: waves.length + 1, donors: items.slice(cursor) });
  }
  return waves;
}

export class MatchingService {
  constructor(compatibilityRepo = new BloodCompatibilityRepository(), rules = DEFAULT_ELIGIBILITY_RULES) {
    this.compatibilityRepo = compatibilityRepo;
    this.rules = { ...DEFAULT_ELIGIBILITY_RULES, ...rules };
  }

  /**
   * Match compatible FEFO inventory units + eligible nearby donors grouped into notification waves.
   */
  matchForRequest({ request, facility, donors = [], units = [], now = new Date() }) {
    const areaType = facility?.areaType || 'URBAN';
    const radiusKm = areaType === 'RURAL' ? this.rules.ruralRadiusKm : this.rules.urbanRadiusKm;
    const isCritical = request.urgency === 'CRITICAL';
    const antiFatigueMs = (this.rules.antiFatigueHours ?? 72) * HOUR_MS;

    const compatibleEntries = this.compatibilityRepo.getCompatibleDonorTypes(
      request.bloodType,
      request.componentType,
    );
    const rankMap = new Map(compatibleEntries.map((e) => [e.donorBloodType, e.priorityRank]));

    // 1. Compatible AVAILABLE inventory ordered strictly FEFO (earliest expiry first)
    const compatibleUnits = units
      .filter(
        (u) =>
          u.status === 'AVAILABLE' &&
          u.ttiOverallStatus === 'NEGATIVE' &&
          u.componentType === request.componentType &&
          rankMap.has(u.bloodType) &&
          new Date(u.expiresAt).getTime() > now.getTime(),
      )
      .sort((a, b) => {
        const expDiff = new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
        if (expDiff !== 0) return expDiff;
        return rankMap.get(a.bloodType) - rankMap.get(b.bloodType);
      })
      .map((u) => ({
        ...u,
        compatibilityRank: rankMap.get(u.bloodType),
      }));

    // 2. Eligible nearby donors honoring anti-fatigue cooldown (bypassed for CRITICAL)
    const excludedByAntiFatigue = [];
    const excludedByRadius = [];
    const excludedByUnverified = [];
    const matchedDonors = [];

    for (const donor of donors) {
      if (donor.anonymisedAt) continue;
      if (donor.deferralStatus !== DEFERRAL_STATUS.ELIGIBLE) continue;

      if (!donor.bloodTypeVerified || !rankMap.has(donor.verifiedBloodType)) {
        if (!donor.bloodTypeVerified && rankMap.has(donor.selfReportedBloodType)) {
          excludedByUnverified.push(donor.id || donor.userId);
        }
        continue;
      }

      const distanceKm = haversineKm(facility.location, donor.homeLocation);
      if (distanceKm > radiusKm) {
        excludedByRadius.push({ donorId: donor.id || donor.userId, distanceKm: Number(distanceKm.toFixed(2)) });
        continue;
      }

      if (!isCritical && donor.lastNotificationAt) {
        const elapsedMs = now.getTime() - new Date(donor.lastNotificationAt).getTime();
        if (elapsedMs < antiFatigueMs) {
          excludedByAntiFatigue.push(donor.id || donor.userId);
          continue;
        }
      }

      matchedDonors.push({
        donorId: donor.id || donor.userId,
        donorCode: donor.donorCode,
        bloodType: donor.verifiedBloodType,
        compatibilityRank: rankMap.get(donor.verifiedBloodType),
        distanceKm: Number(distanceKm.toFixed(2)),
        antiFatigueBypassed: Boolean(isCritical && donor.lastNotificationAt && now.getTime() - new Date(donor.lastNotificationAt).getTime() < antiFatigueMs),
      });
    }

    matchedDonors.sort((a, b) => {
      if (a.compatibilityRank !== b.compatibilityRank) return a.compatibilityRank - b.compatibilityRank;
      return a.distanceKm - b.distanceKm;
    });

    const waves = partitionIntoWaves(matchedDonors, this.rules.waveSizes || [25, 50, 100]);

    return {
      requestId: request.id,
      urgency: request.urgency,
      areaType,
      radiusKm,
      antiFatigueApplied: !isCritical,
      antiFatigueHours: this.rules.antiFatigueHours,
      compatibleBloodTypes: compatibleEntries,
      availableUnitsFefo: compatibleUnits,
      matchedDonors,
      waves,
      diagnostics: {
        excludedByAntiFatigue,
        excludedByRadiusCount: excludedByRadius.length,
        excludedByUnverifiedCount: excludedByUnverified.length,
      },
    };
  }
}
