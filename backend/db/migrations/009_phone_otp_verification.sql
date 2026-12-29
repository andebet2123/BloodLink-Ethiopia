-- BloodLink Ethiopia - Migration 009: Secure Phone OTP Registration Verification
-- Strictly additive & idempotent. Does NOT modify existing user rows destructively.
-- Purpose:
--   1. Track verified Ethiopian phone numbers (+2519 / +2517) on users.
--   2. Store hashed verification tokens, delivery status, and abuse-tracking IP hashes on otp_challenges.
--   3. Never store plaintext OTP codes or plaintext verification tokens in PostgreSQL.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;

ALTER TABLE otp_challenges
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS verification_token_hash VARCHAR(128) UNIQUE,
  ADD COLUMN IF NOT EXISTS verification_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS request_ip_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS provider_name VARCHAR(32),
  ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS sms_status VARCHAR(24) NOT NULL DEFAULT 'PENDING';

DO $$ BEGIN
  ALTER TABLE otp_challenges
    ADD CONSTRAINT chk_otp_sms_status
    CHECK (sms_status IN ('PENDING', 'SENT', 'FAILED', 'MOCK'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_otp_phone_purpose_created
  ON otp_challenges (phone, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_otp_verification_token
  ON otp_challenges (verification_token_hash)
  WHERE verification_token_hash IS NOT NULL AND consumed_at IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bloodlink_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON otp_challenges TO bloodlink_app;
  END IF;
END $$;
