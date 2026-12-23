-- BloodLink Ethiopia - Migration 005: Payment Webhook Replay Protection (SEC-05)
-- Strictly additive & non-destructive.
-- Rollback plan: DROP TABLE IF EXISTS payment_webhook_events;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id        VARCHAR(160) PRIMARY KEY,
  payment_id      UUID REFERENCES payments(id) ON DELETE CASCADE,
  tx_ref          VARCHAR(64) NOT NULL,
  target_status   payment_status NOT NULL,
  signature_hash  VARCHAR(128) NOT NULL,
  event_timestamp TIMESTAMPTZ,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_tx_ref ON payment_webhook_events (tx_ref, received_at DESC);
