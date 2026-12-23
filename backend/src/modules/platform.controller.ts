import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  PUBLIC_REGISTERABLE_ROLES,
  ROLES,
  isSuperAdminRole,
  hashPassword,
} from '../core/auth-and-security.mjs';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';
import { RedisService } from '../infrastructure/redis.service.js';

@Controller('platform')
export class PlatformController {
  constructor(
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('roles')
  listRoles() {
    return {
      roles: Object.values(ROLES),
      publicRegisterableRoles: PUBLIC_REGISTERABLE_ROLES,
    };
  }

  @Post('check-privilege')
  checkPrivilege(@Body() body: { role: string }) {
    return {
      role: body.role,
      isSuperAdmin: isSuperAdminRole(body.role),
      canSelfRegister: PUBLIC_REGISTERABLE_ROLES.includes(body.role),
    };
  }

  // SEC-03: Protect CPU-intensive scrypt endpoint — disabled in prod, SUPER_ADMIN + rate limit otherwise.
  @Post('password-hash-check')
  async checkPasswordPolicy(@Req() req: Request, @Body() body: { password: string }) {
    if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
      throw new NotFoundException('Endpoint disabled in production');
    }
    const actor = await this.auth.authenticateRequest(req);
    if (!isSuperAdminRole(actor.role)) {
      this.auth.requireAnyRole(actor, ['SUPER_ADMIN']);
    }
    const limit = await this.redis.checkRateLimit('platform-hash-check', actor.id, 5, 60_000);
    if (!limit.allowed) {
      throw new BadRequestException(`Too many requests. Retry in ${limit.retryAfterSeconds}s`);
    }
    const hash = hashPassword(body.password);
    return { ok: true, algorithm: hash.split(':')[0] };
  }
}
