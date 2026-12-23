import { Controller, Get, Inject, Query, ServiceUnavailableException } from '@nestjs/common';
import { gregorianToEthiopian } from '../core/localization.mjs';
import { DatabaseService } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';

@Controller()
export class HealthController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'bloodlink-ethiopia-api',
      timestampUtc: new Date().toISOString(),
    };
  }

  @Get('health/live')
  live() {
    return {
      status: 'live',
      uptimeSeconds: Math.round(process.uptime()),
      timestampUtc: new Date().toISOString(),
    };
  }

  @Get('health/ready')
  async ready() {
    const dbCheck = this.db.isConfigured()
      ? await this.db.checkReadiness()
      : { ok: process.env.NODE_ENV !== 'production', error: 'DATABASE_URL not set' };
    const redisCheck = await this.redis.checkReadiness();
    const ready = dbCheck.ok && redisCheck.ok;
    const payload = {
      status: ready ? 'ready' : 'not_ready',
      checks: { database: dbCheck, redis: redisCheck },
      timestampUtc: new Date().toISOString(),
    };
    if (!ready) {
      throw new ServiceUnavailableException(payload);
    }
    return payload;
  }

  @Get('calendar/convert')
  convertCalendar(@Query('iso') iso: string) {
    return {
      gregorianUtc: new Date(iso).toISOString(),
      ethiopian: gregorianToEthiopian(iso),
    };
  }
}
