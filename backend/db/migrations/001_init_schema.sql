-- BloodLink Ethiopia - Migration 001: Initial Schema (PostgreSQL 16/17 + PostGIS)
-- All timestamps are stored in Gregorian UTC (TIMESTAMPTZ).
-- Ethiopian calendar conversion is strictly a presentation-layer concern.
-- Privacy-first (PDPP Proclamation No. 1321/2024): no patient names are stored in requests or donor notifications.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- ============================================================================
-- ENUM TYPES
-- ============================================================================
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM (
    'DONOR',
    'BLOOD_BANK_ADMIN',
    'BLOOD_BANK_STAFF',
    'HOSPITAL_STAFF',
    'LAB_TECH',
    'SYSTEM_ADMIN'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE blood_type AS ENUM (
    'O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+', 'UNKNOWN'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE component_type AS ENUM (
    'WHOLE_BLOOD', 'RBC', 'PLATELETS', 'PLASMA', 'CRYOPRECIPITATE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE deferral_status AS ENUM (
    'ELIGIBLE', 'TEMPORARILY_DEFERRED', 'PERMANENTLY_DEFERRED', 'UNKNOWN'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE request_urgency AS ENUM ('CRITICAL', 'URGENT', 'ROUTINE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE request_status AS ENUM (
    'OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED', 'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE unit_status AS ENUM (
    'COLLECTED', 'QUARANTINE', 'AVAILABLE', 'RESERVED', 'ISSUED', 'DISCARDED', 'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE tti_status AS ENUM ('PENDING', 'NEGATIVE', 'REACTIVE', 'INDETERMINATE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE area_type AS ENUM ('URBAN', 'RURAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE facility_type AS ENUM ('BLOOD_BANK', 'HOSPITAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE appointment_status AS ENUM (
    'BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE pdpp_request_type AS ENUM (
    'DATA_EXPORT', 'DATA_DELETION', 'CONSENT_WITHDRAWAL'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE pdpp_request_status AS ENUM (
    'SUBMITTED', 'IN_REVIEW', 'COMPLETED', 'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE drive_status AS ENUM ('PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- HELPER TRIGGER FOR updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- FACILITIES (Blood Banks & Hospitals)
-- ============================================================================
CREATE TABLE IF NOT EXISTS facilities (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code              VARCHAR(32) NOT NULL UNIQUE,
  name              VARCHAR(160) NOT NULL,
  name_am           VARCHAR(160) NOT NULL,
  facility_type     facility_type NOT NULL,
  area_type         area_type NOT NULL DEFAULT 'URBAN',
  region            VARCHAR(80) NOT NULL,
  city              VARCHAR(80) NOT NULL,
  address           TEXT,
  contact_phone     VARCHAR(24),
  location          GEOGRAPHY(Point, 4326) NOT NULL,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facilities_location_gist ON facilities USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_facilities_type_region ON facilities (facility_type, region);

CREATE TRIGGER trg_facilities_updated_at
  BEFORE UPDATE ON facilities
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- USERS, OTP AUTH, & REFRESH TOKENS
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone               VARCHAR(20) NOT NULL UNIQUE,
  role                user_role NOT NULL DEFAULT 'DONOR',
  facility_id         UUID REFERENCES facilities(id) ON DELETE SET NULL,
  preferred_locale    VARCHAR(5) NOT NULL DEFAULT 'am' CHECK (preferred_locale IN ('am', 'en', 'om', 'ti')),
  preferred_calendar  VARCHAR(12) NOT NULL DEFAULT 'ETHIOPIAN' CHECK (preferred_calendar IN ('GREGORIAN', 'ETHIOPIAN')),
  fayda_ref_hash      VARCHAR(128) UNIQUE,
  fayda_verified      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  anonymised_at       TIMESTAMPTZ,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_ethiopian_phone CHECK (phone ~ '^\+251[79][0-9]{8}$' OR phone ~ '^anon_[a-f0-9]+$')
);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS otp_challenges (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone           VARCHAR(20) NOT NULL,
  otp_hash        VARCHAR(128) NOT NULL,
  purpose         VARCHAR(24) NOT NULL DEFAULT 'LOGIN' CHECK (purpose IN ('LOGIN', 'REGISTER', 'STEP_UP')),
  attempts        INT NOT NULL DEFAULT 0,
  max_attempts    INT NOT NULL DEFAULT 5,
  expires_at      TIMESTAMPTZ NOT NULL,
  consumed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_phone_active ON otp_challenges (phone, expires_at DESC) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      VARCHAR(128) NOT NULL UNIQUE,
  device_id       VARCHAR(120),
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ,
  replaced_by_id  UUID REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id, expires_at DESC);

-- ============================================================================
-- CONFIGURABLE ELIGIBILITY RULES (No hardcoded thresholds)
-- ============================================================================
CREATE TABLE IF NOT EXISTS eligibility_rules (
  id                            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  version                       INT NOT NULL UNIQUE,
  is_active                     BOOLEAN NOT NULL DEFAULT FALSE,
  min_age_years                 INT NOT NULL DEFAULT 18 CHECK (min_age_years BETWEEN 16 AND 25),
  max_age_years                 INT NOT NULL DEFAULT 65 CHECK (max_age_years BETWEEN 55 AND 75),
  min_weight_kg                 NUMERIC(5,2) NOT NULL DEFAULT 45.00 CHECK (min_weight_kg >= 40),
  min_hb_male_gdl               NUMERIC(4,2) NOT NULL DEFAULT 13.00,
  min_hb_female_gdl             NUMERIC(4,2) NOT NULL DEFAULT 12.00,
  interval_days_male            INT NOT NULL DEFAULT 90 CHECK (interval_days_male >= 56),
  interval_days_female          INT NOT NULL DEFAULT 120 CHECK (interval_days_female >= 56),
  temp_deferral_tattoo_days     INT NOT NULL DEFAULT 180,
  temp_deferral_surgery_days    INT NOT NULL DEFAULT 180,
  temp_deferral_fever_days      INT NOT NULL DEFAULT 14,
  temp_deferral_medication_days INT NOT NULL DEFAULT 14,
  temp_deferral_pregnancy_days  INT NOT NULL DEFAULT 270,
  urban_radius_km               NUMERIC(6,2) NOT NULL DEFAULT 10.00,
  rural_radius_km               NUMERIC(6,2) NOT NULL DEFAULT 50.00,
  anti_fatigue_hours            INT NOT NULL DEFAULT 72,
  rbc_expiry_alert_days         INT NOT NULL DEFAULT 3,
  platelet_expiry_alert_days    INT NOT NULL DEFAULT 1,
  wave_sizes                    INT[] NOT NULL DEFAULT ARRAY[25, 50, 100],
  notes                         TEXT,
  updated_by                    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_eligibility_single_active ON eligibility_rules (is_active) WHERE is_active = TRUE;

-- ============================================================================
-- BLOOD COMPATIBILITY LOOKUP TABLE (No hardcoded if-chains)
-- ============================================================================
CREATE TABLE IF NOT EXISTS blood_compatibility (
  recipient_blood_type  blood_type NOT NULL CHECK (recipient_blood_type <> 'UNKNOWN'),
  donor_blood_type      blood_type NOT NULL CHECK (donor_blood_type <> 'UNKNOWN'),
  component_type        component_type NOT NULL,
  is_compatible         BOOLEAN NOT NULL,
  priority_rank         INT NOT NULL CHECK (priority_rank BETWEEN 1 AND 8),
  PRIMARY KEY (recipient_blood_type, donor_blood_type, component_type)
);

CREATE INDEX IF NOT EXISTS idx_compat_lookup ON blood_compatibility (recipient_blood_type, component_type, priority_rank) WHERE is_compatible = TRUE;

-- ============================================================================
-- DONOR PROFILES & SELF-SCREENINGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS donor_profiles (
  user_id                   UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  donor_code                VARCHAR(32) NOT NULL UNIQUE,
  full_name                 VARCHAR(160) NOT NULL,
  date_of_birth             DATE NOT NULL,
  sex                       CHAR(1) NOT NULL CHECK (sex IN ('M', 'F')),
  weight_kg                 NUMERIC(5,2),
  last_hemoglobin_gdl       NUMERIC(4,2),
  self_reported_blood_type  blood_type NOT NULL DEFAULT 'UNKNOWN',
  verified_blood_type       blood_type NOT NULL DEFAULT 'UNKNOWN',
  blood_type_verified       BOOLEAN NOT NULL DEFAULT FALSE,
  deferral_status           deferral_status NOT NULL DEFAULT 'UNKNOWN',
  deferral_reason_codes     TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  deferred_until            TIMESTAMPTZ,
  last_donation_at          TIMESTAMPTZ,
  total_verified_donations  INT NOT NULL DEFAULT 0 CHECK (total_verified_donations >= 0),
  home_area_type            area_type NOT NULL DEFAULT 'URBAN',
  home_location             GEOGRAPHY(Point, 4326),
  last_notification_at      TIMESTAMPTZ,
  fcm_token                 TEXT,
  qr_public_token           VARCHAR(128) NOT NULL UNIQUE,
  anonymised_at             TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_verified_type_flag CHECK (
    (blood_type_verified = FALSE) OR (verified_blood_type <> 'UNKNOWN')
  )
);

CREATE INDEX IF NOT EXISTS idx_donor_location_gist ON donor_profiles USING GIST (home_location);
CREATE INDEX IF NOT EXISTS idx_donor_match_filter ON donor_profiles (verified_blood_type, deferral_status, last_notification_at) WHERE anonymised_at IS NULL;

CREATE TRIGGER trg_donor_profiles_updated_at
  BEFORE UPDATE ON donor_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS donor_screenings (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  donor_id              UUID NOT NULL REFERENCES donor_profiles(user_id) ON DELETE CASCADE,
  rules_version         INT NOT NULL REFERENCES eligibility_rules(version),
  responses             JSONB NOT NULL,
  computed_status       deferral_status NOT NULL,
  deferral_reason_codes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  deferred_until        TIMESTAMPTZ,
  idempotency_key       VARCHAR(128) UNIQUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_donor_screenings_donor ON donor_screenings (donor_id, created_at DESC);

-- ============================================================================
-- MOBILE DRIVES & APPOINTMENTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS mobile_drives (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  facility_id     UUID NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
  title           VARCHAR(160) NOT NULL,
  title_am        VARCHAR(160) NOT NULL,
  venue           VARCHAR(200) NOT NULL,
  area_type       area_type NOT NULL DEFAULT 'URBAN',
  location        GEOGRAPHY(Point, 4326) NOT NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  ends_at         TIMESTAMPTZ NOT NULL,
  capacity        INT NOT NULL CHECK (capacity > 0),
  booked_count    INT NOT NULL DEFAULT 0 CHECK (booked_count >= 0),
  status          drive_status NOT NULL DEFAULT 'PLANNED',
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_drive_time CHECK (ends_at > starts_at),
  CONSTRAINT chk_drive_capacity CHECK (booked_count <= capacity)
);

CREATE INDEX IF NOT EXISTS idx_drives_location_gist ON mobile_drives USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_drives_starts ON mobile_drives (starts_at, status);

CREATE TRIGGER trg_mobile_drives_updated_at
  BEFORE UPDATE ON mobile_drives
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS appointments (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  donor_id              UUID NOT NULL REFERENCES donor_profiles(user_id) ON DELETE CASCADE,
  facility_id           UUID NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
  drive_id              UUID REFERENCES mobile_drives(id) ON DELETE SET NULL,
  scheduled_at          TIMESTAMPTZ NOT NULL,
  status                appointment_status NOT NULL DEFAULT 'BOOKED',
  qr_checkin_token      VARCHAR(128) NOT NULL UNIQUE,
  checked_in_at         TIMESTAMPTZ,
  checked_in_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at          TIMESTAMPTZ,
  cancellation_reason   TEXT,
  idempotency_key       VARCHAR(128) UNIQUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_donor ON appointments (donor_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_facility ON appointments (facility_id, scheduled_at);

CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- BLOOD REQUESTS (Privacy-first: patient_ref_code only, NO patient names)
-- ============================================================================
CREATE TABLE IF NOT EXISTS blood_requests (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  request_code          VARCHAR(32) NOT NULL UNIQUE,
  hospital_facility_id  UUID NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
  blood_bank_facility_id UUID REFERENCES facilities(id) ON DELETE SET NULL,
  urgency               request_urgency NOT NULL,
  blood_type            blood_type NOT NULL CHECK (blood_type <> 'UNKNOWN'),
  component_type        component_type NOT NULL,
  units_requested       INT NOT NULL CHECK (units_requested > 0),
  units_reserved        INT NOT NULL DEFAULT 0 CHECK (units_reserved >= 0),
  units_issued          INT NOT NULL DEFAULT 0 CHECK (units_issued >= 0),
  status                request_status NOT NULL DEFAULT 'OPEN',
  patient_ref_code      VARCHAR(48) NOT NULL,
  ward_label            VARCHAR(80),
  needed_by             TIMESTAMPTZ NOT NULL,
  created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_request_units CHECK (units_reserved + units_issued <= units_requested)
);

CREATE INDEX IF NOT EXISTS idx_requests_status_urgency ON blood_requests (status, urgency, needed_by);

CREATE TRIGGER trg_blood_requests_updated_at
  BEFORE UPDATE ON blood_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- BLOOD UNITS & IMMUTABLE LIFECYCLE HISTORY (FEFO + TTI SAFETY GATE)
-- ============================================================================
CREATE TABLE IF NOT EXISTS blood_units (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  unit_code               VARCHAR(40) NOT NULL UNIQUE,
  donor_id                UUID REFERENCES donor_profiles(user_id) ON DELETE SET NULL,
  facility_id             UUID NOT NULL REFERENCES facilities(id) ON DELETE RESTRICT,
  drive_id                UUID REFERENCES mobile_drives(id) ON DELETE SET NULL,
  blood_type              blood_type NOT NULL CHECK (blood_type <> 'UNKNOWN'),
  component_type          component_type NOT NULL,
  status                  unit_status NOT NULL DEFAULT 'COLLECTED',
  volume_ml               INT NOT NULL DEFAULT 450 CHECK (volume_ml BETWEEN 150 AND 550),
  collected_at            TIMESTAMPTZ NOT NULL,
  expires_at              TIMESTAMPTZ NOT NULL,
  tti_overall_status      tti_status NOT NULL DEFAULT 'PENDING',
  tti_hiv                 tti_status NOT NULL DEFAULT 'PENDING',
  tti_hbv                 tti_status NOT NULL DEFAULT 'PENDING',
  tti_hcv                 tti_status NOT NULL DEFAULT 'PENDING',
  tti_syphilis            tti_status NOT NULL DEFAULT 'PENDING',
  tti_tested_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  tti_tested_at           TIMESTAMPTZ,
  counseling_notified_at  TIMESTAMPTZ,
  reserved_for_request_id UUID REFERENCES blood_requests(id) ON DELETE SET NULL,
  issued_at               TIMESTAMPTZ,
  discarded_reason        TEXT,
  version                 INT NOT NULL DEFAULT 1,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_unit_expiry CHECK (expires_at > collected_at),
  CONSTRAINT chk_tti_release_gate CHECK (
    status NOT IN ('AVAILABLE', 'RESERVED', 'ISSUED') OR tti_overall_status = 'NEGATIVE'
  )
);

CREATE INDEX IF NOT EXISTS idx_units_fefo_available
  ON blood_units (blood_type, component_type, expires_at ASC)
  WHERE status = 'AVAILABLE';
CREATE INDEX IF NOT EXISTS idx_units_status_expiry ON blood_units (status, expires_at ASC);

CREATE TRIGGER trg_blood_units_updated_at
  BEFORE UPDATE ON blood_units
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS unit_status_history (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  unit_id         UUID NOT NULL REFERENCES blood_units(id) ON DELETE CASCADE,
  from_status     unit_status,
  to_status       unit_status NOT NULL,
  actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  reason          TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_unit_history_unit ON unit_status_history (unit_id, created_at DESC);

-- ============================================================================
-- WAVE NOTIFICATIONS (Anti-fatigue + Privacy verified)
-- ============================================================================
CREATE TABLE IF NOT EXISTS donor_notifications (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  request_id        UUID REFERENCES blood_requests(id) ON DELETE SET NULL,
  donor_id          UUID NOT NULL REFERENCES donor_profiles(user_id) ON DELETE CASCADE,
  wave_number       INT NOT NULL DEFAULT 1 CHECK (wave_number >= 1),
  channel           VARCHAR(16) NOT NULL CHECK (channel IN ('FCM', 'SMS', 'IN_APP')),
  notification_kind VARCHAR(32) NOT NULL CHECK (notification_kind IN ('DONATION_CALL', 'APPOINTMENT_REMINDER', 'PRIVATE_COUNSELING', 'BADGE_AWARDED', 'EXPIRY_ALERT')),
  title_key         VARCHAR(80) NOT NULL,
  body_key          VARCHAR(80) NOT NULL,
  distance_km       NUMERIC(6,2),
  sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at      TIMESTAMPTZ,
  response_status   VARCHAR(20) CHECK (response_status IN ('ACCEPTED', 'DECLINED', 'NO_RESPONSE')),
  privacy_verified  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_notifications_donor_sent ON donor_notifications (donor_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_request_wave ON donor_notifications (request_id, wave_number);

-- ============================================================================
-- DONOR MILESTONE BADGES (1, 5, 10, 25, 50)
-- ============================================================================
CREATE TABLE IF NOT EXISTS donor_badges (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  donor_id          UUID NOT NULL REFERENCES donor_profiles(user_id) ON DELETE CASCADE,
  milestone_count   INT NOT NULL CHECK (milestone_count IN (1, 5, 10, 25, 50)),
  badge_code        VARCHAR(32) NOT NULL,
  certificate_code  VARCHAR(48) NOT NULL UNIQUE,
  awarded_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (donor_id, milestone_count)
);

-- ============================================================================
-- PDPP (Proclamation No. 1321/2024) CONSENTS & DATA SUBJECT REQUESTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS pdpp_consents (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type    VARCHAR(48) NOT NULL CHECK (consent_type IN ('DATA_PROCESSING', 'GEO_MATCHING', 'SMS_ALERTS', 'RESEARCH_ANONYMISED')),
  policy_version  VARCHAR(16) NOT NULL,
  granted         BOOLEAN NOT NULL,
  granted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  withdrawn_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pdpp_consents_user ON pdpp_consents (user_id, consent_type, granted_at DESC);

CREATE TABLE IF NOT EXISTS pdpp_requests (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_type        pdpp_request_type NOT NULL,
  status              pdpp_request_status NOT NULL DEFAULT 'SUBMITTED',
  export_payload_json JSONB,
  requested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  processed_at        TIMESTAMPTZ,
  notes               TEXT
);

-- ============================================================================
-- IMMUTABLE AUDIT LOGS (Append-only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role      user_role,
  action          VARCHAR(80) NOT NULL,
  resource_type   VARCHAR(48) NOT NULL,
  resource_id     VARCHAR(80),
  metadata        JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs (resource_type, resource_id);

-- ============================================================================
-- VIEWS: Live Request Progress, FEFO Available Inventory, Expiry Alerts
-- ============================================================================
CREATE OR REPLACE VIEW v_blood_request_progress AS
SELECT
  r.id,
  r.request_code,
  r.hospital_facility_id,
  r.blood_bank_facility_id,
  r.urgency,
  r.blood_type,
  r.component_type,
  r.units_requested,
  r.units_reserved,
  r.units_issued,
  ROUND(((r.units_reserved + r.units_issued)::NUMERIC / r.units_requested) * 100, 1) AS progress_percent,
  r.status,
  r.patient_ref_code,
  r.needed_by,
  r.created_at
FROM blood_requests r;

CREATE OR REPLACE VIEW v_inventory_fefo_available AS
SELECT
  u.id,
  u.unit_code,
  u.facility_id,
  f.name AS facility_name,
  u.blood_type,
  u.component_type,
  u.volume_ml,
  u.collected_at,
  u.expires_at,
  EXTRACT(EPOCH FROM (u.expires_at - NOW())) / 3600.0 AS hours_to_expiry
FROM blood_units u
JOIN facilities f ON f.id = u.facility_id
WHERE u.status = 'AVAILABLE'
  AND u.tti_overall_status = 'NEGATIVE'
  AND u.expires_at > NOW()
ORDER BY u.expires_at ASC;

CREATE OR REPLACE VIEW v_expiry_alerts AS
SELECT
  u.id,
  u.unit_code,
  u.facility_id,
  u.blood_type,
  u.component_type,
  u.status,
  u.expires_at,
  CASE
    WHEN u.component_type = 'PLATELETS' THEN 'CRITICAL_1D'
    ELSE 'WARNING_3D'
  END AS alert_level,
  ROUND((EXTRACT(EPOCH FROM (u.expires_at - NOW())) / 3600.0)::NUMERIC, 1) AS hours_remaining
FROM blood_units u
CROSS JOIN eligibility_rules er
WHERE er.is_active = TRUE
  AND u.status IN ('AVAILABLE', 'RESERVED')
  AND u.expires_at > NOW()
  AND (
    (u.component_type = 'PLATELETS' AND u.expires_at <= NOW() + make_interval(days => er.platelet_expiry_alert_days))
    OR
    (u.component_type IN ('RBC', 'WHOLE_BLOOD') AND u.expires_at <= NOW() + make_interval(days => er.rbc_expiry_alert_days))
  )
ORDER BY u.expires_at ASC;
