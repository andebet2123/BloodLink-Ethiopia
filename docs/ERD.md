# BloodLink Ethiopia — Entity Relationship & Lifecycle Diagrams

## 1. Entity Relationship Diagram (PostgreSQL + PostGIS)

```mermaid
erDiagram
    FACILITIES ||--o{ USERS : employs
    FACILITIES ||--o{ MOBILE_DRIVES : hosts
    FACILITIES ||--o{ BLOOD_UNITS : stores
    FACILITIES ||--o{ BLOOD_REQUESTS : requests
    USERS ||--o| DONOR_PROFILES : "has profile"
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ PDPP_CONSENTS : grants
    USERS ||--o{ PDPP_REQUESTS : submits
    USERS ||--o{ AUDIT_LOGS : triggers
    DONOR_PROFILES ||--o{ DONOR_SCREENINGS : completes
    DONOR_PROFILES ||--o{ APPOINTMENTS : books
    DONOR_PROFILES ||--o{ BLOOD_UNITS : donates
    DONOR_PROFILES ||--o{ DONOR_BADGES : earns
    DONOR_PROFILES ||--o{ DONOR_NOTIFICATIONS : receives
    MOBILE_DRIVES ||--o{ APPOINTMENTS : schedules
    BLOOD_REQUESTS ||--o{ BLOOD_UNITS : reserves
    BLOOD_REQUESTS ||--o{ DONOR_NOTIFICATIONS : triggers
    BLOOD_UNITS ||--o{ UNIT_STATUS_HISTORY : tracks
    ELIGIBILITY_RULES ||--o{ DONOR_SCREENINGS : governs

    DONOR_PROFILES {
        uuid user_id PK
        varchar donor_code UK
        blood_type self_reported_blood_type
        blood_type verified_blood_type
        boolean blood_type_verified
        deferral_status deferral_status
        timestamptz deferred_until
        int total_verified_donations
        geography home_location
        varchar qr_public_token UK
    }

    BLOOD_COMPATIBILITY {
        blood_type recipient_blood_type PK
        blood_type donor_blood_type PK
        component_type component_type PK
        boolean is_compatible
        int priority_rank
    }

    BLOOD_UNITS {
        uuid id PK
        varchar unit_code UK
        blood_type blood_type
        component_type component_type
        unit_status status
        timestamptz collected_at
        timestamptz expires_at
        tti_status tti_overall_status
        uuid reserved_for_request_id FK
    }

    BLOOD_REQUESTS {
        uuid id PK
        varchar request_code UK
        request_urgency urgency
        blood_type blood_type
        component_type component_type
        int units_requested
        int units_reserved
        int units_issued
        varchar patient_ref_code
        request_status status
    }
```

## 2. Blood Unit Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> COLLECTED
    COLLECTED --> QUARANTINE: Label & store
    QUARANTINE --> AVAILABLE: Lab TTI all NEGATIVE
    QUARANTINE --> DISCARDED: TTI REACTIVE / QC fail (Private counseling triggered)
    AVAILABLE --> RESERVED: FEFO reserve for request
    AVAILABLE --> EXPIRED: expires_at passed
    AVAILABLE --> DISCARDED: Cold-chain breach / damage
    RESERVED --> ISSUED: Dispatched to hospital
    RESERVED --> AVAILABLE: Reservation released
    RESERVED --> EXPIRED: expires_at passed
    RESERVED --> DISCARDED: QC fail
    ISSUED --> [*]
    DISCARDED --> [*]
    EXPIRED --> [*]
```

## 3. Geospatial & Privacy Design Notes

- `facilities.location`, `donor_profiles.home_location`, and `mobile_drives.location` use `GEOGRAPHY(Point, 4326)` indexed with GiST.
- Matching uses `ST_DWithin` with `10,000 m` for `URBAN` and `50,000 m` for `RURAL`, ordered by distance after applying the DB-backed `blood_compatibility` lookup table and 72-hour anti-fatigue rule (bypassed for `CRITICAL`).
- `blood_requests` stores only `patient_ref_code` (never patient names), enforcing privacy-first requirements under **PDPP Proclamation No. 1321/2024**.
