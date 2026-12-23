-- BloodLink Ethiopia - Migration 006: Database Security Hardening (SEC-06)
-- Strictly additive & non-destructive:
--   1. Pins search_path on trigger functions.
--   2. Makes audit_logs strictly append-only (UPDATE/DELETE rejected via trigger).
--   3. Enables Row-Level Security (RLS) policies on sensitive multi-tenant/PII tables.
--   4. Creates least-privilege `bloodlink_app` role (NOLOGIN template; assign password via secret manager).
-- Rollback plan:
--   DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
--   DROP FUNCTION IF EXISTS prevent_audit_log_mutation();
--   ALTER TABLE donor_profiles DISABLE ROW LEVEL SECURITY;
--   ALTER TABLE blood_requests DISABLE ROW LEVEL SECURITY;
--   ALTER TABLE blood_units DISABLE ROW LEVEL SECURITY;
--   ALTER TABLE payments DISABLE ROW LEVEL SECURITY;
--   ALTER TABLE app_notifications DISABLE ROW LEVEL SECURITY;

-- 1. Pin search_path on existing trigger functions (prevents search_path hijacking)
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_last_super_admin_removal()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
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
$$;

-- 2. Immutable append-only audit_logs trigger
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % operations are forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- 3. Enable Row-Level Security (RLS) on sensitive tables
ALTER TABLE donor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE blood_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE blood_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_notifications ENABLE ROW LEVEL SECURITY;

-- Policies enforce scoping via transaction-local session GUCs (app.current_role, app.current_user_id, app.current_facility_id).
-- National roles (SUPER_ADMIN, SYSTEM_ADMIN, ADMIN) have scoped administrative visibility.
DROP POLICY IF EXISTS donor_profiles_isolation ON donor_profiles;
CREATE POLICY donor_profiles_isolation ON donor_profiles
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'BLOOD_BANK_STAFF', 'MEDICAL_STAFF', 'LAB_TECH')
    OR user_id::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS blood_requests_isolation ON blood_requests;
CREATE POLICY blood_requests_isolation ON blood_requests
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN')
    OR hospital_facility_id::text = current_setting('app.current_facility_id', true)
    OR blood_bank_facility_id::text = current_setting('app.current_facility_id', true)
    OR requester_user_id::text = current_setting('app.current_user_id', true)
    OR created_by::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS blood_units_isolation ON blood_units;
CREATE POLICY blood_units_isolation ON blood_units
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN')
    OR facility_id::text = current_setting('app.current_facility_id', true)
  );

DROP POLICY IF EXISTS payments_isolation ON payments;
CREATE POLICY payments_isolation ON payments
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN')
    OR user_id::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS app_notifications_isolation ON app_notifications;
CREATE POLICY app_notifications_isolation ON app_notifications
  FOR ALL
  USING (
    current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
    OR recipient_user_id::text = current_setting('app.current_user_id', true)
    OR recipient_role::text = current_setting('app.current_role', true)
  );

-- 4. Least-privilege runtime role template (no superuser, no schema DDL, append-only audit_logs)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bloodlink_app') THEN
    CREATE ROLE bloodlink_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO bloodlink_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bloodlink_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM bloodlink_app;
GRANT SELECT, INSERT ON audit_logs TO bloodlink_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bloodlink_app;
