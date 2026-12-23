/**
 * BloodLink Ethiopia — Structured Privacy-Safe JSON Logger
 * Automatically redacts passwords, tokens, authorization headers, patient names, TTI results, and card fields.
 */

const SENSITIVE_KEY_RE = /(password|passwd|secret|token|authorization|cookie|patientname|patient_name|tti_hiv|tti_hbv|tti_hcv|tti_syphilis|ttihiv|ttihbv|ttihcv|ttisyphilis|cardnumber|card_number|cvv|cvc|pin|fayda)/i;

export function redactSensitive(value, depth = 0) {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redactSensitive(v, depth + 1));
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitive(v, depth + 1);
    }
  }
  return out;
}

export function createStructuredLogger(service = 'bloodlink-api') {
  const emit = (level, msg, meta = {}) => {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service,
      msg,
      ...redactSensitive(meta),
    });
    if (level === 'error') console.error(line);
    else console.log(line);
  };
  return {
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
  };
}
