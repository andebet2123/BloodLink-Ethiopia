import { Module } from '@nestjs/common';
import { HealthController } from './modules/health.controller.js';
import { PublicController } from './modules/public.controller.js';
import { AuthController } from './modules/auth.controller.js';
import { EligibilityController } from './modules/eligibility.controller.js';
import { DonorsController } from './modules/donors.controller.js';
import { FacilitiesDrivesController } from './modules/facilities-drives.controller.js';
import { RequestsInventoryController } from './modules/requests-inventory.controller.js';
import { AdminController } from './modules/admin.controller.js';
import { OpsController } from './modules/ops.controller.js';
import { PdppController } from './modules/pdpp.controller.js';
import { SyncController } from './modules/sync.controller.js';
import { PlatformController } from './modules/platform.controller.js';
import { EligibilityService } from './core/eligibility.mjs';
import { MatchingService } from './core/matching.mjs';
import { BloodCompatibilityRepository } from './core/compatibility.mjs';
import { InventoryFefoService } from './core/inventory.mjs';
import { AuthTokenService, OtpService, QrCardService, FaydaMockService } from './core/auth-and-security.mjs';
import { PdppService } from './core/pdpp-and-badges.mjs';
import { DatabaseService } from './infrastructure/database.service.js';
import { RedisService } from './infrastructure/redis.service.js';
import { AuthGuardService } from './infrastructure/auth-guard.service.js';
import { EventsService } from './infrastructure/events.service.js';
import { SmsService } from './infrastructure/sms.service.js';
import { GoogleAuthService } from './infrastructure/google-auth.service.js';

@Module({
  controllers: [
    HealthController,
    PublicController,
    AuthController,
    EligibilityController,
    DonorsController,
    FacilitiesDrivesController,
    RequestsInventoryController,
    AdminController,
    OpsController,
    PdppController,
    SyncController,
    PlatformController,
  ],
  providers: [
    { provide: EligibilityService, useFactory: () => new EligibilityService() },
    { provide: BloodCompatibilityRepository, useFactory: () => new BloodCompatibilityRepository() },
    {
      provide: MatchingService,
      useFactory: (repo: BloodCompatibilityRepository) => new MatchingService(repo),
      inject: [BloodCompatibilityRepository],
    },
    { provide: InventoryFefoService, useFactory: () => new InventoryFefoService() },
    { provide: AuthTokenService, useFactory: () => new AuthTokenService() },
    { provide: OtpService, useFactory: () => new OtpService() },
    { provide: QrCardService, useFactory: () => new QrCardService() },
    { provide: FaydaMockService, useFactory: () => new FaydaMockService() },
    { provide: PdppService, useFactory: () => new PdppService() },
    DatabaseService,
    RedisService,
    AuthGuardService,
    EventsService,
    SmsService,
    GoogleAuthService,
  ],
})
export class AppModule {}
