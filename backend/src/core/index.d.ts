export const DEFERRAL_STATUS: Readonly<{
  ELIGIBLE: 'ELIGIBLE';
  TEMPORARILY_DEFERRED: 'TEMPORARILY_DEFERRED';
  PERMANENTLY_DEFERRED: 'PERMANENTLY_DEFERRED';
  UNKNOWN: 'UNKNOWN';
}>;

export interface EligibilityRules {
  version: number;
  minAgeYears: number;
  maxAgeYears: number;
  minWeightKg: number;
  minHbMaleGdl: number;
  minHbFemaleGdl: number;
  intervalDaysMale: number;
  intervalDaysFemale: number;
  tempDeferralTattooDays: number;
  tempDeferralSurgeryDays: number;
  tempDeferralFeverDays: number;
  tempDeferralMedicationDays: number;
  tempDeferralPregnancyDays: number;
  urbanRadiusKm: number;
  ruralRadiusKm: number;
  antiFatigueHours: number;
  rbcExpiryAlertDays: number;
  plateletExpiryAlertDays: number;
  waveSizes: number[];
}

export class EligibilityService {
  rules: EligibilityRules;
  constructor(rules?: Partial<EligibilityRules>);
  updateRules(partialRules: Partial<EligibilityRules>): EligibilityRules;
  evaluate(donor: Record<string, unknown>, screening?: Record<string, unknown>, now?: Date): {
    status: string;
    reasons: string[];
    deferredUntil: string | null;
    rulesVersion: number;
  };
}

export class BloodCompatibilityRepository {
  constructor(rows?: Array<Record<string, unknown>>);
  getCompatibleDonorTypes(recipientBloodType: string, componentType?: string): Array<{
    donorBloodType: string;
    priorityRank: number;
  }>;
  isCompatible(recipientBloodType: string, donorBloodType: string, componentType?: string): boolean;
}

export class MatchingService {
  constructor(compatibilityRepo?: BloodCompatibilityRepository, rules?: Partial<EligibilityRules>);
  matchForRequest(input: Record<string, unknown>): Record<string, unknown>;
}

export class InventoryFefoService {
  constructor(rules?: Partial<EligibilityRules>);
  listAvailableFefo(units: Array<Record<string, unknown>>, filters?: Record<string, unknown>, now?: Date): Array<Record<string, unknown>>;
  transitionUnit(unit: Record<string, unknown>, targetStatus: string, options?: Record<string, unknown>): {
    unit: Record<string, unknown>;
    historyEntry: Record<string, unknown>;
  };
  recordTtiResults(unit: Record<string, unknown>, panel: Record<string, unknown>, options?: Record<string, unknown>): Record<string, unknown>;
  getExpiryAlerts(units: Array<Record<string, unknown>>, now?: Date): Array<Record<string, unknown>>;
}

export function gregorianToEthiopian(input: Date | string): {
  year: number;
  month: number;
  day: number;
  monthNameAm: string;
  monthNameEn: string;
  formattedAm: string;
  formattedEn: string;
};

export function renderPrivacySafeNotification(templateKey: string, locale?: string): {
  title: string;
  body: string;
  locale: string;
  templateKey: string;
  privacyVerified: boolean;
};

export function computeEarnedBadges(totalVerifiedDonations: number, donorCode: string): Array<Record<string, unknown>>;

export class PdppService {
  buildDataExport(input: Record<string, unknown>, now?: Date): Record<string, unknown>;
  anonymiseDonorRecords(input: Record<string, unknown>, now?: Date): Record<string, unknown>;
}

export function generateTotpSecret(numBytes?: number): string;
export function generateTotpCode(secretBase32: string, timeMs?: number, stepSeconds?: number, digits?: number): string;
export function verifyTotpCode(
  secretBase32: string,
  candidate: string,
  options?: { timeMs?: number; window?: number; stepSeconds?: number; digits?: number },
): boolean;
export function buildOtpAuthUri(input: { issuer?: string; account: string; secret: string }): string;
export function encryptMfaSecret(plainSecret: string, keySecret?: string): string;
export function decryptMfaSecret(encoded: string, keySecret?: string): string;
export function generateRecoveryCodes(count?: number): string[];
export function hashRecoveryCode(code: string): string;
