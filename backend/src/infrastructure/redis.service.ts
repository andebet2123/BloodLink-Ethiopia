import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { RateLimiter } from '../core/auth-and-security.mjs';
import { RedisRespClient } from './redis-resp.mjs';
import { createStructuredLogger } from './logger.mjs';

/**
 * Multi-instance Redis Service for:
 *  - Distributed rate limiting (INCR + PEXPIRE)
 *  - Pub/Sub fanout for cross-instance SSE events
 * CRITICAL POLICY: Redis is NEVER authoritative for blood inventory, donations, requests, or payments.
 * When Redis is absent or temporarily unreachable, rate limiting falls back to a local limiter (fail-safe, never disabled).
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = createStructuredLogger('bloodlink-redis');
  private readonly redisUrl = process.env.REDIS_URL || '';
  private cmdClient: RedisRespClient | null = null;
  private subClient: RedisRespClient | null = null;
  private readonly localFallbackLimiters = new Map<string, RateLimiter>();
  private readonly subscriptions = new Map<string, Set<(message: string) => void>>();

  isConfigured(): boolean {
    return Boolean(this.redisUrl);
  }

  private getLocalLimiter(bucket: string, maxRequests: number, windowMs: number): RateLimiter {
    const key = `${bucket}:${maxRequests}:${windowMs}`;
    let lim = this.localFallbackLimiters.get(key);
    if (!lim) {
      lim = new RateLimiter({ windowMs, maxRequests });
      this.localFallbackLimiters.set(key, lim);
    }
    return lim;
  }

  private ensureCommandClient(): RedisRespClient | null {
    if (!this.redisUrl) return null;
    if (!this.cmdClient) {
      this.cmdClient = new RedisRespClient(this.redisUrl, { timeoutMs: 1500 });
    }
    return this.cmdClient;
  }

  async checkReadiness(): Promise<{ ok: boolean; mode: 'connected' | 'degraded-unavailable' | 'degraded-disabled'; note: string }> {
    if (!this.redisUrl) {
      return {
        ok: true,
        mode: 'degraded-disabled',
        note: 'REDIS_URL not set; local fallback active (non-authoritative degradation).',
      };
    }
    const client = this.ensureCommandClient();
    try {
      const pong = await client!.sendCommand(['PING']);
      if (String(pong).toUpperCase() === 'PONG') {
        return {
          ok: true,
          mode: 'connected',
          note: 'Redis reachable for distributed rate limits & SSE Pub/Sub (PostgreSQL remains authoritative).',
        };
      }
      throw new Error(`Unexpected PING reply: ${pong}`);
    } catch (err) {
      return {
        ok: true, // Non-authoritative safe degradation: DB remains authoritative
        mode: 'degraded-unavailable',
        note: `Redis temporarily unavailable (${err instanceof Error ? err.message : 'error'}); local rate-limit fallback active.`,
      };
    }
  }

  async checkRateLimit(
    bucket: string,
    identifier: string,
    maxRequests = 60,
    windowMs = 60_000,
  ): Promise<{ allowed: boolean; retryAfterSeconds?: number; backend: 'redis' | 'local-fallback' }> {
    const client = this.ensureCommandClient();
    if (client) {
      const windowBucket = Math.floor(Date.now() / windowMs);
      const redisKey = `rl:${bucket}:${identifier}:${windowBucket}`;
      try {
        const count = Number(await client.sendCommand(['INCR', redisKey]));
        if (count === 1) {
          await client.sendCommand(['PEXPIRE', redisKey, String(windowMs)]);
        }
        if (count > maxRequests) {
          const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (Date.now() % windowMs)) / 1000));
          return { allowed: false, retryAfterSeconds, backend: 'redis' };
        }
        return { allowed: true, backend: 'redis' };
      } catch (err) {
        this.logger.warn('Redis rate-limit check failed; falling back to local limiter', {
          error: err instanceof Error ? err.message : 'error',
        });
      }
    }
    const local = this.getLocalLimiter(bucket, maxRequests, windowMs).check(`${bucket}:${identifier}`);
    return { allowed: local.allowed, retryAfterSeconds: local.retryAfterSeconds, backend: 'local-fallback' };
  }

  async publish(channel: string, payload: string): Promise<boolean> {
    const client = this.ensureCommandClient();
    if (!client) return false;
    try {
      await client.sendCommand(['PUBLISH', channel, payload]);
      return true;
    } catch (err) {
      this.logger.warn('Redis publish failed; local SSE subscribers still notified', {
        channel,
        error: err instanceof Error ? err.message : 'error',
      });
      return false;
    }
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    if (!this.redisUrl) return;
    let handlers = this.subscriptions.get(channel);
    if (!handlers) {
      handlers = new Set();
      this.subscriptions.set(channel, handlers);
    }
    handlers.add(handler);

    try {
      if (!this.subClient) {
        this.subClient = new RedisRespClient(this.redisUrl, {
          timeoutMs: 2500,
          onMessage: (ch: string, msg: string) => {
            const set = this.subscriptions.get(ch);
            if (!set) return;
            for (const fn of set) fn(msg);
          },
        });
      }
      await this.subClient.subscribe(channel);
    } catch (err) {
      this.logger.warn('Redis subscribe unavailable at startup; continuing with local SSE only', {
        channel,
        error: err instanceof Error ? err.message : 'error',
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.cmdClient) {
      await this.cmdClient.close();
      this.cmdClient = null;
    }
    if (this.subClient) {
      await this.subClient.close();
      this.subClient = null;
    }
  }
}
