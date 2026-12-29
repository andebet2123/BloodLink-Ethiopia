-- BloodLink Ethiopia - Migration 010: Google OAuth 2.0 / OIDC & One-Time Super Admin Bootstrap
-- Strictly additive & non-destructive.
-- Purpose:
--   1. Allow Google Sign-In users to register without a phone number initially (phone stays UNIQUE when set, still validated by chk_ethiopian_phone).
--   2. Store Google's immutable OpenID Connect subject (`google_sub`) as the authoritative federated identity key (prevents email-only takeover).
--   3. Track `email_verified_at` and `must_change_password` for secure bootstrap/reset flows.
--   4. Add one-time `system_bootstrap_events` ledger restricted away from `bloodlink_app` to prevent repeated Super Admin escalation.

ALTER TABLE users
  ALTER COLUMN phone DROP NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS google_sub VARCHAR(128) UNIQUE,
  ADD COLUMN IF NOT EXISTS google_linked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_lower_email
  ON users (LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS system_bootstrap_events (
  event_key      VARCHAR(64) PRIMARY KEY,
  target_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  identity_hash  VARCHAR(128) NOT NULL,
  metadata       JSONB NOT NULL DEFAULT '{}'::JSONB,
  completed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep bootstrap ledger strictly inaccessible to PUBLIC and runtime app role.
REVOKE ALL ON TABLE system_bootstrap_events FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bloodlink_app') THEN
    REVOKE ALL ON TABLE system_bootstrap_events FROM bloodlink_app;
  END IF;
END $$;
