import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import crypto from 'node:crypto';
import type { Response } from 'express';
import { RedisService } from './redis.service.js';
import { redactSensitive } from './logger.mjs';

const SSE_CHANNEL = 'bloodlink:sse-events';

/**
 * Multi-instance Server-Sent Events (SSE) transport fanout.
 * - Immediately pushes to local subscribers.
 * - Publishes redacted event envelope to Redis Pub/Sub so sibling NestJS instances deliver to their SSE clients.
 * - Holds NO business state; PostgreSQL remains the sole source of truth.
 */
@Injectable()
export class EventsService implements OnModuleInit {
  private readonly instanceId = crypto.randomUUID();
  private readonly clients = new Set<Response>();
  // SEC-07: Short-lived (30s) single-use opaque SSE tickets so JWTs never appear in URL query strings.
  private readonly tickets = new Map<string, { userId: string; expiresAt: number }>();

  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  issueTicket(userId: string, ttlMs = 30_000): { ticket: string; expiresInSeconds: number } {
    const now = Date.now();
    // Opportunistic sweep of expired tickets
    for (const [k, v] of this.tickets.entries()) {
      if (v.expiresAt <= now) this.tickets.delete(k);
    }
    const ticket = crypto.randomBytes(24).toString('hex');
    this.tickets.set(ticket, { userId, expiresAt: now + ttlMs });
    return { ticket, expiresInSeconds: Math.round(ttlMs / 1000) };
  }

  consumeTicket(ticket: string | undefined | null): string | null {
    if (!ticket) return null;
    const rec = this.tickets.get(ticket);
    if (!rec) return null;
    this.tickets.delete(ticket); // single-use
    if (rec.expiresAt <= Date.now()) return null;
    return rec.userId;
  }

  async onModuleInit(): Promise<void> {
    await this.redis.subscribe(SSE_CHANNEL, (raw) => {
      try {
        const envelope = JSON.parse(raw) as { originInstanceId?: string; event?: Record<string, unknown> };
        if (!envelope || envelope.originInstanceId === this.instanceId || !envelope.event) return;
        this.deliverLocal(String(envelope.event.type || 'update'), redactSensitive(envelope.event) as Record<string, unknown>);
      } catch {
        // Ignore malformed Pub/Sub frames safely
      }
    });
  }

  addClient(res: Response): void {
    this.clients.add(res);
  }

  removeClient(res: Response): void {
    this.clients.delete(res);
  }

  private deliverLocal(eventType: string, event: Record<string, unknown>): void {
    const id = String(event.id || crypto.randomUUID());
    const frame = `id: ${id}\nevent: ${eventType}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(frame);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  broadcast(eventType: string, payload: Record<string, unknown> = {}): void {
    const safePayload = redactSensitive(payload) as Record<string, unknown>;
    const event = {
      id: crypto.randomUUID(),
      type: eventType,
      timestampUtc: new Date().toISOString(),
      ...safePayload,
    };
    this.deliverLocal(eventType, event);
    void this.redis.publish(
      SSE_CHANNEL,
      JSON.stringify({ originInstanceId: this.instanceId, event }),
    );
  }
}
