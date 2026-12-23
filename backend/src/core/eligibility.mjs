/**
 * BloodLink Ethiopia — Configurable EligibilityService
 * Evaluates donor eligibility purely from configurable rule sets (matching `eligibility_rules` DB table).
 * Deferral statuses: ELIGIBLE, TEMPORARILY_DEFERRED, PERMANENTLY_DEFERRED, UNKNOWN.
 */

export const DEFERRAL_STATUS = Object.freeze({
  ELIGIBLE: 'ELIGIBLE',
  TEMPORARILY_DEFERRED: 'TEMPORARILY_DEFERRED',
  PERMANENTLY_DEFERRED: 'PERMANENTLY_DEFERRED',
  UNKNOWN: 'UNKNOWN',
});

export const DEFAULT_ELIGIBILITY_RULES = Object.freeze({
  version: 1,
  minAgeYears: 18,
  maxAgeYears: 65,
  minWeightKg: 45,
  minHbMaleGdl: 13.0,
  minHbFemaleGdl: 12.0,
  intervalDaysMale: 90,
  intervalDaysFemale: 120,
  tempDeferralTattooDays: 180,
  tempDeferralSurgeryDays: 180,
  tempDeferralFeverDays: 14,
  tempDeferralMedicationDays: 14,
  tempDeferralPregnancyDays: 270,
  urbanRadiusKm: 10,
  ruralRadiusKm: 50,
  antiFatigueHours: 72,
  rbcExpiryAlertDays: 3,
  plateletExpiryAlertDays: 1,
  waveSizes: [25, 50, 100],
});

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateAgeYears(dateOfBirthIso, now = new Date()) {
  const dob = new Date(dateOfBirthIso);
  if (Number.isNaN(dob.getTime())) return null;
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

function daysSince(isoDate, now) {
  if (!isoDate) return null;
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return null;
  return (now.getTime() - dt.getTime()) / DAY_MS;
}

function addDaysIso(baseDate, days) {
  return new Date(baseDate.getTime() + days * DAY_MS).toISOString();
}

export class EligibilityService {
  /**
   * @param {object} rules - Configurable rules loaded from DB (`eligibility_rules`)
   */
  constructor(rules = DEFAULT_ELIGIBILITY_RULES) {
    this.rules = { ...DEFAULT_ELIGIBILITY_RULES, ...rules };
  }

  updateRules(partialRules) {
    this.rules = {
      ...this.rules,
      ...partialRules,
      version: (this.rules.version || 1) + 1,
    };
    return { ...this.rules };
  }

  /**
   * Evaluate a donor profile + self-screening responses against active rules.
   * Returns { status, reasons[], deferredUntil, rulesVersion, nextEligibleDate }.
   */
  evaluate(donor, screening = {}, now = new Date()) {
    const r = this.rules;
    const permanentReasons = [];
    const temporaryDeferrals = []; // { code, untilIso }
    const unknownReasons = [];

    // 1. Existing permanent deferral flag (e.g., confirmed reactive TTI)
    if (donor.deferralStatus === DEFERRAL_STATUS.PERMANENTLY_DEFERRED || screening.chronicTransmissibleInfection) {
      permanentReasons.push('CHRONIC_INFECTION_OR_CONFIRMED_TTI');
    }
    if (screening.historyOfSevereHeartDisease) {
      permanentReasons.push('SEVERE_CARDIAC_CONDITION');
    }
    if (screening.ivDrugUseHistory) {
      permanentReasons.push('HIGH_RISK_PERMANENT_DEFERRAL');
    }

    if (permanentReasons.length > 0) {
      return {
        status: DEFERRAL_STATUS.PERMANENTLY_DEFERRED,
        reasons: permanentReasons,
        deferredUntil: null,
        rulesVersion: r.version,
      };
    }

    // 2. Age check (required)
    const age = calculateAgeYears(donor.dateOfBirth, now);
    if (age === null) {
      unknownReasons.push('MISSING_DATE_OF_BIRTH');
    } else if (age < r.minAgeYears) {
      temporaryDeferrals.push({
        code: 'UNDER_MIN_AGE',
        untilIso: addDaysIso(new Date(donor.dateOfBirth), Math.ceil(r.minAgeYears * 365.25)),
      });
    } else if (age > r.maxAgeYears) {
      permanentReasons.push('OVER_MAX_AGE');
      return {
        status: DEFERRAL_STATUS.PERMANENTLY_DEFERRED,
        reasons: permanentReasons,
        deferredUntil: null,
        rulesVersion: r.version,
      };
    }

    // 3. Weight check
    const weightKg = screening.weightKg ?? donor.weightKg;
    if (weightKg === null || weightKg === undefined) {
      unknownReasons.push('MISSING_WEIGHT');
    } else if (weightKg < r.minWeightKg) {
      temporaryDeferrals.push({
        code: 'UNDER_MIN_WEIGHT',
        untilIso: addDaysIso(now, 30),
      });
    }

    // 4. Hemoglobin check (sex-specific threshold)
    const sex = donor.sex === 'F' ? 'F' : donor.sex === 'M' ? 'M' : null;
    const hb = screening.hemoglobinGdl ?? donor.lastHemoglobinGdl;
    if (!sex) {
      unknownReasons.push('MISSING_SEX');
    } else if (hb === null || hb === undefined) {
      unknownReasons.push('MISSING_HEMOGLOBIN');
    } else {
      const minHb = sex === 'F' ? r.minHbFemaleGdl : r.minHbMaleGdl;
      if (hb < minHb) {
        temporaryDeferrals.push({
          code: 'LOW_HEMOGLOBIN',
          untilIso: addDaysIso(now, 30),
        });
      }
    }

    // 5. Interval days since last donation (sex-specific)
    if (donor.lastDonationAt && sex) {
      const elapsed = daysSince(donor.lastDonationAt, now);
      const requiredInterval = sex === 'F' ? r.intervalDaysFemale : r.intervalDaysMale;
      if (elapsed !== null && elapsed < requiredInterval) {
        const lastDt = new Date(donor.lastDonationAt);
        temporaryDeferrals.push({
          code: 'DONATION_INTERVAL_NOT_MET',
          untilIso: addDaysIso(lastDt, requiredInterval),
        });
      }
    }

    // 6. Self-screening temporary disqualifiers
    const tempChecks = [
      { flag: screening.recentTattooOrPiercing, code: 'RECENT_TATTOO_OR_PIERCING', days: r.tempDeferralTattooDays },
      { flag: screening.recentSurgery, code: 'RECENT_SURGERY', days: r.tempDeferralSurgeryDays },
      { flag: screening.feverOrInfection, code: 'RECENT_FEVER_OR_INFECTION', days: r.tempDeferralFeverDays },
      { flag: screening.restrictedMedication, code: 'RESTRICTED_MEDICATION', days: r.tempDeferralMedicationDays },
      { flag: screening.pregnantOrRecentlyDelivered, code: 'PREGNANCY_DEFERRAL', days: r.tempDeferralPregnancyDays },
    ];
    for (const check of tempChecks) {
      if (check.flag) {
        const base = screening.eventDate ? new Date(screening.eventDate) : now;
        const safeBase = Number.isNaN(base.getTime()) ? now : base;
        const until = safeBase.getTime() + check.days * DAY_MS;
        if (until > now.getTime()) {
          temporaryDeferrals.push({
            code: check.code,
            untilIso: new Date(until).toISOString(),
          });
        }
      }
    }

    if (temporaryDeferrals.length > 0) {
      const latestUntil = temporaryDeferrals
        .map((d) => d.untilIso)
        .sort()
        .at(-1);
      return {
        status: DEFERRAL_STATUS.TEMPORARILY_DEFERRED,
        reasons: temporaryDeferrals.map((d) => d.code),
        deferredUntil: latestUntil,
        rulesVersion: r.version,
      };
    }

    if (unknownReasons.length > 0) {
      return {
        status: DEFERRAL_STATUS.UNKNOWN,
        reasons: unknownReasons,
        deferredUntil: null,
        rulesVersion: r.version,
      };
    }

    return {
      status: DEFERRAL_STATUS.ELIGIBLE,
      reasons: [],
      deferredUntil: null,
      rulesVersion: r.version,
    };
  }
}
