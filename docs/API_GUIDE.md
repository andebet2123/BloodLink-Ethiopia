# BloodLink Ethiopia — API Guide

Base URL: `http://localhost:3000/api/v1` (OpenAPI 3.1 spec: [openapi.yaml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/openapi.yaml)).

## 1. Quick Local Preview (Zero External Dependencies)
```bash
cd backend
node scripts/dev-server.mjs
```

## 2. Phone + SMS OTP Authentication Flow (15m Access / 30d Refresh)
```bash
# Request OTP (Mock SMS returns devOtp in dev mode)
curl -X POST http://localhost:3000/api/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911000002","purpose":"LOGIN"}'

# Verify OTP -> returns accessToken (900s) and refreshToken (30d)
curl -X POST http://localhost:3000/api/v1/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911000002","otp":"<devOtp>"}'
```

## 3. Core Seeded Test Accounts
| Role | Phone | Notes |
| --- | --- | --- |
| `SUPER_ADMIN` | `superadmin@bloodlink.et` / `+251911000001` | Full RBAC, users, roles, settings, facilities |
| `ADMIN` | `admin@bloodlink.et` / `+251911000010` | Operational monitoring, inbox, non-super users |
| `BLOOD_BANK_ADMIN` | `bloodbank@bloodlink.et` / `+251911000002` | Rules, matching, drives, FEFO inventory |
| `HOSPITAL_ADMIN` | `hospital@bloodlink.et` / `+251911000003` | Create/view requests (`patientRefCode` only) |
| `MEDICAL_STAFF` | `medical@bloodlink.et` / `+251911000004` | TTI panel & blood type verification |
| `DONOR` | `donor@bloodlink.et` / `+251911100001` | Abebe Bikila (`BL-ET-0001`, O- verified, 10 donations) |
| `REQUESTER` | `requester@bloodlink.et` / `+251911200001` | Patient/Requester scoped blood requests |
| `VOLUNTEER` | `volunteer@bloodlink.et` / `+251911300001` | Campaign volunteer registrations |

> **Dev Password (local `dev-server.mjs` only):** `BloodLink#2026` (stored as `crypto.scryptSync` hash). Change/rotate before any production deployment.

