-- BloodLink Ethiopia - Migration 008: Least-Privilege RLS Context Helpers & Special Flows
-- Strictly additive & idempotent. Does NOT add broad bypass policies on any RLS table.
-- Purpose: allow the non-owner, non-superuser, NOBYPASSRLS runtime role (`bloodlink_app`)
-- to execute the four server-controlled special flows safely while keeping all 5 RLS
-- isolation policies active:
--   1. Public overview aggregate counts (zero PII, zero row IDs)
--   2. Contact-generated admin notifications (DB-enforced PDPP privacy guard)
--   3. Cross-user / server-generated notifications (DB-enforced PDPP privacy guard)
--   4. HMAC-verified payment webhook lookup & atomic state-guarded transition

-- 1. Public Overview Aggregate Counts (zero PII)
CREATE OR REPLACE FUNCTION get_public_overview_counts()
RETURNS TABLE (
  "facilitiesCount"        INT,
  "activeCampaignsCount"   INT,
  "availableUnitsCount"    INT,
  "verifiedDonorsCount"    INT,
  "openRequestsCount"      INT,
  "totalVerifiedDonations" INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT COUNT(*)::int FROM public.facilities WHERE deleted_at IS NULL AND is_active = TRUE),
    (SELECT COUNT(*)::int FROM public.mobile_drives WHERE status IN ('PLANNED', 'ACTIVE')),
    (SELECT COUNT(*)::int FROM public.blood_units WHERE status = 'AVAILABLE' AND tti_overall_status = 'NEGATIVE' AND expires_at > NOW()),
    (SELECT COUNT(*)::int FROM public.donor_profiles WHERE blood_type_verified = TRUE AND anonymised_at IS NULL),
    (SELECT COUNT(*)::int FROM public.blood_requests WHERE status NOT IN ('FULFILLED', 'CANCELLED')),
    (SELECT COALESCE(SUM(total_verified_donations), 0)::int FROM public.donor_profiles);
$$;

-- 2. Public Aggregate Available Blood Stock by Type (zero donor/unit IDs)
CREATE OR REPLACE FUNCTION get_public_stock_by_type()
RETURNS TABLE (
  blood_type blood_type,
  cnt        INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT bu.blood_type, COUNT(*)::int AS cnt
  FROM public.blood_units bu
  WHERE bu.status = 'AVAILABLE'
    AND bu.tti_overall_status = 'NEGATIVE'
    AND bu.expires_at > NOW()
  GROUP BY bu.blood_type;
$$;

-- 3. Privacy-Verified Server Notification Emitter (Contact, Cross-User, Admin/Role Alerts)
CREATE OR REPLACE FUNCTION emit_system_notification(
  p_recipient_user_id UUID,
  p_recipient_role    user_role,
  p_kind              VARCHAR,
  p_title             VARCHAR,
  p_title_am          VARCHAR,
  p_body              TEXT,
  p_body_am           TEXT
)
RETURNS TABLE (
  id                UUID,
  recipient_user_id UUID,
  recipient_role    user_role,
  kind              VARCHAR,
  title             VARCHAR,
  title_am          VARCHAR,
  body              TEXT,
  body_am           TEXT,
  read_by_user_ids  UUID[],
  privacy_verified  BOOLEAN,
  created_at        TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_combined TEXT;
BEGIN
  IF p_recipient_user_id IS NULL AND p_recipient_role IS NULL THEN
    RAISE EXCEPTION 'Notification recipient_user_id or recipient_role is required';
  END IF;

  v_combined := COALESCE(p_title, '') || ' ' || COALESCE(p_body, '');
  IF v_combined ~* '\y(hiv|hbv|hcv|syphilis|reactive|positive for|patient name|aids)\y' THEN
    RAISE EXCEPTION 'PDPP Privacy Guard blocked sensitive medical term in notification';
  END IF;

  RETURN QUERY
  INSERT INTO public.app_notifications (
    recipient_user_id, recipient_role, kind, title, title_am, body, body_am, privacy_verified
  )
  VALUES (
    p_recipient_user_id,
    p_recipient_role,
    COALESCE(NULLIF(p_kind, ''), 'INFO'),
    p_title,
    COALESCE(NULLIF(p_title_am, ''), p_title),
    p_body,
    COALESCE(NULLIF(p_body_am, ''), p_body),
    TRUE
  )
  RETURNING
    app_notifications.id,
    app_notifications.recipient_user_id,
    app_notifications.recipient_role,
    app_notifications.kind,
    app_notifications.title,
    app_notifications.title_am,
    app_notifications.body,
    app_notifications.body_am,
    app_notifications.read_by_user_ids,
    app_notifications.privacy_verified,
    app_notifications.created_at;
END;
$$;

-- 4. Single-Payment Row-Locked Lookup for HMAC-Verified Webhook Processing
CREATE OR REPLACE FUNCTION get_payment_for_webhook(p_tx_ref VARCHAR)
RETURNS SETOF public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_tx_ref IS NULL OR btrim(p_tx_ref) = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.payments
  WHERE tx_ref = p_tx_ref
  FOR UPDATE;
END;
$$;

-- 5. Atomic State-Guarded Payment Status Update for HMAC-Verified Webhook Processing
-- NOTE: Cryptographic HMAC-SHA256 verification runs in Node.js (where PAYMENT_WEBHOOK_SECRET
-- lives — the signing secret is intentionally NEVER stored inside PostgreSQL). This function
-- validates signature format (64-char lowercase hex SHA-256 HMAC), enforces atomic state-machine
-- guards, and fails closed if zero rows match.
CREATE OR REPLACE FUNCTION apply_webhook_payment_status(
  p_payment_id      UUID,
  p_expected_status payment_status,
  p_target_status   payment_status,
  p_signature       VARCHAR
)
RETURNS SETOF public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated public.payments%ROWTYPE;
BEGIN
  IF p_signature IS NULL OR p_signature !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid payment webhook signature format';
  END IF;

  -- Enforce terminal state safety inside the database as well as the application layer.
  IF p_expected_status IN ('SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED') THEN
    RAISE EXCEPTION 'Invalid payment webhook transition from terminal status: % -> %', p_expected_status, p_target_status;
  END IF;
  IF NOT (
    (p_expected_status = 'PENDING' AND p_target_status IN ('PROCESSING', 'SUCCESS', 'FAILED', 'CANCELLED'))
    OR (p_expected_status = 'PROCESSING' AND p_target_status IN ('SUCCESS', 'FAILED', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'Invalid payment webhook transition: % -> %', p_expected_status, p_target_status;
  END IF;

  UPDATE public.payments
  SET status = p_target_status,
      server_signature = p_signature
  WHERE id = p_payment_id
    AND status = p_expected_status
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment status mismatch or payment not found for transition % -> %', p_expected_status, p_target_status;
  END IF;

  RETURN NEXT v_updated;
END;
$$;

-- Lock down execute privileges strictly to the least-privilege runtime role.
REVOKE ALL ON FUNCTION get_public_overview_counts() FROM PUBLIC;
REVOKE ALL ON FUNCTION get_public_stock_by_type() FROM PUBLIC;
REVOKE ALL ON FUNCTION emit_system_notification(UUID, user_role, VARCHAR, VARCHAR, VARCHAR, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_payment_for_webhook(VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION apply_webhook_payment_status(UUID, payment_status, payment_status, VARCHAR) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bloodlink_app') THEN
    GRANT EXECUTE ON FUNCTION get_public_overview_counts() TO bloodlink_app;
    GRANT EXECUTE ON FUNCTION get_public_stock_by_type() TO bloodlink_app;
    GRANT EXECUTE ON FUNCTION emit_system_notification(UUID, user_role, VARCHAR, VARCHAR, VARCHAR, TEXT, TEXT) TO bloodlink_app;
    GRANT EXECUTE ON FUNCTION get_payment_for_webhook(VARCHAR) TO bloodlink_app;
    GRANT EXECUTE ON FUNCTION apply_webhook_payment_status(UUID, payment_status, payment_status, VARCHAR) TO bloodlink_app;
  END IF;
END $$;
