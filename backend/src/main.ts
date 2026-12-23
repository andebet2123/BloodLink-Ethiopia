import 'reflect-metadata';
import expressPkg from 'express';
import type { Request, Response } from 'express';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { assertValidRuntimeConfig } from './infrastructure/config.mjs';
import { createStructuredLogger } from './infrastructure/logger.mjs';

const expressMod = expressPkg as unknown as {
  json: (opts: { limit: string }) => unknown;
  urlencoded: (opts: { extended: boolean; limit: string }) => unknown;
};

async function bootstrap() {
  const logger = createStructuredLogger('bloodlink-nestjs');
  const cfg = assertValidRuntimeConfig(process.env);

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
    bodyParser: false,
  });
  const expressApp = app.getHttpAdapter().getInstance();

  // SEC-16: Suppress framework fingerprint and enforce backend security headers directly
  expressApp.disable('x-powered-by');
  expressApp.use((_req: Request, res: Response, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (cfg.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    }
    next();
  });

  // SEC-14: Configure trust proxy safely behind single reverse proxy (Nginx)
  const rawTrustProxy = process.env.TRUST_PROXY;
  if (rawTrustProxy !== undefined) {
    const parsed = rawTrustProxy === 'true' ? 1 : rawTrustProxy === 'false' ? false : Number(rawTrustProxy);
    expressApp.set('trust proxy', Number.isFinite(parsed as number) ? parsed : false);
  } else if (cfg.isProduction) {
    expressApp.set('trust proxy', 1);
  }

  // SEC-17: Explicit route-specific JSON body limits (4 MB avatar only, 1 MB default)
  expressApp.use('/api/v1/profile/avatar', expressMod.json({ limit: '4mb' }));
  expressApp.use(expressMod.json({ limit: '1mb' }));
  expressApp.use(expressMod.urlencoded({ extended: true, limit: '256kb' }));

  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  // Strict CORS allowlist in production; open only in explicit local dev
  app.enableCors({
    origin: cfg.isProduction ? cfg.corsOrigins : (cfg.corsOrigins.length > 0 ? cfg.corsOrigins : true),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'X-BloodLink-Signature',
      'X-BloodLink-Event-Id',
      'X-BloodLink-Timestamp',
    ],
  });

  // SEC-10: Runtime DTO whitelist enforcement via class-validator / class-transformer
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // Disable Swagger UI by default in production unless explicitly opted in
  if (!cfg.isProduction || process.env.ENABLE_SWAGGER === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('BloodLink Ethiopia REST API')
      .setDescription('Blood Donation Management System API (PostGIS + FEFO + PDPP Proc. 1321/2024)')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.listen(cfg.port);
  logger.info('BloodLink Ethiopia NestJS API started', {
    port: cfg.port,
    nodeEnv: cfg.nodeEnv,
    paymentMode: cfg.paymentMode,
  });
}

bootstrap().catch((err) => {
  const logger = createStructuredLogger('bloodlink-nestjs');
  logger.error('Fatal startup failure', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
