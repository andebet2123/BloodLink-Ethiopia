-- BloodLink Ethiopia - Seed Data (Realistic Ethiopian Context)
-- Gregorian UTC timestamps; Ethiopian calendar shown in UI layer only.

BEGIN;

-- 1. Active Configurable Eligibility Rules (v1)
INSERT INTO eligibility_rules (
  version, is_active, min_age_years, max_age_years, min_weight_kg,
  min_hb_male_gdl, min_hb_female_gdl, interval_days_male, interval_days_female,
  temp_deferral_tattoo_days, temp_deferral_surgery_days, temp_deferral_fever_days,
  temp_deferral_medication_days, temp_deferral_pregnancy_days,
  urban_radius_km, rural_radius_km, anti_fatigue_hours,
  rbc_expiry_alert_days, platelet_expiry_alert_days, wave_sizes, notes
) VALUES (
  1, TRUE, 18, 65, 45.00,
  13.00, 12.00, 90, 120,
  180, 180, 14,
  14, 270,
  10.00, 50.00, 72,
  3, 1, ARRAY[25, 50, 100],
  'Ethiopian National Blood Bank Service (ENBBS) configurable baseline rules v1'
) ON CONFLICT (version) DO NOTHING;

-- 2. Complete ABO/Rh Compatibility Lookup Table (RBC & WHOLE_BLOOD)
-- Priority 1 = exact match, higher rank = safe fallback universal/compatible match.
INSERT INTO blood_compatibility (recipient_blood_type, donor_blood_type, component_type, is_compatible, priority_rank) VALUES
  -- O- recipient
  ('O-', 'O-', 'RBC', TRUE, 1),
  -- O+ recipient
  ('O+', 'O+', 'RBC', TRUE, 1), ('O+', 'O-', 'RBC', TRUE, 2),
  -- A- recipient
  ('A-', 'A-', 'RBC', TRUE, 1), ('A-', 'O-', 'RBC', TRUE, 2),
  -- A+ recipient
  ('A+', 'A+', 'RBC', TRUE, 1), ('A+', 'A-', 'RBC', TRUE, 2), ('A+', 'O+', 'RBC', TRUE, 3), ('A+', 'O-', 'RBC', TRUE, 4),
  -- B- recipient
  ('B-', 'B-', 'RBC', TRUE, 1), ('B-', 'O-', 'RBC', TRUE, 2),
  -- B+ recipient
  ('B+', 'B+', 'RBC', TRUE, 1), ('B+', 'B-', 'RBC', TRUE, 2), ('B+', 'O+', 'RBC', TRUE, 3), ('B+', 'O-', 'RBC', TRUE, 4),
  -- AB- recipient
  ('AB-', 'AB-', 'RBC', TRUE, 1), ('AB-', 'A-', 'RBC', TRUE, 2), ('AB-', 'B-', 'RBC', TRUE, 3), ('AB-', 'O-', 'RBC', TRUE, 4),
  -- AB+ recipient (universal RBC recipient)
  ('AB+', 'AB+', 'RBC', TRUE, 1), ('AB+', 'AB-', 'RBC', TRUE, 2),
  ('AB+', 'A+', 'RBC', TRUE, 3),  ('AB+', 'A-', 'RBC', TRUE, 4),
  ('AB+', 'B+', 'RBC', TRUE, 5),  ('AB+', 'B-', 'RBC', TRUE, 6),
  ('AB+', 'O+', 'RBC', TRUE, 7),  ('AB+', 'O-', 'RBC', TRUE, 8),

  -- WHOLE_BLOOD mirrors RBC compatibility for emergency transfusion
  ('O-', 'O-', 'WHOLE_BLOOD', TRUE, 1),
  ('O+', 'O+', 'WHOLE_BLOOD', TRUE, 1), ('O+', 'O-', 'WHOLE_BLOOD', TRUE, 2),
  ('A-', 'A-', 'WHOLE_BLOOD', TRUE, 1), ('A-', 'O-', 'WHOLE_BLOOD', TRUE, 2),
  ('A+', 'A+', 'WHOLE_BLOOD', TRUE, 1), ('A+', 'A-', 'WHOLE_BLOOD', TRUE, 2), ('A+', 'O+', 'WHOLE_BLOOD', TRUE, 3), ('A+', 'O-', 'WHOLE_BLOOD', TRUE, 4),
  ('B-', 'B-', 'WHOLE_BLOOD', TRUE, 1), ('B-', 'O-', 'WHOLE_BLOOD', TRUE, 2),
  ('B+', 'B+', 'WHOLE_BLOOD', TRUE, 1), ('B+', 'B-', 'WHOLE_BLOOD', TRUE, 2), ('B+', 'O+', 'WHOLE_BLOOD', TRUE, 3), ('B+', 'O-', 'WHOLE_BLOOD', TRUE, 4),
  ('AB-', 'AB-', 'WHOLE_BLOOD', TRUE, 1), ('AB-', 'A-', 'WHOLE_BLOOD', TRUE, 2), ('AB-', 'B-', 'WHOLE_BLOOD', TRUE, 3), ('AB-', 'O-', 'WHOLE_BLOOD', TRUE, 4),
  ('AB+', 'AB+', 'WHOLE_BLOOD', TRUE, 1), ('AB+', 'AB-', 'WHOLE_BLOOD', TRUE, 2),
  ('AB+', 'A+', 'WHOLE_BLOOD', TRUE, 3),  ('AB+', 'A-', 'WHOLE_BLOOD', TRUE, 4),
  ('AB+', 'B+', 'WHOLE_BLOOD', TRUE, 5),  ('AB+', 'B-', 'WHOLE_BLOOD', TRUE, 6),
  ('AB+', 'O+', 'WHOLE_BLOOD', TRUE, 7),  ('AB+', 'O-', 'WHOLE_BLOOD', TRUE, 8),

  -- PLASMA compatibility (AB is universal plasma donor, reverse ABO rule)
  ('AB+', 'AB+', 'PLASMA', TRUE, 1), ('AB+', 'AB-', 'PLASMA', TRUE, 2),
  ('AB-', 'AB-', 'PLASMA', TRUE, 1), ('AB-', 'AB+', 'PLASMA', TRUE, 2),
  ('A+', 'A+', 'PLASMA', TRUE, 1), ('A+', 'AB+', 'PLASMA', TRUE, 2), ('A+', 'A-', 'PLASMA', TRUE, 3), ('A+', 'AB-', 'PLASMA', TRUE, 4),
  ('A-', 'A-', 'PLASMA', TRUE, 1), ('A-', 'AB-', 'PLASMA', TRUE, 2), ('A-', 'A+', 'PLASMA', TRUE, 3), ('A-', 'AB+', 'PLASMA', TRUE, 4),
  ('B+', 'B+', 'PLASMA', TRUE, 1), ('B+', 'AB+', 'PLASMA', TRUE, 2), ('B+', 'B-', 'PLASMA', TRUE, 3), ('B+', 'AB-', 'PLASMA', TRUE, 4),
  ('B-', 'B-', 'PLASMA', TRUE, 1), ('B-', 'AB-', 'PLASMA', TRUE, 2), ('B-', 'B+', 'PLASMA', TRUE, 3), ('B-', 'AB+', 'PLASMA', TRUE, 4),
  ('O+', 'O+', 'PLASMA', TRUE, 1), ('O+', 'A+', 'PLASMA', TRUE, 2), ('O+', 'B+', 'PLASMA', TRUE, 3), ('O+', 'AB+', 'PLASMA', TRUE, 4),
  ('O-', 'O-', 'PLASMA', TRUE, 1), ('O-', 'A-', 'PLASMA', TRUE, 2), ('O-', 'B-', 'PLASMA', TRUE, 3), ('O-', 'AB-', 'PLASMA', TRUE, 4),

  -- PLATELETS (exact & ABO-preferential compatibility)
  ('O-', 'O-', 'PLATELETS', TRUE, 1),
  ('O+', 'O+', 'PLATELETS', TRUE, 1), ('O+', 'O-', 'PLATELETS', TRUE, 2),
  ('A-', 'A-', 'PLATELETS', TRUE, 1), ('A-', 'O-', 'PLATELETS', TRUE, 2),
  ('A+', 'A+', 'PLATELETS', TRUE, 1), ('A+', 'A-', 'PLATELETS', TRUE, 2), ('A+', 'O+', 'PLATELETS', TRUE, 3), ('A+', 'O-', 'PLATELETS', TRUE, 4),
  ('B-', 'B-', 'PLATELETS', TRUE, 1), ('B-', 'O-', 'PLATELETS', TRUE, 2),
  ('B+', 'B+', 'PLATELETS', TRUE, 1), ('B+', 'B-', 'PLATELETS', TRUE, 2), ('B+', 'O+', 'PLATELETS', TRUE, 3), ('B+', 'O-', 'PLATELETS', TRUE, 4),
  ('AB-', 'AB-', 'PLATELETS', TRUE, 1), ('AB-', 'A-', 'PLATELETS', TRUE, 2), ('AB-', 'B-', 'PLATELETS', TRUE, 3), ('AB-', 'O-', 'PLATELETS', TRUE, 4),
  ('AB+', 'AB+', 'PLATELETS', TRUE, 1), ('AB+', 'AB-', 'PLATELETS', TRUE, 2), ('AB+', 'A+', 'PLATELETS', TRUE, 3), ('AB+', 'B+', 'PLATELETS', TRUE, 4), ('AB+', 'O+', 'PLATELETS', TRUE, 5), ('AB+', 'O-', 'PLATELETS', TRUE, 6)
ON CONFLICT DO NOTHING;

-- 3. Ethiopian Facilities (Blood Banks & Hospitals)
INSERT INTO facilities (id, code, name, name_am, facility_type, area_type, region, city, address, contact_phone, location) VALUES
  ('10000000-0000-4000-8000-000000000001', 'ENBBS-AA', 'National Blood Bank Service (Addis Ababa)', 'የኢትዮጵያ ብሔራዊ የደም ባንክ አገልግሎት', 'BLOOD_BANK', 'URBAN', 'Addis Ababa', 'Addis Ababa', 'Churchill Ave / Stadium Area', '+251115513140', ST_SetSRID(ST_MakePoint(38.7525, 9.0108), 4326)::geography),
  ('10000000-0000-4000-8000-000000000002', 'HOSP-TASH', 'Tikur Anbessa Specialized Hospital', 'ጥቁር አንበሳ ስፔሻላይዝድ ሆስፒታል', 'HOSPITAL', 'URBAN', 'Addis Ababa', 'Addis Ababa', 'Lideta Sub-city', '+251115511211', ST_SetSRID(ST_MakePoint(38.7495, 9.0209), 4326)::geography),
  ('10000000-0000-4000-8000-000000000003', 'HOSP-SPH', 'St. Paul''s Hospital Millennium Medical College', 'ቅዱስ ጳውሎስ ሆስፒታል ሚሊኒየም ሜዲካል ኮሌጅ', 'HOSPITAL', 'URBAN', 'Addis Ababa', 'Addis Ababa', 'Swaziland St, Gullele', '+251112750125', ST_SetSRID(ST_MakePoint(38.7267, 9.0489), 4326)::geography),
  ('10000000-0000-4000-8000-000000000004', 'BB-AMBO', 'Ambo Regional Blood Bank (Rural Hub)', 'አምቦ ክልላዊ የደም ባንክ', 'BLOOD_BANK', 'RURAL', 'Oromia', 'Ambo', 'Ambo Town Center', '+251112362011', ST_SetSRID(ST_MakePoint(37.8500, 8.9833), 4326)::geography),
  ('10000000-0000-4000-8000-000000000005', 'HOSP-HW', 'Hawassa University Comprehensive Hospital', 'ሀዋሳ ዩኒቨርሲቲ ኮምፕርሄንሲቭ ሆስፒታል', 'HOSPITAL', 'URBAN', 'Sidama', 'Hawassa', 'Hawassa Lake Road', '+251462205311', ST_SetSRID(ST_MakePoint(38.4667, 7.0504), 4326)::geography)
ON CONFLICT (code) DO NOTHING;

-- 4. Users across all RBAC roles
INSERT INTO users (id, phone, role, facility_id, preferred_locale, preferred_calendar, fayda_verified) VALUES
  ('20000000-0000-4000-8000-000000000001', '+251911000001', 'SYSTEM_ADMIN',     NULL,                                   'en', 'GREGORIAN', TRUE),
  ('20000000-0000-4000-8000-000000000002', '+251911000002', 'BLOOD_BANK_ADMIN', '10000000-0000-4000-8000-000000000001', 'am', 'ETHIOPIAN', TRUE),
  ('20000000-0000-4000-8000-000000000003', '+251911000003', 'HOSPITAL_STAFF',   '10000000-0000-4000-8000-000000000002', 'am', 'ETHIOPIAN', TRUE),
  ('20000000-0000-4000-8000-000000000004', '+251911000004', 'LAB_TECH',         '10000000-0000-4000-8000-000000000001', 'en', 'GREGORIAN', TRUE),
  ('20000000-0000-4000-8000-000000000005', '+251911100001', 'DONOR',            NULL,                                   'am', 'ETHIOPIAN', TRUE),
  ('20000000-0000-4000-8000-000000000006', '+251911100002', 'DONOR',            NULL,                                   'en', 'GREGORIAN', FALSE),
  ('20000000-0000-4000-8000-000000000007', '+251911100003', 'DONOR',            NULL,                                   'am', 'ETHIOPIAN', TRUE),
  ('20000000-0000-4000-8000-000000000008', '+251711100004', 'DONOR',            NULL,                                   'am', 'ETHIOPIAN', FALSE)
ON CONFLICT (phone) DO NOTHING;

-- 5. Donor Profiles (urban Addis & rural West Shewa)
INSERT INTO donor_profiles (
  user_id, donor_code, full_name, date_of_birth, sex, weight_kg, last_hemoglobin_gdl,
  self_reported_blood_type, verified_blood_type, blood_type_verified,
  deferral_status, last_donation_at, total_verified_donations,
  home_area_type, home_location, qr_public_token
) VALUES
  ('20000000-0000-4000-8000-000000000005', 'BL-ET-0001', 'Abebe Bikila',   '1995-04-12', 'M', 68.5, 14.6, 'O-', 'O-', TRUE,  'ELIGIBLE',             NOW() - INTERVAL '120 days', 10, 'URBAN', ST_SetSRID(ST_MakePoint(38.7550, 9.0180), 4326)::geography, 'QR-BL-0001-VERIFIED'),
  ('20000000-0000-4000-8000-000000000006', 'BL-ET-0002', 'Sara Tesfaye',   '1998-08-22', 'F', 57.0, 12.8, 'A+', 'UNKNOWN', FALSE, 'UNKNOWN',         NULL,                        0,  'URBAN', ST_SetSRID(ST_MakePoint(38.7380, 9.0350), 4326)::geography, 'QR-BL-0002-SELF'),
  ('20000000-0000-4000-8000-000000000007', 'BL-ET-0003', 'Dawit Mekonnen', '1991-01-19', 'M', 74.0, 15.1, 'O+', 'O+', TRUE,  'ELIGIBLE',             NOW() - INTERVAL '105 days', 5,  'URBAN', ST_SetSRID(ST_MakePoint(38.7680, 9.0050), 4326)::geography, 'QR-BL-0003-VERIFIED'),
  ('20000000-0000-4000-8000-000000000008', 'BL-ET-0004', 'Chaltu Gemechu', '1996-11-03', 'F', 54.0, 12.4, 'B+', 'B+', TRUE,  'TEMPORARILY_DEFERRED', NOW() - INTERVAL '30 days',  1,  'RURAL', ST_SetSRID(ST_MakePoint(38.0100, 8.9500), 4326)::geography, 'QR-BL-0004-VERIFIED')
ON CONFLICT (donor_code) DO NOTHING;

-- 6. Donor Milestone Badges
INSERT INTO donor_badges (donor_id, milestone_count, badge_code, certificate_code) VALUES
  ('20000000-0000-4000-8000-000000000005', 1,  'FIRST_DROP',   'CERT-BL-0001-M1'),
  ('20000000-0000-4000-8000-000000000005', 5,  'LIFE_SAVER_5', 'CERT-BL-0001-M5'),
  ('20000000-0000-4000-8000-000000000005', 10, 'HERO_10',      'CERT-BL-0001-M10'),
  ('20000000-0000-4000-8000-000000000007', 1,  'FIRST_DROP',   'CERT-BL-0003-M1'),
  ('20000000-0000-4000-8000-000000000007', 5,  'LIFE_SAVER_5', 'CERT-BL-0003-M5')
ON CONFLICT (donor_id, milestone_count) DO NOTHING;

-- 7. Mobile Blood Drives
INSERT INTO mobile_drives (id, facility_id, title, title_am, venue, area_type, location, starts_at, ends_at, capacity, booked_count, status, created_by) VALUES
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Addis Ababa University Campus Drive', 'የአዲስ አበባ ዩኒቨርሲቲ የደም ልገሳ ዘመቻ', 'AAU Main Campus (Sidist Kilo)', 'URBAN', ST_SetSRID(ST_MakePoint(38.7613, 9.0472), 4326)::geography, NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 7 hours', 120, 2, 'PLANNED', '20000000-0000-4000-8000-000000000002'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', 'Ambo Market Square Outreach',         'የአምቦ ገበያ አደባባይ የደም ልገሳ ዘመቻ', 'Ambo Town Hall',                'RURAL', ST_SetSRID(ST_MakePoint(37.8520, 8.9840), 4326)::geography, NOW() + INTERVAL '5 days', NOW() + INTERVAL '5 days 6 hours', 80,  0, 'PLANNED', '20000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

-- 8. Sample Blood Requests (Patient ref code only — NO patient names)
INSERT INTO blood_requests (id, request_code, hospital_facility_id, blood_bank_facility_id, urgency, blood_type, component_type, units_requested, units_reserved, units_issued, status, patient_ref_code, ward_label, needed_by, created_by) VALUES
  ('40000000-0000-4000-8000-000000000001', 'REQ-2026-0001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'CRITICAL', 'O-', 'RBC',       4, 1, 0, 'PARTIALLY_FULFILLED', 'PT-TASH-9041', 'Emergency Trauma', NOW() + INTERVAL '4 hours',  '20000000-0000-4000-8000-000000000003'),
  ('40000000-0000-4000-8000-000000000002', 'REQ-2026-0002', '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'URGENT',   'A+', 'PLATELETS', 2, 0, 0, 'OPEN',                'PT-SPH-3318',  'Oncology Ward',    NOW() + INTERVAL '18 hours', '20000000-0000-4000-8000-000000000003'),
  ('40000000-0000-4000-8000-000000000003', 'REQ-2026-0003', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'ROUTINE',  'O+', 'WHOLE_BLOOD', 3, 0, 1, 'PARTIALLY_FULFILLED', 'PT-TASH-9088', 'Elective Surgery', NOW() + INTERVAL '48 hours', '20000000-0000-4000-8000-000000000003')
ON CONFLICT (request_code) DO NOTHING;

-- 9. Sample Blood Units demonstrating FEFO ordering & Expiry Alerts (3d RBC / 1d Platelets)
INSERT INTO blood_units (id, unit_code, donor_id, facility_id, blood_type, component_type, status, volume_ml, collected_at, expires_at, tti_overall_status, tti_hiv, tti_hbv, tti_hcv, tti_syphilis, tti_tested_by, tti_tested_at, reserved_for_request_id) VALUES
  ('50000000-0000-4000-8000-000000000001', 'UNIT-ET-26001', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'O-', 'RBC',       'AVAILABLE',  450, NOW() - INTERVAL '40 days', NOW() + INTERVAL '2 days',  'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', '20000000-0000-4000-8000-000000000004', NOW() - INTERVAL '39 days', NULL),
  ('50000000-0000-4000-8000-000000000002', 'UNIT-ET-26002', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'O-', 'RBC',       'AVAILABLE',  450, NOW() - INTERVAL '18 days', NOW() + INTERVAL '24 days', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', '20000000-0000-4000-8000-000000000004', NOW() - INTERVAL '17 days', NULL),
  ('50000000-0000-4000-8000-000000000003', 'UNIT-ET-26003', '20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', 'O+', 'WHOLE_BLOOD','AVAILABLE', 450, NOW() - INTERVAL '10 days', NOW() + INTERVAL '25 days', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', '20000000-0000-4000-8000-000000000004', NOW() - INTERVAL '9 days',  NULL),
  ('50000000-0000-4000-8000-000000000004', 'UNIT-ET-26004', '20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', 'A+', 'PLATELETS', 'AVAILABLE',  300, NOW() - INTERVAL '4 days',  NOW() + INTERVAL '18 hours','NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', '20000000-0000-4000-8000-000000000004', NOW() - INTERVAL '3 days',  NULL),
  ('50000000-0000-4000-8000-000000000005', 'UNIT-ET-26005', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'O-', 'RBC',       'RESERVED',   450, NOW() - INTERVAL '12 days', NOW() + INTERVAL '30 days', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', 'NEGATIVE', '20000000-0000-4000-8000-000000000004', NOW() - INTERVAL '11 days', '40000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000006', 'UNIT-ET-26006', '20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000004', 'B+', 'RBC',       'QUARANTINE', 450, NOW() - INTERVAL '1 day',   NOW() + INTERVAL '41 days', 'PENDING',  'PENDING',  'PENDING',  'PENDING',  'PENDING',  NULL, NULL, NULL)
ON CONFLICT (unit_code) DO NOTHING;

-- 10. Initial PDPP Consent Records
INSERT INTO pdpp_consents (user_id, consent_type, policy_version, granted) VALUES
  ('20000000-0000-4000-8000-000000000005', 'DATA_PROCESSING', '1.0', TRUE),
  ('20000000-0000-4000-8000-000000000005', 'GEO_MATCHING',    '1.0', TRUE),
  ('20000000-0000-4000-8000-000000000005', 'SMS_ALERTS',      '1.0', TRUE),
  ('20000000-0000-4000-8000-000000000007', 'DATA_PROCESSING', '1.0', TRUE),
  ('20000000-0000-4000-8000-000000000007', 'GEO_MATCHING',    '1.0', TRUE)
ON CONFLICT DO NOTHING;

COMMIT;
