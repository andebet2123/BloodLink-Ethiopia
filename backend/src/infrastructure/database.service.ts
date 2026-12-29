import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import pg from 'pg';
import { createStructuredLogger } from './logger.mjs';

const { Pool } = pg;

const SSL_QUERY_PARAMS = ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'] as const;

/**
 * Normalizes a PEM CA certificate provided via environment variable (supports
 * real multi-line PEM, single-line `\n`-escaped values, and accidental wrapping quotes).
 * Never logs or echoes certificate contents.
 */
export function normalizeCaCertificate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let normalized = raw.trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }
  normalized = normalized
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return undefined;
  if (!normalized.includes('-----BEGIN CERTIFICATE-----') || !normalized.includes('-----END CERTIFICATE-----')) {
    throw new Error('Invalid PG_CA_CERT: expected a PEM-encoded certificate.');
  }
  return normalized;
}

/**
 * Strips SSL query parameters from DATABASE_URL so pg-connection-string cannot
 * silently override Pool's explicit TLS configuration or emit deprecated sslmode warnings.
 * Never echoes rawUrl (which contains credentials) on parse failure.
 */
export function buildSanitizedConnectionString(rawUrl: string): string {
  let connectionUrl: URL;
  try {
    connectionUrl = new URL(rawUrl);
  } catch {
    throw new Error('Invalid DATABASE_URL: expected a valid PostgreSQL connection URL.');
  }
  for (const key of SSL_QUERY_PARAMS) {
    connectionUrl.searchParams.delete(key);
  }
  return connectionUrl.toString();
}

/**
 * Builds a strict PostgreSQL Pool configuration from environment variables.
 * Keeps `rejectUnauthorized: true` whenever SSL is enabled.
 */
export function buildPgPoolConfig(env: NodeJS.ProcessEnv = process.env): pg.PoolConfig | null {
  const url = env.DATABASE_URL;
  if (!url) return null;

  const sslEnabled = String(env.PG_SSL || '').toLowerCase() === 'true';
  const isProduction = String(env.NODE_ENV || '').toLowerCase() === 'production';
  const ca = normalizeCaCertificate(env.PG_CA_CERT);

  if (sslEnabled && isProduction && !ca) {
    throw new Error('PG_CA_CERT is required when PostgreSQL SSL is enabled in production.');
  }

  return {
    connectionString: buildSanitizedConnectionString(url),
    max: Number(env.PG_POOL_MAX || 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: sslEnabled ? { ...(ca ? { ca } : {}), rejectUnauthorized: true } : undefined,
  };
}

export interface DbSecurityContext {
  userId?: string | null;
  role?: string | null;
  facilityId?: string | null;
}

/**
 * Sets transaction-local PostgreSQL session GUCs used by RLS policies (`006_db_security_rls.sql`).
 * MUST be called inside an explicit BEGIN...COMMIT block.
 * Parameterized `set_config(..., true)` prevents SQL injection and guarantees automatic reset
 * on COMMIT/ROLLBACK so pooled connections can never leak security context across requests.
 */
export async function applySecurityContextTx(
  client: pg.PoolClient,
  ctx: DbSecurityContext,
): Promise<void> {
  await client.query(
    `SELECT
       set_config('app.current_user_id', $1, true),
       set_config('app.current_role', $2, true),
       set_config('app.current_facility_id', $3, true)`,
    [ctx.userId || '', ctx.role || '', ctx.facilityId || ''],
  );
}

/**
 * Maps an AuthUser-like object into a minimal DbSecurityContext.
 */
export function toDbSecurityContext(actor: {
  id?: string | null;
  role?: string | null;
  facilityId?: string | null;
}): DbSecurityContext {
  return {
    userId: actor.id || null,
    role: actor.role || null,
    facilityId: actor.facilityId || null,
  };
}

const REQUIRED_SCHEMA_TABLES = [
  'facilities',
  'users',
  'blood_compatibility',
  'donor_profiles',
  'mobile_drives',
  'blood_requests',
  'blood_units',
  'system_settings',
  'volunteer_registrations',
  'app_notifications',
  'payment_webhook_events',
] as const;

/**
 * Pure helper that evaluates a single schema-check row returned by PostgreSQL.
 */
export function evaluateSchemaReadiness(
  row: Record<string, unknown> | undefined,
): { ok: boolean; missingTables: string[] } {
  const missingTables = REQUIRED_SCHEMA_TABLES.filter((table) => !row || row[table] !== true);
  return { ok: missingTables.length === 0, missingTables };
}

/**
 * Production PostgreSQL + PostGIS Pool with transaction helper & graceful shutdown cleanup.
 * Never silently falls back to an in-memory store or disables TLS verification.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = createStructuredLogger('bloodlink-db');
  private pool: pg.Pool | null = null;

  constructor() {
    const config = buildPgPoolConfig(process.env);
    if (config) {
      this.pool = new Pool(config);
      this.pool.on('error', (err) => {
        this.logger.error('PostgreSQL pool idle client error', { error: err.message });
      });
    }
  }

  isConfigured(): boolean {
    return this.pool !== null;
  }

  private requirePool(): pg.Pool {
    if (!this.pool) {
      throw new ServiceUnavailableException('PostgreSQL database unavailable: DATABASE_URL is required.');
    }
    return this.pool;
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<T>> {
    return this.requirePool().query<T>(text, params);
  }

  async checkReadiness(): Promise<{
    ok: boolean;
    latencyMs?: number;
    schemaOk?: boolean;
    missingTables?: string[];
    error?: string;
  }> {
    if (!this.pool) {
      return { ok: false, error: 'DATABASE_URL not configured' };
    }
    const start = Date.now();
    try {
      const projection = REQUIRED_SCHEMA_TABLES.map(
        (table) => `to_regclass('public.${table}') IS NOT NULL AS "${table}"`,
      ).join(', ');
      const res = await this.pool.query(`SELECT ${projection}`);
      const latencyMs = Date.now() - start;
      const schema = evaluateSchemaReadiness(res.rows[0]);
      if (!schema.ok) {
        return {
          ok: false,
          latencyMs,
          schemaOk: false,
          missingTables: schema.missingTables,
          error: `Schema migrations missing required table(s): ${schema.missingTables.join(', ')}`,
        };
      }
      return { ok: true, latencyMs, schemaOk: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'DB readiness check failed' };
    }
  }

  async withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const pool = this.requirePool();
    const client = await pool.connect();
    let destroyClient = false;
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        destroyClient = true;
      }
      throw err;
    } finally {
      client.release(destroyClient);
    }
  }

  /**
   * Executes work inside an explicit transaction with transaction-local RLS session context.
   * On rollback failure, destroys the client socket so tainted state never returns to the pool.
   */
  async withSecurityContext<T>(
    ctx: DbSecurityContext,
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    return this.withTransaction(async (client) => {
      await applySecurityContextTx(client, ctx);
      return fn(client);
    });
  }

  async queryWithContext<T extends pg.QueryResultRow = pg.QueryResultRow>(
    ctx: DbSecurityContext,
    text: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<T>> {
    return this.withSecurityContext(ctx, (client) => client.query<T>(text, params));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}
