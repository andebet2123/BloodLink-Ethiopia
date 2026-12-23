-- BloodLink Ethiopia - Migration 004: Persistent Notifications & Offline Sync Idempotency
-- 100% additive & non-destructive.
-- Rollback plan:
--   DROP TABLE IF EXISTS sync_idempotency_log;
--   DROP TABLE IF EXISTS app_notifications;

-- 1. Role- & user-scoped notifications for all 9 platform roles (Admin, Super Admin, Staff, Donor, Requester, Volunteer)
CREATE TABLE IF NOT EXISTS app_notifications (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipient_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  recipient_role    user_role,
  kind              VARCHAR(40) NOT NULL DEFAULT 'INFO',
  title             VARCHAR(180) NOT NULL,
  title_am          VARCHAR(180) NOT NULL,
  body              TEXT NOT NULL,
  body_am           TEXT NOT NULL,
  read_by_user_ids  UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  privacy_verified  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_notifications_recipient_user ON app_notifications (recipient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_notifications_recipient_role ON app_notifications (recipient_role, created_at DESC);

-- 2. Persistent idempotency ledger for mobile OfflineSyncQueue batch replay
CREATE TABLE IF NOT EXISTS sync_idempotency_log (
  idempotency_key   VARCHAR(160) PRIMARY KEY,
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  method            VARCHAR(10) NOT NULL,
  path              VARCHAR(255) NOT NULL,
  response_status   INT NOT NULL,
  response_json     JSONB NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_idempotency_user ON sync_idempotency_log (user_id, created_at DESC);
