/**
 * BloodLink Ethiopia — Milestone Badges (1, 5, 10, 25, 50) & PDPP (Proc. No. 1321/2024) Service
 */

import { sha256Hex } from './auth-and-security.mjs';

export const MILESTONE_DEFINITIONS = Object.freeze([
  { count: 1, code: 'FIRST_DROP', titleEn: 'First Drop', titleAm: 'የመጀመሪያ ጠብታ' },
  { count: 5, code: 'LIFE_SAVER_5', titleEn: 'Life Saver (5)', titleAm: 'ሕይወት አዳኝ (5)' },
  { count: 10, code: 'HERO_10', titleEn: 'Community Hero (10)', titleAm: 'የማህበረሰብ ጀግና (10)' },
  { count: 25, code: 'SILVER_25', titleEn: 'Silver Champion (25)', titleAm: 'የብር ሻምፒዮን (25)' },
  { count: 50, code: 'GOLD_50', titleEn: 'Golden Legend (50)', titleAm: 'የወርቅ ታሪክ ሰሪ (50)' },
]);

export function computeEarnedBadges(totalVerifiedDonations, donorCode) {
  return MILESTONE_DEFINITIONS
    .filter((m) => totalVerifiedDonations >= m.count)
    .map((m) => ({
      milestoneCount: m.count,
      badgeCode: m.code,
      titleEn: m.titleEn,
      titleAm: m.titleAm,
      certificateCode: `CERT-${donorCode}-M${m.count}`,
    }));
}

export class PdppService {
  /**
   * Proclamation No. 1321/2024 — Right to Access / Portability (Data Export)
   */
  buildDataExport({ user, donor, appointments = [], screenings = [], consents = [] }, now = new Date()) {
    return {
      proclamation: 'Ethiopian PDPP Proclamation No. 1321/2024',
      exportedAtUtc: now.toISOString(),
      account: {
        id: user.id,
        phone: user.phone,
        role: user.role,
        preferredLocale: user.preferredLocale,
        preferredCalendar: user.preferredCalendar,
        faydaVerified: Boolean(user.faydaVerified),
      },
      donorProfile: donor
        ? {
            donorCode: donor.donorCode,
            fullName: donor.fullName,
            dateOfBirth: donor.dateOfBirth,
            sex: donor.sex,
            selfReportedBloodType: donor.selfReportedBloodType,
            verifiedBloodType: donor.verifiedBloodType,
            bloodTypeVerified: donor.bloodTypeVerified,
            deferralStatus: donor.deferralStatus,
            totalVerifiedDonations: donor.totalVerifiedDonations,
          }
        : null,
      appointments,
      screenings,
      consents,
      note: 'Sensitive laboratory internal notes and third-party hospital patient identifiers are never included.',
    };
  }

  /**
   * Proclamation No. 1321/2024 — Right to Erasure via Anonymization
   * Preserves anonymized blood-safety traceability required by transfusion law.
   */
  anonymiseDonorRecords({ user, donor }, now = new Date()) {
    const anonToken = sha256Hex(`anon:${user.id}:${now.toISOString()}`).slice(0, 12);
    return {
      user: {
        ...user,
        phone: `anon_${anonToken}`,
        isActive: false,
        faydaRefHash: null,
        anonymisedAt: now.toISOString(),
      },
      donor: donor
        ? {
            ...donor,
            fullName: `Anonymised Donor ${anonToken.toUpperCase()}`,
            fcmToken: null,
            homeLocation: null,
            qrPublicToken: `QR-ANON-${anonToken}`,
            anonymisedAt: now.toISOString(),
          }
        : null,
      retainedForPublicHealth: ['unit_code', 'collected_at', 'blood_type', 'tti_overall_status'],
      processedAtUtc: now.toISOString(),
    };
  }
}
