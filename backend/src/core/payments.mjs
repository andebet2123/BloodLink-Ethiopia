/**
 * BloodLink Ethiopia — Pluggable Payment Module (Sandbox Mode)
 * Supported providers: Telebirr, CBE Birr, Bank Transfer, Card Payments (gateway-only).
 * SECURITY & ETHICS RULES:
 *  - Blood donation is ALWAYS free and voluntary; donors are NEVER charged to donate.
 *  - Card numbers, CVV, PINs, and bank passwords are NEVER accepted or stored.
 *  - Server-side HMAC-SHA256 signature verification is mandatory for state transitions.
 */

import crypto from 'node:crypto';

export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REFUNDED: 'REFUNDED',
});

export const ALLOWED_PAYMENT_PURPOSES = Object.freeze([
  'CAMPAIGN_SUPPORT',
  'OPERATIONAL_SERVICE',
  'EQUIPMENT_SPONSORSHIP',
]);

const FORBIDDEN_SECRET_FIELDS = /cardNumber|card_number|pan|cvv|cvc|pin|bankPassword|bank_password|accountPassword/i;

function createSandboxAdapter(code, label, labelAm, requiresEnv) {
  return {
    code,
    label,
    labelAm,
    mode: 'SANDBOX',
    requiresEnv,
    initiate({ txRef, amountEtb, purpose }) {
      return {
        provider: code,
        txRef,
        gatewayReference: `SBX-${code}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        checkoutNote: `Sandbox ${label} checkout initialized for ${amountEtb} ETB (${purpose}). No real funds moved.`,
      };
    },
  };
}

export class PaymentService {
  constructor(webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET) {
    if (!webhookSecret) {
      if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
        throw new Error('PAYMENT_WEBHOOK_SECRET environment variable is mandatory in production');
      }
      webhookSecret = 'bloodlink-sandbox-webhook-secret-change-in-prod';
    }
    this.webhookSecret = webhookSecret;
    this.providers = new Map();
    this.registerProvider(createSandboxAdapter('TELEBIRR', 'Telebirr', 'ቴሌብር', ['TELEBIRR_APP_ID', 'TELEBIRR_APP_KEY', 'TELEBIRR_PUBLIC_KEY']));
    this.registerProvider(createSandboxAdapter('CBE_BIRR', 'CBE Birr', 'ሲቢኢ ብር', ['CBE_BIRR_MERCHANT_ID', 'CBE_BIRR_API_KEY']));
    this.registerProvider(createSandboxAdapter('BANK_TRANSFER', 'Bank Transfer', 'የባንክ ዝውውር', ['BANK_SETTLEMENT_WEBHOOK_SECRET']));
    this.registerProvider(createSandboxAdapter('CARD_GATEWAY', 'Card Payments (Gateway Only)', 'የካርድ ክፍያ (Gateway)', ['CARD_GATEWAY_SECRET_KEY', 'CARD_GATEWAY_WEBHOOK_SECRET']));
  }

  registerProvider(adapter) {
    if (!adapter || !adapter.code || typeof adapter.initiate !== 'function') {
      throw new Error('Invalid payment provider adapter');
    }
    this.providers.set(adapter.code.toUpperCase(), adapter);
  }

  listProviders() {
    return [...this.providers.values()].map(({ code, label, labelAm, mode, requiresEnv }) => ({
      code,
      label,
      labelAm,
      mode,
      requiresEnv,
    }));
  }

  assertNoSensitivePayload(payload) {
    const keys = Object.keys(payload || {});
    for (const k of keys) {
      if (FORBIDDEN_SECRET_FIELDS.test(k)) {
        throw Object.assign(new Error(`Security policy forbids submitting raw sensitive field: ${k}`), { status: 400 });
      }
    }
  }

  signEvent({ txRef, status, amountEtb }) {
    return crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${txRef}|${status}|${Number(amountEtb).toFixed(2)}`)
      .digest('hex');
  }

  verifyEventSignature({ txRef, status, amountEtb, signature }) {
    if (!signature || typeof signature !== 'string') return false;
    const expected = this.signEvent({ txRef, status, amountEtb });
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  initiatePayment({ provider, purpose, amountEtb, idempotencyKey, userId, facilityId = null, description = '', rawPayload = {}, now = new Date() }) {
    this.assertNoSensitivePayload(rawPayload);

    const providerCode = String(provider || '').toUpperCase();
    const adapter = this.providers.get(providerCode);
    if (!adapter) {
      throw new Error(`Unsupported payment provider: ${providerCode}`);
    }
    if (!ALLOWED_PAYMENT_PURPOSES.includes(purpose)) {
      throw new Error(`Invalid payment purpose. Blood donation is always free & voluntary; allowed purposes: ${ALLOWED_PAYMENT_PURPOSES.join(', ')}`);
    }
    const amount = Number(amountEtb);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      throw new Error('amountEtb must be a positive number up to 10,000,000 ETB');
    }
    if (!idempotencyKey || String(idempotencyKey).trim().length < 4) {
      throw new Error('idempotencyKey is required to prevent duplicate payments');
    }

    const txRef = `BLP-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const initResult = adapter.initiate({ txRef, amountEtb: amount, purpose });

    return {
      id: crypto.randomUUID(),
      txRef,
      idempotencyKey: String(idempotencyKey).trim(),
      userId,
      facilityId,
      provider: providerCode,
      purpose,
      amountEtb: Number(amount.toFixed(2)),
      currency: 'ETB',
      status: PAYMENT_STATUS.PENDING,
      gatewayReference: initResult.gatewayReference,
      checkoutNote: initResult.checkoutNote,
      serverSignature: null,
      isSandbox: true,
      description: String(description || '').slice(0, 240),
      refundReason: null,
      refundedAt: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }
}
