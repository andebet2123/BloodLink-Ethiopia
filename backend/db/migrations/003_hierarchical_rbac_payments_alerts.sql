-- BloodLink Ethiopia - Migration 003: Hierarchical RBAC Soft-Delete, Alert Center & Pluggable Payments
-- Additive & non-destructive. Keeps all existing tables, constraints, and PostGIS indexes intact.

-- 1. Soft-delete, avatar, and Admin facility scoping on users & facilities
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_facility_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_users_active_not_deleted ON users (role, is_active) WHERE deleted_at IS NULL;

ALTER TABLE facilities ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE facilities ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- 2. Database-level safeguard: prevent removing/deactivating/demoting the last active SUPER_ADMIN/SYSTEM_ADMIN
CREATE OR REPLACE FUNCTION prevent_last_super_admin_removal()
RETURNS TRIGGER AS $$
DECLARE
  remaining_count INT;
BEGIN
  IF OLD.role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
     AND OLD.is_active = TRUE
     AND OLD.deleted_at IS NULL
     AND (
       TG_OP = 'DELETE'
       OR NEW.role NOT IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
       OR NEW.is_active = FALSE
       OR NEW.deleted_at IS NOT NULL
     )
  THEN
    SELECT COUNT(*) INTO remaining_count
    FROM users
    WHERE role IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
      AND is_active = TRUE
      AND deleted_at IS NULL
      AND id <> OLD.id;

    IF remaining_count = 0 THEN
      RAISE EXCEPTION 'Cannot remove, deactivate, or demote the last active Super Admin';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_last_super_admin ON users;
CREATE TRIGGER trg_prevent_last_super_admin
  BEFORE UPDATE OR DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION prevent_last_super_admin_removal();

-- 3. Alert Monitoring Center Table
DO $$ BEGIN
  CREATE TYPE alert_level AS ENUM ('INFO', 'WARNING', 'CRITICAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE alert_status AS ENUM ('PENDING', 'CONFIRMED', 'RESOLVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS system_alerts (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  alert_key       VARCHAR(120) UNIQUE,
  level           alert_level NOT NULL DEFAULT 'WARNING',
  status          alert_status NOT NULL DEFAULT 'PENDING',
  category        VARCHAR(40) NOT NULL CHECK (category IN ('RARE_BLOOD', 'LOW_STOCK', 'EXPIRY_FEFO', 'EMERGENCY_REQUEST', 'PAYMENT', 'SYSTEM')),
  facility_id     UUID REFERENCES facilities(id) ON DELETE SET NULL,
  resource_type   VARCHAR(48),
  resource_id     VARCHAR(80),
  title           VARCHAR(160) NOT NULL,
  title_am        VARCHAR(160) NOT NULL,
  message         TEXT NOT NULL,
  message_am      TEXT NOT NULL,
  confirmed_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at    TIMESTAMPTZ,
  resolved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_alerts_filter ON system_alerts (level, status, created_at DESC);

CREATE TRIGGER trg_system_alerts_updated_at
  BEFORE UPDATE ON system_alerts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. Pluggable Payments Table (Voluntary Campaign Support / Operational Services ONLY)
-- NEVER stores card numbers, CVV, PINs, or bank passwords.
-- NEVER charges donors for donating blood.
DO $$ BEGIN
  CREATE TYPE payment_provider AS ENUM ('TELEBIRR', 'CBE_BIRR', 'BANK_TRANSFER', 'CARD_GATEWAY');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS payments (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tx_ref              VARCHAR(64) NOT NULL UNIQUE,
  idempotency_key     VARCHAR(128) NOT NULL UNIQUE,
  user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  facility_id         UUID REFERENCES facilities(id) ON DELETE SET NULL,
  provider            payment_provider NOT NULL,
  purpose             VARCHAR(40) NOT NULL CHECK (purpose IN ('CAMPAIGN_SUPPORT', 'OPERATIONAL_SERVICE', 'EQUIPMENT_SPONSORSHIP')),
  amount_etb          NUMERIC(12,2) NOT NULL CHECK (amount_etb > 0),
  currency            CHAR(3) NOT NULL DEFAULT 'ETB',
  status              payment_status NOT NULL DEFAULT 'PENDING',
  gateway_reference   VARCHAR(120),
  server_signature    VARCHAR(128),
  is_sandbox          BOOLEAN NOT NULL DEFAULT TRUE,
  description         TEXT,
  refund_reason       TEXT,
  refunded_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  refunded_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_status_created ON payments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_provider ON payments (provider, created_at DESC);

CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
