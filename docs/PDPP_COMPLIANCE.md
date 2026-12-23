# PDPP Proclamation No. 1321/2024 Compliance Matrix

| Obligation | BloodLink Ethiopia Implementation |
| --- | --- |
| Lawful Processing & Consent | Explicit versioned consent ledger (`pdpp_consents`: `DATA_PROCESSING`, `GEO_MATCHING`, `SMS_ALERTS`, `RESEARCH_ANONYMISED`). |
| Data Minimization | `blood_requests` rejects `patientName` and stores only `patient_ref_code`. Fayda sandbox stores SHA-256 hash (`fayda_ref_hash`), never raw FAN. |
| Right to Access & Portability | `GET /api/v1/pdpp/me/export` returns machine-readable JSON of account, profile, screenings, appointments, and consents. |
| Right to Erasure | `POST /api/v1/pdpp/me/delete` anonymizes phone, full name, home location, FCM token, and QR token while preserving anonymized public-health traceability (`unit_code`, `collected_at`, `blood_type`, `tti_overall_status`). |
| Sensitive Health Data Confidentiality | Offline QR cards omit TTI results and patient info. Reactive TTI results auto-discard the unit and trigger `PRIVATE_COUNSELING_INVITE` with automated regex privacy guard blocking terms such as `HIV`, `HBV`, `HCV`, `syphilis`, `reactive`. |
| Auditability | Append-only `audit_logs` and `unit_status_history` tables record actor role, action, resource ID, and UTC timestamp. |
