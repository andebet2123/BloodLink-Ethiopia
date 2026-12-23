-- BloodLink Ethiopia - Migration 002: Platform Expansion (Additive & Non-Destructive)
-- Adds full 9-role RBAC enum values, password auth fields, password reset tokens,
-- contact messages, configurable system settings, and volunteer registrations.

-- 1. Extend user_role enum without removing existing roles
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'ADMIN';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'HOSPITAL_ADMIN';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'MEDICAL_STAFF';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'REQUESTER';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'VOLUNTEER';

-- 2. Extend users table for email/password authentication & display name
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(180) UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Password reset tokens (hashed at rest)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      VARCHAR(128) NOT NULL UNIQUE,
  expires_at      TIMESTAMPTZ NOT NULL,
  consumed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_tokens (user_id, expires_at DESC)
  WHERE consumed_at IS NULL;

-- 4. Contact Us messages (public form persisted in DB)
CREATE TABLE IF NOT EXISTS contact_messages (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name            VARCHAR(140) NOT NULL,
  email           VARCHAR(180) NOT NULL,
  subject         VARCHAR(200) NOT NULL,
  message         TEXT NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED')),
  handled_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_messages_status ON contact_messages (status, created_at DESC);

CREATE TRIGGER trg_contact_messages_updated_at
  BEFORE UPDATE ON contact_messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. Configurable System Settings (managed by Super Admin)
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key     VARCHAR(64) PRIMARY KEY,
  value_json      JSONB NOT NULL,
  is_public       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Volunteer registrations linked to mobile_drives/campaigns
CREATE TABLE IF NOT EXISTS volunteer_registrations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  drive_id        UUID NOT NULL REFERENCES mobile_drives(id) ON DELETE CASCADE,
  role_note       VARCHAR(160),
  status          VARCHAR(20) NOT NULL DEFAULT 'REGISTERED' CHECK (status IN ('REGISTERED', 'CONFIRMED', 'CANCELLED', 'COMPLETED')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, drive_id)
);

-- 7. Link requester_user_id on blood_requests for Patient / Requester role ownership
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS requester_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_requests_requester ON blood_requests (requester_user_id, created_at DESC);
