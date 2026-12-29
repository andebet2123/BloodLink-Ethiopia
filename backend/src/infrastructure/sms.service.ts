import { Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { createStructuredLogger } from './logger.mjs';

export type SmsProviderName = 'afromessage' | 'twilio' | 'webhook' | 'mock' | 'disabled';

export interface SmsSendResult {
  provider: SmsProviderName;
  status: 'SENT' | 'MOCK';
  messageId: string | null;
}

export interface SendOtpInput {
  to: string;
  code: string;
  purpose: 'LOGIN' | 'REGISTER' | 'STEP_UP';
  ttlMinutes?: number;
  locale?: 'am' | 'en';
}

function buildOtpMessage(code: string, purpose: string, ttlMinutes: number, locale: 'am' | 'en'): string {
  const action =
    purpose === 'REGISTER'
      ? locale === 'am' ? 'የምዝገባ' : 'registration'
      : purpose === 'STEP_UP'
        ? locale === 'am' ? 'የማረጋገጫ' : 'security verification'
        : locale === 'am' ? 'የመግቢያ' : 'sign-in';
  if (locale === 'am') {
    return `የBloodLink Ethiopia ${action} ኮድ: ${code} (ለ${ttlMinutes} ደቂቃ ያገለግላል)። ለማንም አያጋሩ።`;
  }
  return `Your BloodLink Ethiopia ${action} code is ${code}. Valid for ${ttlMinutes} minutes. Do not share this code.`;
}

/**
 * Pluggable real SMS gateway service for Ethiopian (+251) phone OTP verification.
 * Reads credentials strictly from environment variables (never hardcoded).
 * Fails closed in production if no real SMS provider is configured or delivery fails.
 */
@Injectable()
export class SmsService {
  private readonly logger = createStructuredLogger('bloodlink-sms');
  private readonly timeoutMs = 10_000;

  private readonly fetchImpl: typeof fetch;

  constructor(@Optional() @Inject('BLOODLINK_SMS_FETCH') fetchImpl?: typeof fetch) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  resolveProvider(env: NodeJS.ProcessEnv = process.env): SmsProviderName {
    const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
    const raw = String(env.SMS_PROVIDER || '').trim().toLowerCase();
    if (raw === 'afromessage' || raw === 'twilio' || raw === 'webhook') return raw;
    if (raw === 'disabled') return 'disabled';
    if (raw === 'mock') return isProd ? 'disabled' : 'mock';
    return isProd ? 'disabled' : 'mock';
  }

  getProviderStatus(env: NodeJS.ProcessEnv = process.env): { provider: SmsProviderName; configured: boolean } {
    const provider = this.resolveProvider(env);
    if (provider === 'afromessage') return { provider, configured: Boolean(env.AFROMESSAGE_API_KEY) };
    if (provider === 'twilio') {
      return {
        provider,
        configured: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER),
      };
    }
    if (provider === 'webhook') {
      const url = String(env.SMS_WEBHOOK_URL || '');
      const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
      const validUrl = isProd ? url.startsWith('https://') : /^https?:\/\//.test(url);
      return { provider, configured: validUrl };
    }
    return { provider, configured: provider === 'mock' };
  }

  async sendOtp(input: SendOtpInput, env: NodeJS.ProcessEnv = process.env): Promise<SmsSendResult> {
    const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
    const provider = this.resolveProvider(env);
    const ttlMinutes = input.ttlMinutes ?? 5;
    const message = buildOtpMessage(input.code, input.purpose, ttlMinutes, input.locale === 'en' ? 'en' : 'am');

    if (provider === 'disabled') {
      this.logger.error('SMS delivery blocked: no real SMS provider configured', { isProd });
      throw new ServiceUnavailableException(
        'SMS verification service is not configured. Please contact the administrator.',
      );
    }

    if (provider === 'mock') {
      if (isProd) {
        throw new ServiceUnavailableException('Mock SMS delivery is forbidden in production.');
      }
      // Never log plaintext OTP codes even in development.
      this.logger.info('OTP queued via local mock SMS sink (no real SMS sent)', {
        purpose: input.purpose,
        provider: 'mock',
      });
      return { provider: 'mock', status: 'MOCK', messageId: null };
    }

    if (provider === 'afromessage') {
      return this.sendViaAfroMessage(input.to, message, env);
    }
    if (provider === 'twilio') {
      return this.sendViaTwilio(input.to, message, env);
    }
    return this.sendViaWebhook(input.to, message, input.purpose, env);
  }

  private async sendViaAfroMessage(to: string, message: string, env: NodeJS.ProcessEnv): Promise<SmsSendResult> {
    const apiKey = String(env.AFROMESSAGE_API_KEY || '').trim();
    if (!apiKey) {
      throw new ServiceUnavailableException('SMS provider credentials are missing.');
    }
    const baseUrl = String(env.AFROMESSAGE_BASE_URL || 'https://api.afromessage.com/api/send').trim();
    const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
    if (isProd && !baseUrl.startsWith('https://')) {
      throw new ServiceUnavailableException('AFROMESSAGE_BASE_URL must use HTTPS in production.');
    }
    const payload: Record<string, string> = { to, message };
    if (env.AFROMESSAGE_SENDER_ID) payload.sender = String(env.AFROMESSAGE_SENDER_ID).trim();
    if (env.AFROMESSAGE_IDENTIFIER_ID) payload.from = String(env.AFROMESSAGE_IDENTIFIER_ID).trim();

    let res: Response;
    try {
      res = await this.fetchImpl(baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.error('AfroMessage SMS request failed', {
        error: err instanceof Error ? err.message : 'network error',
      });
      throw new ServiceUnavailableException('Unable to send SMS verification code right now. Please try again.');
    }

    let body: Record<string, any> | null = null;
    try {
      body = (await res.json()) as Record<string, any>;
    } catch {
      body = null;
    }
    const ack = String(body?.acknowledge || '').toLowerCase();
    if (!res.ok || (ack && ack !== 'success')) {
      this.logger.error('AfroMessage SMS provider rejected message', { status: res.status });
      throw new ServiceUnavailableException('SMS delivery failed. Please verify your phone number and try again.');
    }
    return {
      provider: 'afromessage',
      status: 'SENT',
      messageId: body?.response?.message_id ? String(body.response.message_id) : null,
    };
  }

  private async sendViaTwilio(to: string, message: string, env: NodeJS.ProcessEnv): Promise<SmsSendResult> {
    const sid = String(env.TWILIO_ACCOUNT_SID || '').trim();
    const token = String(env.TWILIO_AUTH_TOKEN || '').trim();
    const from = String(env.TWILIO_FROM_NUMBER || '').trim();
    if (!sid || !token || !from) {
      throw new ServiceUnavailableException('SMS provider credentials are missing.');
    }
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const form = new URLSearchParams({ To: to, From: from, Body: message });

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.error('Twilio SMS request failed', {
        error: err instanceof Error ? err.message : 'network error',
      });
      throw new ServiceUnavailableException('Unable to send SMS verification code right now. Please try again.');
    }

    let body: Record<string, any> | null = null;
    try {
      body = (await res.json()) as Record<string, any>;
    } catch {
      body = null;
    }
    if (!res.ok) {
      this.logger.error('Twilio SMS provider rejected message', { status: res.status });
      throw new ServiceUnavailableException('SMS delivery failed. Please verify your phone number and try again.');
    }
    return {
      provider: 'twilio',
      status: 'SENT',
      messageId: body?.sid ? String(body.sid) : null,
    };
  }

  private async sendViaWebhook(
    to: string,
    message: string,
    purpose: string,
    env: NodeJS.ProcessEnv,
  ): Promise<SmsSendResult> {
    const url = String(env.SMS_WEBHOOK_URL || '').trim();
    const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
    if (!url || (isProd && !url.startsWith('https://')) || (!isProd && !/^https?:\/\//.test(url))) {
      throw new ServiceUnavailableException('SMS_WEBHOOK_URL must be a valid HTTPS URL in production.');
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.SMS_WEBHOOK_TOKEN) {
      headers.Authorization = `Bearer ${String(env.SMS_WEBHOOK_TOKEN).trim()}`;
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ to, message, purpose }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.error('SMS webhook request failed', {
        error: err instanceof Error ? err.message : 'network error',
      });
      throw new ServiceUnavailableException('Unable to send SMS verification code right now. Please try again.');
    }
    if (!res.ok) {
      this.logger.error('SMS webhook rejected message', { status: res.status });
      throw new ServiceUnavailableException('SMS delivery failed. Please try again later.');
    }
    let body: Record<string, any> | null = null;
    try {
      body = (await res.json()) as Record<string, any>;
    } catch {
      body = null;
    }
    return {
      provider: 'webhook',
      status: 'SENT',
      messageId: body?.messageId ? String(body.messageId) : null,
    };
  }
}
