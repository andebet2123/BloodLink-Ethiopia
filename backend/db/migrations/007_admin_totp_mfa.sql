-- Additive migration: SEC-18 Admin/Super Admin TOTP MFA support
-- Safe for existing deployments: defaults mfa_enabled = FALSE so existing sessions keep working.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS mfa_recovery_hashes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS mfa_enrolled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_mfa_enabled ON users (role, mfa_enabled) WHERE deleted_at IS NULL;
