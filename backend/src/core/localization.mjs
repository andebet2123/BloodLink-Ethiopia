/**
 * BloodLink Ethiopia — Localization, Privacy-Safe Templates & Ethiopian Calendar Converter
 * Storage rule: ALL timestamps in DB/API are Gregorian UTC ISO-8601.
 * Ethiopian calendar conversion is strictly for presentation/display.
 */

export const ETHIOPIAN_MONTHS_AM = Object.freeze([
  'መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት',
  'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን',
]);

export const ETHIOPIAN_MONTHS_EN = Object.freeze([
  'Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit',
  'Megabit', 'Miazia', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagumen',
]);

const ETHIOPIAN_EPOCH_JDN = 1723856; // 1 Meskerem 1 EC = JDN 1724221 - 365

function gregorianToJdn(year, month, day) {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

/**
 * Convert a Gregorian UTC Date (or ISO string) to Ethiopian Calendar display object.
 */
export function gregorianToEthiopian(input) {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date input');
  const jdn = gregorianToJdn(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  const r = (jdn - ETHIOPIAN_EPOCH_JDN) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - ETHIOPIAN_EPOCH_JDN) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  return {
    year,
    month,
    day,
    monthNameAm: ETHIOPIAN_MONTHS_AM[month - 1],
    monthNameEn: ETHIOPIAN_MONTHS_EN[month - 1],
    formattedAm: `${ETHIOPIAN_MONTHS_AM[month - 1]} ${day}፣ ${year} ዓ.ም`,
    formattedEn: `${ETHIOPIAN_MONTHS_EN[month - 1]} ${day}, ${year} EC`,
  };
}

/**
 * Privacy-safe bilingual notification templates (no patient names, no reactive TTI results!).
 */
export const NOTIFICATION_TEMPLATES = Object.freeze({
  DONATION_CALL_CRITICAL: {
    am: {
      title: 'አስቸኳይ የደም ጥሪ',
      body: 'በአቅራቢያዎ ባለ የደም ባንክ አስቸኳይ የደም ፍላጎት አለ። እባክዎ ሕይወት ለማዳን ይተባበሩ።',
    },
    en: {
      title: 'Urgent Blood Need Nearby',
      body: 'A nearby blood bank has a critical need matching your blood type. Please check BloodLink to respond.',
    },
  },
  DONATION_CALL_ROUTINE: {
    am: {
      title: 'የደም ልገሳ ግብዣ',
      body: 'የደም ልገሳ ቀጠሮ በመያዝ ሕይወት ማዳን ይችላሉ።',
    },
    en: {
      title: 'Invitation to Donate Blood',
      body: 'You are eligible to donate at a nearby blood bank or mobile drive.',
    },
  },
  PRIVATE_COUNSELING_INVITE: {
    am: {
      title: 'የግል ምክር ቀጠሮ',
      body: 'እባክዎ ስለ ቅርብ ጊዜ የጤና ምርመራዎ በሚስጥር ለመነጋገር የደም ባንኩን ይጎብኙ።',
    },
    en: {
      title: 'Confidential Health Consultation',
      body: 'Please visit your blood bank privately for a confidential follow-up consultation with our clinician.',
    },
  },
  BADGE_AWARDED: {
    am: {
      title: 'እንኳን ደስ አለዎት! አዲስ ባጅ አግኝተዋል',
      body: 'ሕይወት ስላዳኑ እናመሰግናለን። የምስክር ወረቀትዎ ዝግጁ ነው።',
    },
    en: {
      title: 'Congratulations! New Milestone Badge',
      body: 'Thank you for saving lives. Your updated donor certificate is ready.',
    },
  },
});

const FORBIDDEN_LEAK_TERMS = /\b(hiv|hbv|hcv|syphilis|reactive|positive for|patient name|aids)\b/i;

export function renderPrivacySafeNotification(templateKey, locale = 'am') {
  const entry = NOTIFICATION_TEMPLATES[templateKey];
  if (!entry) throw new Error(`Unknown notification template: ${templateKey}`);
  const localized = entry[locale] || entry.en;
  const combined = `${localized.title} ${localized.body}`;
  if (FORBIDDEN_LEAK_TERMS.test(combined)) {
    throw new Error(`Privacy guard blocked sensitive term in notification template ${templateKey}`);
  }
  return { ...localized, locale, templateKey, privacyVerified: true };
}
