import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import pg from 'pg';

const { Pool } = pg;

/**
 * Production PostgreSQL + PostGIS Pool with transaction helper & graceful shutdown cleanup.
 * Never silently falls back to an in-memory store.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private pool: pg.Pool | null = null;

  constructor() {
    const url = process.env.DATABASE_URL;
    if (url) {
      this.pool = new Pool({
        connectionString: url,
        max: Number(process.env.PG_POOL_MAX || 20),
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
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

  async checkReadiness(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    if (!this.pool) {
      return { ok: false, error: 'DATABASE_URL not configured' };
    }
    const start = Date.now();
    try {
      await this.pool.query('SELECT 1');
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'DB readiness check failed' };
    }
  }

  async withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const pool = this.requirePool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}
