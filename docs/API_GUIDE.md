# BloodLink Ethiopia — API Guide

Base URL: `http://localhost:3000/api/v1` (OpenAPI 3.1 spec: [openapi.yaml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/openapi.yaml)).

## 1. Quick Local Preview (Zero External Dependencies)
```bash
cd backend
node scripts/dev-server.mjs
```

## 2. Phone + SMS OTP Authentication Flow (15m Access / 30d Refresh)
```bash
# Request OTP for LOGIN (returns MOCK_NOT_SENT + devOtp ONLY in non-production mock mode)
curl -X POST http://localhost:3000/api/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911000002","purpose":"LOGIN"}'

# Verify LOGIN OTP -> returns accessToken (900s) and refreshToken (30d)
curl -X POST http://localhost:3000/api/v1/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911000002","otp":"<6-digit-code>"}'
```

## 2b. Secure Phone OTP Registration Flow (Required Before Account Creation)
Ethiopian phone formats accepted and normalized to E.164: `+2519XXXXXXXX`, `+2517XXXXXXXX`, `2519...`, `2517...`, `09...`, `07...`.

```bash
# Step 1: Send 6-digit SMS OTP (60s resend cooldown, 5/hour/phone, IP rate limit)
curl -X POST http://localhost:3000/api/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911234567","purpose":"REGISTER","locale":"am"}'

# Step 2: Verify OTP (max 5 attempts, 5 min expiry, constant-time HMAC check)
# Returns single-use phone-bound verificationToken (10 min expiry). No user is created yet.
curl -X POST http://localhost:3000/api/v1/auth/register/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+251911234567","otp":"<6-digit-code>"}'

# Step 3: Complete registration (atomically consumes token & sets phone_verified = TRUE)
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "fullName":"Abebe Kebede",
    "email":"abebe@example.com",
    "phone":"+251911234567",
    "password":"StrongPassword#1",
    "role":"DONOR",
    "phoneVerificationToken":"<verificationToken>"
  }'
```

### Real SMS Provider Environment Variables (No Hardcoded Secrets)
In production (`NODE_ENV=production`), `SmsService` fails closed (`503`) unless a real provider is configured:
- `SMS_PROVIDER`: `afromessage` | `twilio` | `webhook` | `disabled` (`mock` forbidden in production)
- **AfroMessage (Ethiopia):** `AFROMESSAGE_API_KEY` (required), `AFROMESSAGE_BASE_URL` (default `https://api.afromessage.com/api/send`), `AFROMESSAGE_SENDER_ID`, `AFROMESSAGE_IDENTIFIER_ID`
- **Twilio:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- **HTTPS Webhook:** `SMS_WEBHOOK_URL` (must use `https://` in production), `SMS_WEBHOOK_TOKEN` (optional Bearer token)
- **Optional Limits:** `OTP_IP_RATE_LIMIT_MAX` (default `15` per 15 min)

### Database Migration Required
Apply `backend/db/migrations/009_phone_otp_verification.sql` before deploying the updated backend.

## 2c. Google OAuth 2.0 / OpenID Connect Sign-In & One-Time Super Admin Bootstrap
Apply `backend/db/migrations/010_google_oauth_and_super_admin_bootstrap.sql` before enabling Google Sign-In.

- `GET /api/v1/auth/google/config` — Public config (`{ enabled, clientId }`; never exposes `GOOGLE_CLIENT_SECRET`).
- `POST /api/v1/auth/google` — Verifies Google ID token server-side (`google-auth-library`: RSA signature, issuer, audience, expiration, `email_verified=true`), resolves by immutable `google_sub`, refuses email-only auto-linking (`409 Conflict`), and forbids privileged roles (`403 Forbidden`).
- `POST /api/v1/auth/google/link` — Authenticated endpoint for existing users to safely link their matching verified Google identity.

### Environment Variables (Zero Hardcoded Secrets)
- Backend: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (optional for ID-token verification; never exposed to frontend), `GOOGLE_ALLOWED_CLIENT_IDS` (optional comma-separated allowlist for Web/Android/iOS).
- Frontend (`web-admin`): `VITE_GOOGLE_CLIENT_ID` (public Client ID only; optional — falls back to `GET /api/v1/auth/google/config`).

### One-Time Super Admin Bootstrap (CLI Only, Never Public)
```bash
cd backend
BOOTSTRAP_CONFIRM=YES_CREATE_INITIAL_SUPER_ADMIN \
BOOTSTRAP_SUPER_ADMIN_EMAIL="<admin@yourdomain.com>" \
BOOTSTRAP_GOOGLE_ID_TOKEN="<fresh-verified-google-id-token>" \
DATABASE_URL="<tls-postgres-url>" PG_SSL=true PG_CA_CERT="<pem>" \
GOOGLE_CLIENT_ID="<google-client-id>" \
node scripts/bootstrap-super-admin.mjs
```
- Idempotent via `system_bootstrap_events` (`INITIAL_SUPER_ADMIN`) + advisory lock.
- Refuses repeated escalation if already bootstrapped or if an active `SUPER_ADMIN` already exists.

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

