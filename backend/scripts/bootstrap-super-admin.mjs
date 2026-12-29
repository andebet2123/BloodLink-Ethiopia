/**
 * BloodLink Ethiopia — One-Time Restricted Super Admin Bootstrap Script
 *
 * Provisions the initial SUPER_ADMIN account strictly via:
 *   1. Explicit operator confirmation (`BOOTSTRAP_CONFIRM=YES_CREATE_INITIAL_SUPER_ADMIN`).
 *   2. Explicit target email (`BOOTSTRAP_SUPER_ADMIN_EMAIL`).
 *   3. Cryptographically verified Google ID token (`BOOTSTRAP_GOOGLE_ID_TOKEN`)
 *      matching that exact email with `email_verified === true` and immutable `sub`.
 *
 * Safety guarantees:
 *   - Idempotent: records `INITIAL_SUPER_ADMIN` in `system_bootstrap_events` (single transaction + advisory lock).
 *   - Refuses repeated privilege escalation if a bootstrap event or active SUPER_ADMIN already exists.
 *   - Never hardcodes or prints passwords, tokens, connection strings, or certificates.
 *   - Enforces verified TLS (`rejectUnauthorized: true` + `PG_CA_CERT` when `PG_SSL=true`).
 */

import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { OAuth2Client } from 'google-auth-library';
import { buildPgPoolConfig } from '../dist/infrastructure/database.service.js';
import { GoogleAuthService } from '../dist/infrastructure/google-auth.service.js';

const { Pool } = pg;

function sha256Hex(v) {
  return crypto.createHash('sha256').update(String(v)).digest('hex');
}

export async function runSuperAdminBootstrap(env = process.env, deps = {}) {
  if (env.BOOTSTRAP_CONFIRM !== 'YES_CREATE_INITIAL_SUPER_ADMIN') {
    throw new Error('Refusing to run: set BOOTSTRAP_CONFIRM=YES_CREATE_INITIAL_SUPER_ADMIN explicitly.');
  }
  const targetEmail = String(env.BOOTSTRAP_SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    throw new Error('BOOTSTRAP_SUPER_ADMIN_EMAIL must be a valid email address.');
  }
  const idToken = String(env.BOOTSTRAP_GOOGLE_ID_TOKEN || '').trim();
  if (!idToken) {
    throw new Error('BOOTSTRAP_GOOGLE_ID_TOKEN is required to cryptographically verify the Super Admin identity.');
  }

  const googleAuth = deps.googleAuth || new GoogleAuthService(deps.oauthClient || new OAuth2Client());
  const verified = await googleAuth.verifyIdToken(idToken, env);

  if (verified.email !== targetEmail) {
    throw new Error('Verified Google email does not match BOOTSTRAP_SUPER_ADMIN_EMAIL.');
  }

  const pool = deps.pool || (() => {
    const cfg = buildPgPoolConfig(env);
    if (!cfg) throw new Error('DATABASE_URL is required.');
    return new Pool(cfg);
  })();
  const ownsPool = !deps.pool;
  const allowExistingEmailLink = String(env.BOOTSTRAP_LINK_EXISTING_EMAIL || '').toLowerCase() === 'true';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize concurrent bootstrap attempts across operators/instances.
    await client.query('SELECT pg_advisory_xact_lock(88421001)');

    const existingEvent = await client.query(
      "SELECT target_user_id, completed_at FROM system_bootstrap_events WHERE event_key = 'INITIAL_SUPER_ADMIN'",
    );
    if ((existingEvent.rowCount ?? 0) > 0) {
      await client.query('COMMIT');
      return {
        status: 'ALREADY_BOOTSTRAPPED',
        userId: String(existingEvent.rows[0].target_user_id),
        message: 'Initial Super Admin bootstrap has already completed. No privileges modified.',
      };
    }

    const existingSuper = await client.query(
      `SELECT id FROM users
       WHERE role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN') AND deleted_at IS NULL
       LIMIT 1`,
    );
    if ((existingSuper.rowCount ?? 0) > 0) {
      await client.query('ROLLBACK');
      return {
        status: 'SUPER_ADMIN_EXISTS',
        userId: String(existingSuper.rows[0].id),
        message: 'An active Super Admin already exists. Bootstrap refused to prevent privilege escalation.',
      };
    }

    const bySub = await client.query('SELECT id, email, google_sub FROM users WHERE google_sub = $1 FOR UPDATE', [verified.sub]);
    const byEmail = await client.query('SELECT id, email, google_sub FROM users WHERE LOWER(email) = $1 FOR UPDATE', [verified.email]);

    let targetUserId = null;

    if ((bySub.rowCount ?? 0) > 0) {
      const u = bySub.rows[0];
      if (u.email && String(u.email).toLowerCase() !== verified.email) {
        throw new Error('Google subject is already linked to a different email address.');
      }
      const upd = await client.query(
        `UPDATE users
         SET role = 'SUPER_ADMIN',
             email = $1,
             email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             google_linked_at = COALESCE(google_linked_at, NOW()),
             is_active = TRUE,
             deleted_at = NULL,
             must_change_password = CASE WHEN password_hash IS NOT NULL THEN TRUE ELSE FALSE END
         WHERE id = $2
         RETURNING id`,
        [verified.email, u.id],
      );
      targetUserId = String(upd.rows[0].id);
    } else if ((byEmail.rowCount ?? 0) > 0) {
      const u = byEmail.rows[0];
      if (u.google_sub && u.google_sub !== verified.sub) {
        throw new Error('Target email is already linked to a different Google subject (possible takeover blocked).');
      }
      if (!allowExistingEmailLink) {
        throw new Error(
          'Existing account found for target email without Google link. Re-run with BOOTSTRAP_LINK_EXISTING_EMAIL=true only after confirming ownership.',
        );
      }
      const upd = await client.query(
        `UPDATE users
         SET role = 'SUPER_ADMIN',
             google_sub = $1,
             google_linked_at = NOW(),
             email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             is_active = TRUE,
             deleted_at = NULL,
             must_change_password = CASE WHEN password_hash IS NOT NULL THEN TRUE ELSE FALSE END
         WHERE id = $2
         RETURNING id`,
        [verified.sub, u.id],
      );
      targetUserId = String(upd.rows[0].id);
    } else {
      const ins = await client.query(
        `INSERT INTO users (
           full_name, email, phone, password_hash, role,
           email_verified, email_verified_at, google_sub, google_linked_at,
           avatar_url, preferred_locale, preferred_calendar, is_active, must_change_password
         )
         VALUES ($1, $2, NULL, NULL, 'SUPER_ADMIN', TRUE, NOW(), $3, NOW(), $4, 'en', 'GREGORIAN', TRUE, FALSE)
         RETURNING id`,
        [verified.name, verified.email, verified.sub, verified.picture],
      );
      targetUserId = String(ins.rows[0].id);
    }

    const identityHash = sha256Hex(`${verified.sub}:${verified.email}`);
    await client.query(
      `INSERT INTO system_bootstrap_events (event_key, target_user_id, identity_hash, metadata)
       VALUES ('INITIAL_SUPER_ADMIN', $1, $2, $3::jsonb)`,
      [targetUserId, identityHash, JSON.stringify({ provider: 'google', emailHash: sha256Hex(verified.email).slice(0, 16) })],
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, metadata)
       VALUES ($1::uuid, 'SUPER_ADMIN', 'SUPER_ADMIN_BOOTSTRAPPED', 'users', $1::text, $2::jsonb)`,
      [targetUserId, JSON.stringify({ method: 'google_oidc', emailHash: sha256Hex(verified.email).slice(0, 16) })],
    );

    await client.query('COMMIT');
    return {
      status: 'CREATED',
      userId: targetUserId,
      message: 'Initial Super Admin provisioned successfully using verified Google identity.',
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    if (ownsPool) await pool.end();
  }
}

// Run only when invoked directly from CLI (safe for paths containing spaces).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runSuperAdminBootstrap()
    .then((result) => {
      console.log(JSON.stringify(result));
      process.exit(0);
    })
    .catch((err) => {
      console.error(`BOOTSTRAP_ERROR: ${err instanceof Error ? err.message : 'failed'}`);
      process.exit(1);
    });
}
