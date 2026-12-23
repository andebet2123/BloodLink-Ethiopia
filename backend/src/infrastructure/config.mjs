/**
 * BloodLink Ethiopia — Fail-Safe Production Configuration Validator
 * Refuses startup when NODE_ENV=production if mandatory secrets or DATABASE_URL are missing/weak.
 */

const WEAK_PLACEHOLDERS = /change-me|replace_with|dev-secret|example|bloodlink_dev_pass/i;

export function validateRuntimeConfig(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';
  const errors = [];

  if (isProduction) {
    if (!env.DATABASE_URL || !/^postgres(ql)?:\/\//i.test(env.DATABASE_URL)) {
      errors.push('DATABASE_URL (postgresql://...) is required in production.');
    }
    for (const key of ['JWT_SECRET', 'QR_SECRET', 'PAYMENT_WEBHOOK_SECRET']) {
      const val = String(env[key] || '');
      if (val.length < 32 || WEAK_PLACEHOLDERS.test(val)) {
        errors.push(`${key} must be a strong secret (>= 32 chars, no placeholder) in production.`);
      }
    }
    const cors = String(env.CORS_ORIGIN || '').trim();
    if (!cors || cors === '*') {
      errors.push('CORS_ORIGIN must be an explicit allowlist (comma-separated origins, never "*") in production.');
    }
    if (String(env.PAYMENT_MODE || 'sandbox').toLowerCase() === 'live') {
      if (!env.TELEBIRR_APP_ID && !env.CBE_BIRR_MERCHANT_ID && !env.CARD_GATEWAY_SECRET_KEY) {
        errors.push('PAYMENT_MODE=live requires at least one configured live payment provider credential.');
      }
    }
    if (String(env.REQUIRE_HTTPS || 'true').toLowerCase() !== 'true') {
      errors.push('REQUIRE_HTTPS cannot be disabled in production.');
    }
  }

  return {
    ok: errors.length === 0,
    isProduction,
    nodeEnv,
    port: Number(env.PORT || 3000),
    corsOrigins: env.CORS_ORIGIN ? env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean) : [],
    paymentMode: String(env.PAYMENT_MODE || 'sandbox').toLowerCase() === 'live' ? 'live' : 'sandbox',
    errors,
  };
}

export function assertValidRuntimeConfig(env = process.env) {
  const result = validateRuntimeConfig(env);
  if (!result.ok) {
    const err = new Error(`Unsafe production configuration:\n- ${result.errors.join('\n- ')}`);
    err.code = 'INVALID_RUNTIME_CONFIG';
    throw err;
  }
  return result;
}
