# BloodLink Ethiopia — Complete Security Audit Report

**Audit Date (UTC):** 2026-12-22  
**Audit Type:** Read-Only Evidence-Based Application, Database, Mobile, Web & Infrastructure Security Audit  
**Project Root:** `/home/maedot/Documents/Blood Donation Management System`  
**Source Modifications Made During Audit:** **None** (report file only)  
**Git Repository Status:** Not initialized as a Git repository (Git history could not be audited)

---

## 1. Executive Summary

BloodLink Ethiopia has strong foundational design choices: parameterized PostgreSQL queries throughout, `scrypt` password hashing with random salt and `timingSafeEqual`, HS256 JWT (15 min access / 30 day refresh with DB-persisted hash rotation and revocation), fail-safe production config validation, privacy-safe notification filtering (no raw TTI/patient names), `pg_advisory_xact_lock` idempotent offline sync, and a DB trigger protecting the last active Super Admin.

However, **this read-only audit uncovered 2 High-to-Critical BOLA/IDOR/Mock-Auth vulnerabilities, 8 High-risk vulnerabilities, 9 Medium-risk vulnerabilities, 5 Low-risk vulnerabilities, and 4 Informational findings** across API authorization, payment webhook state integrity, JWT/SSE transport, database RLS/privileges, container hardening, and Android release security.

### Final Security Readiness Assessment
- **Public Production:** **`NOT READY`**
- **Controlled Staging:** **`CONDITIONALLY READY`** *(after remediating `SEC-01` through `SEC-05`, executing real Docker/PostGIS/Redis 7 verification, and running online dependency audits)*

| Severity | Count |
| --- | ---: |
| **Critical** | **1** |
| **High** | **8** |
| **Medium** | **9** |
| **Low** | **5** |
| **Informational** | **4** |

---

## 2. Scope & Methodology

- **Read-only static inspection** of `backend/src/` (12 active NestJS controllers, 5 infrastructure services, core domain engine), `backend/db/migrations/001`–`004`, `web-admin/src/`, `mobile/lib/` + `AndroidManifest.xml` + `build.gradle.kts`, `infra/docker-compose*.yml`, Dockerfiles, Nginx configs, backup/restore scripts, and `.gitignore`.
- **Pattern & secret scanning** across backend, web, mobile, and infra directories (zero real secret values printed).
- **Non-destructive test execution:** `npm --prefix backend test` (`64/64 PASS`).
- **Offline sandbox limitation:** `npm audit` could not reach `registry.npmjs.org` (`EAI_AGAIN`); Docker Engine, `redis-server`, and Debian `postgis` are absent locally.

---

## 3. Project Architecture Reviewed

- **API:** NestJS (`backend/dist/main.js`, 88 routes across 12 controllers; `backend/scripts/dev-server.mjs` dev-only preview refused when `NODE_ENV=production`)
- **Database:** PostgreSQL + PostGIS (`001_init_schema.sql` through `004_notifications_and_sync_persistence.sql`)
- **Cache/PubSub:** Zero-dependency RESP2 client (`backend/src/infrastructure/redis-resp.mjs`)
- **Web Admin:** React + TypeScript + Vite (`web-admin/`) served by Nginx `1.27-alpine`
- **Mobile:** Flutter `3.47.7` / Dart `3.13.5` (Android API 26+)
- **Infra:** Docker Compose (`infra/docker-compose.yml` + `infra/docker-compose.prod.yml`), GPG backup/restore scripts

---

## 4. Security Controls Verified (Working as Designed)

- **Parameterized SQL:** All NestJS PostgreSQL queries use `$1, $2, ...` placeholders (no string interpolation of user inputs into SQL).
- **Password hashing:** `scrypt` with 16-byte random salt and `crypto.timingSafeEqual` (`backend/src/core/auth-and-security.mjs`).
- **Production fail-safe config:** `NODE_ENV=production node backend/dist/main.js` exits `1` on missing `DATABASE_URL`, weak/placeholder secrets (<32 chars), wildcard `CORS_ORIGIN`, or `REQUIRE_HTTPS=false`.
- **OTP / Dev Server guards:** `devOtp` suppressed when `NODE_ENV=production`; `dev-server.mjs` exits `1` when `NODE_ENV=production`; `AuthController.verifyOtp` never trusts caller-supplied `role`/`userId`.
- **Hierarchical RBAC & Last Super Admin DB trigger:** `trg_prevent_last_super_admin` prevents deactivating/demoting/deleting the final active Super Admin.
- **Refresh token rotation & revocation:** Stored as SHA-256 hashes in `refresh_tokens`, rotated with `replaced_by_id` inside `FOR UPDATE` transactions.
- **Privacy-first requests & notifications:** `patientName` rejected on `POST /requests`; `NOTIF_FORBIDDEN_RE` blocks raw TTI terms; structured logger runs `redactSensitive()`.
- **Voluntary donation rule:** No payment gate on blood donation; raw card/CVV/PIN fields rejected.
- **Concurrent FEFO & Sync locking:** `FOR UPDATE SKIP LOCKED` on `blood_units`; `pg_advisory_xact_lock` on `sync/batch` `idempotencyKey`.
- **Backup encryption:** `backup-db.sh` supports AES-256 GPG with plaintext removal & SHA-256; `restore-db.sh` blocks primary DB overwrites.
- **No committed `.env` files or private keys:** Only `infra/.env.example` found.

---

## 5. Confirmed Vulnerabilities & Findings

### CRITICAL

#### `SEC-01` — Sandbox Fayda Mock Marks Users `fayda_verified = TRUE` in Production
- **Severity:** **Critical** | **CVSS 4.0:** `9.1` (`AV:N/AC:L/AT:N/PR:L/UI:N/VC:N/VI:H/VA:N/SC:H/SI:H/SA:N`)
- **Affected Component:** Identity Verification API
- **File & Line:** [auth.controller.ts:400-406](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L400-L406)
- **Technical Explanation:** `POST /api/v1/auth/fayda/verify` unconditionally calls `this.fayda.verifySandboxFan(body.fan)` (a regex check on any 12-digit string) and persists `fayda_verified = TRUE` in PostgreSQL even when `NODE_ENV=production` and `FAYDA_MODE !== 'sandbox'`.
- **Evidence:** `UPDATE users SET fayda_verified = TRUE, fayda_ref_hash = $1 WHERE id = $2` with no `NODE_ENV` or `FAYDA_MODE` guard, and no check on `result.verified`! Even an invalid FAN (`!result.verified`, returning `faydaRefHash: undefined`) triggers the `UPDATE`!
- **Impact:** Any authenticated attacker can permanently spoof national identity (`Fayda`) verification with an arbitrary 12-digit number.
- **Recommended Fix:** Reject `POST /auth/fayda/verify` with `503 ServiceUnavailableException` when `NODE_ENV=production` unless a real verified Fayda OIDC/API integration is enabled; always check `if (!result.verified) throw new BadRequestException(...)`.
- **Verification:** Call `POST /api/v1/auth/fayda/verify` with `fan: "123456789012"` under `NODE_ENV=production`; assert `503` (or `400` on invalid FAN in sandbox) and `fayda_verified` remains `false`.

---

### HIGH

#### `SEC-02` — BOLA / IDOR on Donor Screening, QR Card, and Badges Endpoints
- **Severity:** **High** | **CVSS 4.0:** `8.2` (`AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** Authorization / Donor Privacy
- **Files & Lines:**
  - [eligibility.controller.ts:107-111](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/eligibility.controller.ts#L107-L111)
  - [donors.controller.ts:144-160](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/donors.controller.ts#L144-L160)
  - [sync.controller.ts:194-196](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/sync.controller.ts#L194-L196)
- **Technical Explanation:** Authorization checks read `if (actor.role === 'DONOR' && actor.id !== donorId)`. Any user self-registered as **`REQUESTER` or `VOLUNTEER`** (both publicly registerable!) bypasses this check completely.
- **Impact:** Any self-registered `REQUESTER` or `VOLUNTEER` can read any donor's signed offline QR card & milestone badges, and overwrite any donor's `deferral_status` by submitting fake screening answers.
- **Recommended Fix:** Replace deny-list check with explicit allow-list: allow only `actor.id === donorId` OR staff roles (`SUPER_ADMIN`, `SYSTEM_ADMIN`, `ADMIN`, `BLOOD_BANK_ADMIN`, `BLOOD_BANK_STAFF`, `MEDICAL_STAFF`, `LAB_TECH`) with explicit facility scoping.
- **Verification:** Register a `VOLUNTEER` account and call `GET /donors/<otherDonorId>/qr-card`, `GET /donors/<otherDonorId>/badges`, and `POST /donors/<otherDonorId>/screenings`; assert `403`.

#### `SEC-03` — Unauthenticated CPU-Exhaustion DoS Endpoint (`scryptSync`)
- **Severity:** **High** | **CVSS 4.0:** `7.5` (`AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N`)
- **Affected Component:** Platform Controller
- **File & Line:** [platform.controller.ts:28-32](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/platform.controller.ts#L28-L32)
- **Technical Explanation:** `POST /api/v1/platform/password-hash-check` has no authentication, no rate limit, and executes synchronous `crypto.scryptSync` on the Node.js event loop.
- **Impact:** Unauthenticated attacker can saturate backend CPU and block all API traffic (including critical blood requests).
- **Recommended Fix:** Remove `platform.controller.ts` from production `AppModule` (or gate behind `SUPER_ADMIN` auth + strict rate limit).
- **Verification:** Assert `POST /api/v1/platform/password-hash-check` returns `404` or `401` in production.

#### `SEC-04` — Missing Cross-Facility Isolation on Analytics, Inventory, Alerts & Matching
- **Severity:** **High** | **CVSS 4.0:** `7.7` (`AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** Multi-Organization RBAC / BOLA
- **Files & Lines:**
  - [ops.controller.ts:390-395](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L390-L395) (`GET /analytics/summary?facilityId=`)
  - [ops.controller.ts:137-180](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L137-L180) (`GET /alerts`, `PATCH /alerts/:id/status`)
  - [requests-inventory.controller.ts:169-215](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/requests-inventory.controller.ts#L169-L215) (`GET /inventory/units`, `POST /inventory/units/:id/transition`, `POST /inventory/units/:id/tti`, `POST /requests/:id/match`)
- **Technical Explanation:** Facility-scoped roles (`HOSPITAL_ADMIN`, `BLOOD_BANK_ADMIN`, `LAB_TECH`, `MEDICAL_STAFF`) can query `?facilityId=<other>` on `/analytics/summary`, view/transition/TTI-update units belonging to other blood banks, and read/mutate alerts of other facilities. Also `GET /analytics/summary` allows even `DONOR`/`VOLUNTEER` to read global operational & financial analytics!
- **Impact:** Cross-organization data disclosure and unauthorized inventory/alert manipulation.
- **Recommended Fix:** Restrict `/analytics/summary` to management roles and enforce `actor.facilityId` (or `assigned_facility_ids`) in every SQL `WHERE` clause for non-national roles.
- **Verification:** Authenticate as Hospital A / Blood Bank A and verify `403` (or empty scoped result) when accessing Hospital B / Blood Bank B records.

#### `SEC-05` — Payment Webhook Replay & State-Regression Vulnerability
- **Severity:** **High** | **CVSS 4.0:** `7.5` (`AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** Payments Module
- **File & Line:** [ops.controller.ts:218-262](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L218-L262)
- **Technical Explanation:** `POST /api/v1/payments/webhook` validates HMAC-SHA256 over `txRef|status|amountEtb` with **no timestamp, no event-ID nonce, and no allowed-state transition guard**. A previously captured valid `SUCCESS` webhook can be replayed to revert a `REFUNDED` payment back to `SUCCESS`. Also accepts `body.signature` in addition to header.
- **Impact:** Financial record corruption and fraudulent status reversal; duplicate notifications emitted on replay.
- **Recommended Fix:** Enforce a strict payment state machine (`PENDING/PROCESSING → SUCCESS/FAILED/CANCELLED`, `SUCCESS → REFUNDED` only via admin endpoint), include signed webhook timestamp + unique `eventId` stored in a DB replay table, reject stale webhooks (>5 min), and read signature from header only.
- **Verification:** Refund a `SUCCESS` payment, replay the original `SUCCESS` webhook payload/signature, and assert `409 Conflict` with status remaining `REFUNDED`.

#### `SEC-06` — Zero PostgreSQL Row-Level Security (RLS) & Overprivileged App Role
- **Severity:** **High** | **CVSS 4.0:** `7.1` (`AV:N/AC:H/AT:P/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** PostgreSQL Database Layer
- **Files:** [001_init_schema.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/001_init_schema.sql), [002_platform_expansion.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/002_platform_expansion.sql), [003_hierarchical_rbac_payments_alerts.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/003_hierarchical_rbac_payments_alerts.sql), [004_notifications_and_sync_persistence.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/004_notifications_and_sync_persistence.sql)
- **Technical Explanation:** No `ENABLE ROW LEVEL SECURITY` / `FORCE ROW LEVEL SECURITY` policies exist on any table; the application connects as the schema owner (`bloodlink`); `audit_logs` lacks an append-only `BEFORE UPDATE OR DELETE` trigger or `REVOKE UPDATE, DELETE`; trigger functions (`set_updated_at`, `prevent_last_super_admin_removal`) do not pin `SET search_path = public, pg_temp`.
- **Impact:** A single application query bug or compromised backend process gains unrestricted read/write access to all tenants and can alter/delete `audit_logs`.
- **Recommended Fix:** Create a least-privilege runtime DB role (separate from migration owner), add append-only trigger & revoke `UPDATE`/`DELETE` on `audit_logs`, pin `search_path` on functions, and add RLS on `donor_profiles`, `blood_requests`, `blood_units`, `payments`, and `app_notifications`.
- **Verification:** Attempt `DELETE FROM audit_logs` and cross-facility `SELECT` as runtime role; assert permission denied.

#### `SEC-07` — Long-Lived JWT & Refresh Token Stored in Browser `localStorage` + JWT in SSE Query String
- **Severity:** **High** | **CVSS 4.0:** `7.5` (`AV:N/AC:L/AT:N/PR:N/UI:R/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** Web Admin Session Handling & SSE
- **Files & Lines:**
  - [client.ts:12-24](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/src/api/client.ts#L12-L24)
  - [useLiveEvents.ts:13](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/src/hooks/useLiveEvents.ts#L13)
  - [ops.controller.ts:44](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L44)
- **Technical Explanation:** Both access JWT (15m) and refresh JWT (30d) are persisted in `localStorage` (accessible to any XSS payload). Additionally, `EventSource` sends `?token=<accessToken>` in the URL, exposing live JWTs to Nginx/proxy access logs, CDN logs, and browser history.
- **Impact:** Any XSS or log leak enables 30-day session hijacking.
- **Recommended Fix:** Move `refreshToken` (and ideally session token) to `HttpOnly; Secure; SameSite=Strict` cookies; use short-lived single-use SSE ticket tokens (TTL 30s) or `fetch()` streaming with `Authorization` header.
- **Verification:** Confirm `localStorage` holds no tokens and Nginx access logs contain zero JWT strings.

#### `SEC-08` — Docker Containers Run as `root` with No Hardening Controls or `.dockerignore`
- **Severity:** **High** | **CVSS 4.0:** `7.3` (`AV:L/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H`)
- **Affected Component:** Container & Supply-Chain Infrastructure
- **Files:** [backend/Dockerfile](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/Dockerfile), [web-admin/Dockerfile](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/Dockerfile), [docker-compose.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.yml), [docker-compose.prod.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml)
- **Technical Explanation:** Neither Dockerfile sets a non-root `USER` (backend runs as UID 0 `root`); neither uses `npm ci` (unreproducible installs); no `.dockerignore` exists (build context may sweep local `.env`, `node_modules`, or `backups/`); Compose lacks `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]`, `read_only: true`, and memory/CPU resource limits.
- **Impact:** Container breakout blast radius amplified; risk of leaking local files into image layers; potential OOM/resource-exhaustion DoS.
- **Recommended Fix:** Add `.dockerignore` in `backend/` and `web-admin/`, use `npm ci`, add `USER node` (and non-root Nginx image), pin image digests, and add `no-new-privileges`, `cap_drop: [ALL]`, `read_only`, `tmpfs`, and resource limits in `docker-compose.prod.yml`.
- **Verification:** Inspect running container UID (`docker exec ... id`) and verify non-root UID, dropped capabilities, and clean image layers.

#### `SEC-09` — Android Release Build Signed with Debug Key & Missing `allowBackup=false` / Cleartext Restriction
- **Severity:** **High** | **CVSS 4.0:** `7.0` (`AV:P/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`)
- **Affected Component:** Flutter Android App
- **Files & Lines:**
  - [build.gradle.kts:31-35](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/android/app/build.gradle.kts#L31-L35)
  - [AndroidManifest.xml:9-12](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/android/app/src/main/AndroidManifest.xml#L9-L12)
  - [api_client.dart:13](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/lib/core/api_client.dart#L13)
- **Technical Explanation:** `release` build type uses `signingConfigs.getByName("debug")`; `AndroidManifest.xml` omits `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`; `BloodLinkApiClient` defaults to `http://localhost:3000/api/v1` and keeps tokens in volatile memory without wiring `flutter_secure_storage` (even though it is declared in `pubspec.yaml`).
- **Impact:** Debug-signed release APKs are trivial to re-sign/tamper; device backups may extract local app data; cleartext HTTP risk if misconfigured.
- **Recommended Fix:** Configure release keystore via CI env secrets (never commit `.jks`), set `android:allowBackup="false"` and `android:usesCleartextTraffic="false"` (with debug-only override if needed), enforce `https://` via `--dart-define=API_BASE_URL=...`, and persist tokens in `flutter_secure_storage`.
- **Verification:** Confirm release APK signature is non-debug and inspect merged `AndroidManifest.xml`.

---

### MEDIUM

| ID | CVSS 4.0 | Finding & File/Line | Impact & Fix |
| --- | :---: | --- | --- |
| `SEC-10` | `6.5` | **Global `ValidationPipe` has zero `class-validator` DTOs** (`main.ts:25`; `NO_CLASS_VALIDATOR_DTOS`) | TypeScript interfaces vanish at runtime; `whitelist`/`forbidNonWhitelisted` perform zero filtering. Add explicit DTO classes for all mutating endpoints. |
| `SEC-11` | `6.1` | **IDOR on `PATCH /notifications/:id/read`** ([ops.controller.ts:124-132](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L124-L132)) | Missing `AND (recipient_user_id = $1 OR recipient_role = $2 OR ...)` check allows marking arbitrary notification IDs read. Add recipient filter in `WHERE`. |
| `SEC-12` | `6.3` | **Weak password policy on `/auth/register` & `/auth/reset-password`** ([auth.controller.ts:187](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L187), [:375](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L375)) | Only checks `length >= 8`, whereas `/auth/change-password` enforces `validatePasswordStrength`. Enforce uniform strength check everywhere. |
| `SEC-13` | `5.9` | **Missing rate limiting on `/auth/refresh`, `/auth/logout`, `/auth/reset-password`, and account lockout** ([auth.controller.ts:260-272](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L260-L272), [:373](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L373)) | Enables token brute-forcing/stuffing and IP-rotation attacks. Add per-account + per-IP Redis rate limits and temporary lockout. |
| `SEC-14` | `5.5` | **No Express `trust proxy` configuration behind Nginx** ([main.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/main.ts)) | Behind Nginx, `req.ip` collapses to proxy IP for all users (breaking per-client rate limiting). Set `app.set('trust proxy', 1)` only when behind trusted single proxy. |
| `SEC-15` | `5.8` | **Redis lacks ACL least-privilege, `maxmemory`, `maxmemory-policy`, & dangerous-command disabling** ([docker-compose.prod.yml:22](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml#L22)) | Uses default full-privilege user with `--requirepass`. Add Redis ACL file restricting to `INCR`, `PEXPIRE`, `PUBLISH`, `SUBSCRIBE`, `PING`, disable `FLUSHALL`/`CONFIG`/`EVAL`, and set `--maxmemory 256mb --maxmemory-policy allkeys-lru`. |
| `SEC-16` | `5.3` | **Missing HTTP security headers directly on NestJS backend** ([main.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/main.ts)) | Headers are applied in Nginx only; direct backend calls lack `nosniff`, `DENY`, `no-referrer`, and `X-Powered-By` suppression. Add header middleware/disable `x-powered-by`. |
| `SEC-17` | `5.1` | **Unbounded JSON body limit vs 2MB avatar upload** ([main.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/main.ts), [auth.controller.ts:464](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L464)) | Express default `100kb` may break real 2MB avatar uploads; explicitly set route-specific body limits (`1mb` default, `4mb` on avatar only) to prevent memory DoS. |
| `SEC-18` | `5.4` | **No MFA / step-up auth for `SUPER_ADMIN` / `ADMIN` accounts** | Privileged roles rely solely on email/phone + password or single-factor OTP. Add TOTP MFA for `SUPER_ADMIN`/`ADMIN`. |

---

### LOW

- **`SEC-19`:** Plain `sha256Hex` (unkeyed) used for OTP challenges & password-reset token hashing ([auth.controller.ts:86](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L86), [:362](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts#L362)) — upgrade to HMAC-SHA256 keyed with server secret.
- **`SEC-20`:** `ADMIN` can deactivate their own account via `PATCH /admin/users/:id/status` ([admin.controller.ts:191](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/admin.controller.ts#L191)) without an explicit self-deactivation guard (last Super Admin is protected by DB trigger).
- **`SEC-21`:** `POST /payments/initiate` trusts `body.facilityId` when `actor.facilityId` is null ([ops.controller.ts:303](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L303)) — validate facility exists and is active.
- **`SEC-22`:** `GET /reports/summary` & `GET /reports/export` allow `DONOR`/`REQUESTER`/`VOLUNTEER` roles if not explicitly denied ([ops.controller.ts:432](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L432), [:450](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts#L450)) — add explicit role check (`ADMIN`, `BLOOD_BANK_ADMIN`, `HOSPITAL_ADMIN`, `HOSPITAL_STAFF`).
- **`SEC-23`:** Password reset & OTP logs in `dev-server.mjs` and `auth.controller.ts` do not emit `FAILED_LOGIN` audit entries on invalid passwords/OTPs — add failed-auth auditing for incident detection.

---

### INFORMATIONAL

- **`SEC-24`:** Detached legacy stateless files `backend/src/modules/matching.controller.ts` and `backend/src/modules/inventory.controller.ts` remain on disk (not imported in `AppModule`). Remove to reduce confusion.
- **`SEC-25`:** `web-admin/nginx.conf` CSP includes `'unsafe-inline'` for `style-src`; tighten using nonces/hashes when practical.
- **`SEC-26`:** Project root is not initialized as a Git repository; history scanning for leaked credentials could not be performed.
- **`SEC-27`:** External provider clients (`TELEBIRR`, `CBE_BIRR`, `CARD_GATEWAY`, `SMS`, `FCM`, `FAYDA`) are sandbox/mock only; real outbound HTTP timeout/retry/circuit-breaker handling remains unimplemented.

---

## 6. Endpoint Security Inventory (Summary of 88 NestJS Routes)

| Route Group | Auth | Permissions / Role | Validation | Rate Limit | Status |
| --- | --- | --- | --- | --- | --- |
| `GET /health{,/live,/ready}`, `/calendar/convert` | Public | None | Minimal | None | PASS (verify no secrets leaked) |
| `GET /public/{settings,facilities,campaigns,compatibility,overview}` | Public | None | Minimal | None | PASS (public aggregate only) |
| `POST /contact` | Public | None | Manual | Redis (`10/min`) | PASS (add DTO) |
| `POST /auth/{otp/request,otp/verify,register,login,forgot-password}` | Public | None | Manual (`SEC-10`, `SEC-12`) | Redis (`60/min`) | **SEC-12, SEC-13, SEC-14** |
| `POST /auth/{logout,refresh,reset-password}` | Public/Token | Token hash | Manual | **None** | **SEC-12, SEC-13** |
| `POST /auth/change-password`, `GET /auth/me`, `PATCH /profile*` | Bearer JWT | Self | Manual | None | PASS (self-only) |
| `POST /auth/fayda/verify` | Bearer JWT | Self | Sandbox regex | None | **CRITICAL (`SEC-01`)** |
| `GET /donor/me`, `POST /donors/register`, `POST /appointments*` | Bearer JWT | Self / `appointments:checkin` | Manual | None | PASS |
| `GET /donors/:id/{qr-card,badges}`, `POST /donors/:id/screenings` | Bearer JWT | Broken (`!== DONOR`) | Manual | None | **HIGH (`SEC-02`)** |
| `GET /donors`, `POST /donors/:id/verify-blood-type` | Bearer JWT | Staff / `donor:verify_blood_type` | Manual | None | Review facility scope |
| `GET/POST /facilities`, `GET/POST /drives`, `POST /campaigns/:id/volunteer`, `GET /volunteer/my-registrations` | Bearer JWT | `ADMIN` / `drives:write` / Self | Manual | None | PASS |
| `GET/POST /requests`, `POST /requests/:id/match` | Bearer JWT | `requests:create` / `requests:match` | Manual | None | **HIGH (`SEC-04` on match)** |
| `GET/POST /inventory/units`, `POST /inventory/units/:id/{transition,tti}`, `GET /inventory/alerts/expiring` | Bearer JWT | `inventory:*` | Manual | None | **HIGH (`SEC-04` facility scope)** |
| `GET/POST/PATCH/DELETE /admin/users*`, `/audit-logs`, `/contact-messages*`, `/settings` | Bearer JWT | `ADMIN` / `SUPER_ADMIN` | Manual | None | **LOW (`SEC-20`)** |
| `GET /events/stream` | `?token=` / Bearer | Active DB user | JWT | None | **HIGH (`SEC-07` query JWT)** |
| `GET /notifications{,/me}`, `PATCH /notifications/read-all` | Bearer JWT | Self / Role | SQL scoped | None | PASS |
| `PATCH /notifications/:id/read` | Bearer JWT | Missing WHERE scope | Manual | None | **MEDIUM (`SEC-11`)** |
| `GET /alerts{,/rare-blood}`, `PATCH /alerts/:id/status` | Bearer JWT | Staff/Admin | Manual | None | **HIGH (`SEC-04`)** |
| `POST /payments/webhook` | HMAC Header/Body | Signature only | Manual | None | **HIGH (`SEC-05`)** |
| `GET /payments*`, `POST /payments/{initiate,:id/sandbox-verify,:id/refund}` | Bearer JWT | Self / Admin | Manual | None | **LOW (`SEC-21`)** |
| `GET /analytics/summary`, `GET /reports/{summary,export}` | Bearer JWT | Missing role/facility guard | Manual | None | **HIGH (`SEC-04`), LOW (`SEC-22`)** |
| `GET/POST /pdpp/{me/,}{export,delete}` | Bearer JWT | Self | DB scoped | None | PASS |
| `POST /sync/batch` | Bearer JWT | Allowlist + DB lock | Manual | None | **HIGH (`SEC-02` screenings)** |
| `POST /platform/password-hash-check` | **Public** | **None** | **None** | **None** | **HIGH (`SEC-03` DoS)** |

---

## 7. Security Test Results Executed

| Test | Status | Evidence |
| --- | --- | --- |
| Backend unit/E2E/security/route-gate (`npm --prefix backend test`) | **PASS** | `64 / 64` passed (`0` failed, `9.03s`) |
| Secret pattern scan (`grep` across src/scripts/db/web/mobile/infra) | **PASS** | Only intentional dev placeholders & `.env.example` found; zero real keys |
| `.env*` file check | **PASS** | Only `./infra/.env.example` present |
| Live `npm --prefix backend audit` & `web-admin audit` | **NOT EXECUTED** | Sandbox blocked DNS (`EAI_AGAIN registry.npmjs.org`) |
| Live Docker/PostGIS/Redis 7 & TLS/HSTS runtime pentest | **NOT EXECUTED** | Docker Engine, `redis-server`, PostGIS, TLS cert absent locally |
| Git history secret scan | **NOT EXECUTED** | Directory is not a Git repository |

---

## 8. Prioritized Remediation Checklist & Files Requiring Changes

1. **P0 — Fix `SEC-01` (Fayda mock in prod):** `backend/src/modules/auth.controller.ts`
2. **P0 — Fix `SEC-02` (BOLA/IDOR on `REQUESTER`/`VOLUNTEER`):** `eligibility.controller.ts`, `donors.controller.ts`, `sync.controller.ts`
3. **P0 — Fix `SEC-03` (DoS `scryptSync` endpoint):** `backend/src/app.module.ts`, `backend/src/modules/platform.controller.ts`
4. **P0 — Fix `SEC-04` & `SEC-11` & `SEC-22` (Facility/role isolation & notification read IDOR):** `ops.controller.ts`, `requests-inventory.controller.ts`, `donors.controller.ts`
5. **P0 — Fix `SEC-05` (Payment webhook replay & state machine):** `backend/src/modules/ops.controller.ts`, `backend/src/core/payments.mjs` (+ additive migration for webhook nonces)
6. **P1 — Fix `SEC-06` (PostgreSQL least-privilege role, append-only `audit_logs`, `search_path`, RLS):** new additive migration `005_db_security_rls.sql`
7. **P1 — Fix `SEC-07` (`HttpOnly` cookies + SSE short-lived ticket):** `web-admin/src/api/client.ts`, `web-admin/src/hooks/useLiveEvents.ts`, `backend/src/modules/auth.controller.ts`, `ops.controller.ts`
8. **P1 — Fix `SEC-08` (Non-root Docker, `npm ci`, `.dockerignore`, caps, limits):** `backend/Dockerfile`, `web-admin/Dockerfile`, `infra/docker-compose.prod.yml`
9. **P1 — Fix `SEC-09` (Android release signing, `allowBackup=false`, cleartext off, `flutter_secure_storage`):** `mobile/android/app/build.gradle.kts`, `AndroidManifest.xml`, `mobile/lib/core/api_client.dart`
10. **P2 — Fix `SEC-10`, `SEC-12`–`SEC-23`:** DTO classes, password strength parity, refresh/reset rate limits + lockout, `trust proxy`, Redis ACL/maxmemory, backend security headers, MFA for admins, HMAC OTP hashes, failed-login audit logs, delete unused legacy controllers.

---

## 9. Unresolved Risks & Items Not Verified

- **Known dependency CVEs:** Could not run online `npm audit` or Flutter `pub` advisory check inside this offline sandbox. *(Run on an internet-connected CI runner before staging deploy.)*
- **Real container security:** Docker Compose `config`, PostGIS `16-3.4`, Redis 7 ACLs, and image-layer scanning (e.g. Trivy) not executed locally.
- **Live TLS / HSTS / WAF / DDoS:** Not verifiable without a live domain and TLS reverse proxy.
- **Git commit history:** Directory is not a Git repo.

---

*Audit complete. No source code or infrastructure files were modified. Awaiting user approval before applying remediations.*


---

## 10. P0 Remediation Addendum (`SEC-01` through `SEC-05` ONLY)

**Remediation Date (UTC):** 2026-12-22  
**Scope Executed:** Strictly `SEC-01` through `SEC-05`. **`SEC-06` through `SEC-27` were NOT modified** (awaiting further approval).

| ID | Original Finding | Root Cause | Files Changed | Fix Implemented | Live Runtime Verification |
| --- | --- | --- | --- | --- | --- |
| `SEC-01` | Sandbox Fayda mock marks users `fayda_verified = TRUE` in prod | `verifyFayda` skipped `NODE_ENV`/`FAYDA_MODE` and `result.verified` checks | [auth.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts) | Returns `503 ServiceUnavailableException` when `NODE_ENV=production` or `FAYDA_MODE !== 'sandbox'`; rejects `!result.verified` with `400`; adds audit log | `LIVE_SEC_01_FAYDA_BLOCKED_IN_PROD=PASS status=503` (`fayda_verified` remained `false`) |
| `SEC-02` | BOLA/IDOR via `REQUESTER`/`VOLUNTEER` on donor records | Deny-list check `actor.role === 'DONOR'` allowed non-donor public roles | [auth-guard.service.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/infrastructure/auth-guard.service.ts), [donors.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/donors.controller.ts), [eligibility.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/eligibility.controller.ts), [sync.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/sync.controller.ts) | Added explicit allow-list `canAccessDonorRecord()` / `requireDonorAccess()` allowing only record owner or authorized staff/admin roles | `LIVE_SEC_02_BOLA_IDOR_BLOCKED=PASS` (`403` for `VOLUNTEER`/`REQUESTER` on QR, badges, screening, and sync screening; `200` for self) |
| `SEC-03` | Unauthenticated `scryptSync` DoS on `/platform/password-hash-check` | No env guard, auth, or rate limit | [platform.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/platform.controller.ts) | Returns `404` in `NODE_ENV=production`; enforces `SUPER_ADMIN` auth + Redis rate limit (`5/min`) in non-prod | `LIVE_SEC_03_SCRYPT_DOS_DISABLED=PASS status=404` |
| `SEC-04` | Missing facility isolation on analytics, alerts, inventory, and match | Unscoped SQL queries & missing role check on `/analytics/summary` | [auth-guard.service.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/infrastructure/auth-guard.service.ts), [ops.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts), [requests-inventory.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/requests-inventory.controller.ts) | Added `resolveScopedFacilityParam()` & `assertFacilityAccess()`; restricted `/analytics/summary` to management roles; enforced facility checks on alerts, inventory list/alerts/transition/TTI, and request matching | `LIVE_SEC_04_FACILITY_ISOLATION=PASS` (`DONOR` `403`, cross-hospital analytics `403`, cross-blood-bank unit transition `403`, own scope `200`) |
| `SEC-05` | Payment webhook replay & `REFUNDED -> SUCCESS` regression | Accepted `body.signature`, lacked timestamp/nonce replay check & state machine | [005_payment_webhook_events.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/005_payment_webhook_events.sql), [ops.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts), [docker-compose.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.yml), [docker-compose.prod.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml) | Header-only `X-BloodLink-Signature`, ±5 min `X-BloodLink-Timestamp` freshness check (required in prod), persistent `payment_webhook_events` replay ledger (`409` on duplicate), strict `ALLOWED_WEBHOOK_TRANSITIONS` (`409` on terminal-state regression) | `LIVE_SEC_05_WEBHOOK_REPLAY_AND_STATE_MACHINE=PASS finalStatus=REFUNDED` (body sig `401`, missing ts `400`, stale ts `401`, first `200`, replay `409`, post-refund new-event `SUCCESS` `409`) |

### Regression Tests Added & Executed
- **New test file:** [p0-security-remediation.test.mjs](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/test/p0-security-remediation.test.mjs) (5 invariant tests covering `SEC-01`–`SEC-05`)
- **Backend build & suite:** `npm --prefix backend run build && npm --prefix backend test` → **`69 / 69` PASSED** (`0` failed, `0` skipped, `10.26s`)
- **Live NestJS (`NODE_ENV=production`) + PostgreSQL `17.12` exploit-reproduction suite:** **5 / 5 PASSED** (exit `0`)
- **Not re-run in this batch:** `web-admin` and `mobile` suites (zero frontend/mobile files modified; API contracts preserved for authorized clients), live `npm audit` (offline sandbox), and Docker/PostGIS/Redis 7 runtime tests (absent locally).

### Remaining Risks (Out of Scope for This Batch)
- `SEC-06` through `SEC-27` remain open and untouched (including PostgreSQL RLS/append-only `audit_logs`, `localStorage` tokens & SSE `?token=`, Docker non-root/hardening, Android release signing/cleartext config, `class-validator` DTOs, `PATCH /notifications/:id/read` scoping, and MFA).
- Note: `payment_webhook_events` replay rejection currently logs `PAYMENT_WEBHOOK_REPLAY_REJECTED` inside the rolled-back transaction before throwing `ConflictException`; consider moving security-rejection audit writes outside the rollback scope during a later hardening pass.


---

## 11. P1 Remediation Addendum (`SEC-06` through `SEC-09` ONLY)

**Remediation Date (UTC):** 2026-12-22  
**Scope Executed:** Strictly `SEC-06` through `SEC-09`. **`SEC-10` through `SEC-27` were NOT modified.**

| ID | Files Changed | Fix Implemented | Verification |
| --- | --- | --- | --- |
| `SEC-06` | [006_db_security_rls.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/006_db_security_rls.sql), [docker-compose.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.yml), [docker-compose.prod.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml) | Pinned `search_path = public, pg_temp` on trigger functions; added `trg_audit_logs_immutable` blocking `UPDATE`/`DELETE` on `audit_logs`; enabled RLS policies on `donor_profiles`, `blood_requests`, `blood_units`, `payments`, `app_notifications`; created least-privilege `bloodlink_app` role | `LIVE_SEC_06_AUDIT_IMMUTABLE=PASS`, `LIVE_SEC_06_RLS_AND_LEAST_PRIVILEGE=PASS` |
| `SEC-07` | [auth.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts), [events.service.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/infrastructure/events.service.ts), [ops.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/ops.controller.ts), [client.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/src/api/client.ts), [useLiveEvents.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/src/hooks/useLiveEvents.ts), [AppContext.tsx](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/src/context/AppContext.tsx) | Refresh JWT moved to `HttpOnly; SameSite=Strict; Path=/api/v1/auth` (+ `Secure` in prod) cookie `bl_refresh`; access JWT held in memory only (`localStorage.setItem` removed); SSE uses single-use 30s opaque ticket (`POST /events/ticket` → `?ticket=`) and rejects `?token=<jwt>` | `LIVE_SEC_07_HTTPONLY_COOKIE_REFRESH=PASS`, `LIVE_SEC_07_SSE_SINGLE_USE_TICKET=PASS` |
| `SEC-08` | [backend/Dockerfile](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/Dockerfile), [backend/.dockerignore](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/.dockerignore), [web-admin/Dockerfile](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/Dockerfile), [web-admin/.dockerignore](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/.dockerignore), [web-admin/nginx.conf](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/web-admin/nginx.conf), [docker-compose.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.yml), [docker-compose.prod.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml) | Non-root `USER node` & `nginxinc/nginx-unprivileged:1.27-alpine` (`USER 101`, port `8080`), `npm ci`, `.dockerignore`, `no-new-privileges:true`, `cap_drop: [ALL]`, `read_only: true` + `tmpfs`, CPU/memory resource limits | `COMPOSE_P1_HARDENING_YAML=PASS` *(live container runtime remains NOT EXECUTED — Docker absent locally)* |
| `SEC-09` | [AndroidManifest.xml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/android/app/src/main/AndroidManifest.xml), [build.gradle.kts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/android/app/build.gradle.kts), [api_client.dart](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/mobile/lib/core/api_client.dart) | Added `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`; env-based release signing with no debug-key fallback; HTTPS-only default `API_BASE_URL` (`https://api.bloodlink.et/api/v1`) and `FlutterSecureStorage` helpers (`persistTokens`/`restoreTokens`/`clearSession`) | `flutter analyze --no-pub` → `No issues found!`, `flutter test` → `+7: All tests passed!` |

### Regression Tests Added & Executed
- **New test file:** [p1-security-remediation.test.mjs](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/test/p1-security-remediation.test.mjs) (`4 / 4 PASS`)
- `npm --prefix backend run build && npm --prefix backend test` → **`73 / 73` PASSED** (`0` failed, `0` skipped, `14.12s`)
- `npm --prefix web-admin run typecheck && npm --prefix web-admin run build` → **PASSED** (`0` errors, `52 modules`, `6.00s`)
- `cd mobile && /home/maedot/flutter/bin/flutter analyze --no-pub && /home/maedot/flutter/bin/flutter test` → **PASSED** (`No issues found!`, **`+7: All tests passed!`**, `23s`)
- Live PG17 + NestJS (`NODE_ENV=production`) checks → **4 / 4 PASSED**
- **Preserved untouched (`Dec 21`):** `ethiopian_calendar.dart`, `offline_sync_queue.dart`, `certificate_pdf.dart`.
- **Remaining open:** `SEC-10`–`SEC-27`, online `npm audit`, and Docker/PostGIS/Redis 7/TLS runtime verification on a Docker-enabled host.

---

## 12. P2 Security Hardening Addendum (`SEC-10` through `SEC-27`)

**Execution Date:** 2026-12-23  
**Verification Command:** `npm --prefix backend run build && npm --prefix backend test` → **`83 / 83 PASS`** (`0` failed, `0` skipped, `6.93s`)

### Fixed & Verified in This Batch
| ID | Files Changed | Fix Implemented | Status |
| --- | --- | --- | --- |
| `SEC-10` | [security.dto.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/dto/security.dto.ts), `auth.controller.ts`, `ops.controller.ts`, `admin.controller.ts`, `public.controller.ts` | Added 14 explicit `class-validator` DTO classes and wired them into auth, contact, alert, payment, and admin endpoints so global `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`) filters fields at runtime | **FIXED** |
| `SEC-11` | `backend/src/modules/ops.controller.ts` | Scoped `PATCH /notifications/:id/read` with `recipient_user_id = $1 OR recipient_role = $3` (plus Super Admin scope) and returned `404` when no matching notification is visible | **FIXED** |
| `SEC-12` | `backend/src/modules/auth.controller.ts` | Enforced uniform `validatePasswordStrength()` (min 8 chars + digit + special char) across `/auth/register`, `/auth/reset-password`, and `/auth/change-password` | **FIXED** |
| `SEC-13` | `backend/src/modules/auth.controller.ts` | Added Redis rate limits to `/auth/logout`, `/auth/refresh`, `/auth/reset-password` and per-account temporary lockout (`auth-login-account` / `auth-login-fail`) | **FIXED** |
| `SEC-14` | `backend/src/main.ts` | Configured Express `trust proxy` (`TRUST_PROXY` env var or `1` in production behind single Nginx proxy) | **FIXED** |
| `SEC-15` | [docker-compose.prod.yml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/docker-compose.prod.yml), [users.acl.example](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/redis/users.acl.example) | Added `--maxmemory 256mb --maxmemory-policy allkeys-lru`, disabled `FLUSHALL`/`FLUSHDB`/`CONFIG`/`DEBUG`/`EVAL`, and provided a least-privilege Redis 7 ACL template | **FIXED** |
| `SEC-16` | `backend/src/main.ts` | Disabled `x-powered-by` and applied `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and production `HSTS` directly on NestJS | **FIXED** |
| `SEC-17` | `backend/src/main.ts` | Set explicit JSON body limits (`4mb` on `/api/v1/profile/avatar` only, `1mb` default, `256kb` urlencoded) | **FIXED** |
| `SEC-19` | `backend/src/core/auth-and-security.mjs`, `auth.controller.ts` | Added keyed `hmacSha256Hex()` and replaced unkeyed `sha256Hex()` for OTP challenges and password-reset token hashing | **FIXED** |
| `SEC-20` | `backend/src/modules/admin.controller.ts` | Explicitly blocked self-deactivation on `PATCH /admin/users/:id/status` | **FIXED** |
| `SEC-21` | `backend/src/modules/ops.controller.ts` | Validated `body.facilityId` exists and is active on `POST /payments/initiate` when caller has no bound facility | **FIXED** |
| `SEC-22` | `backend/src/modules/ops.controller.ts` | Added explicit `requireAnyRole(actor, ['ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF'])` and `resolveScopedFacilityParam()` on `/reports/summary` and `/reports/export` | **FIXED** |
| `SEC-23` | `backend/src/modules/auth.controller.ts` | Added non-sensitive `FAILED_LOGIN`, `FAILED_OTP_VERIFY`, and `FAILED_PASSWORD_RESET` audit entries | **FIXED** |
| `SEC-24` | `backend/src/modules/` | Deleted detached legacy stateless files `matching.controller.ts` and `inventory.controller.ts` | **FIXED** |

### Regression Tests Added
- [p2-security-hardening.test.mjs](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/test/p2-security-hardening.test.mjs) — **10 new tests** verifying `SEC-10`–`SEC-17` and `SEC-19`–`SEC-24`.

### Remaining Deferred Items
- **`SEC-18` (TOTP MFA for `SUPER_ADMIN` / `ADMIN`):** Deferred — requires DB schema migration, TOTP enrollment QR flow, recovery codes, and login step-up UI.
- **`SEC-25` (`web-admin/nginx.conf` CSP `'unsafe-inline'` for `style-src`):** Deferred — requires refactoring React inline `style={{...}}` attributes or adding runtime nonces.
- **`SEC-26` (Git history secret scan):** Deferred — project root is not yet initialized as a Git repository.
- **`SEC-27` (Live external providers — Telebirr/CBE Birr/Card/SMS/FCM/Fayda):** Deferred — requires real production API credentials, sandbox/live webhook contracts, and outbound timeout/retry/circuit-breaker wrappers.

---

## 13. Admin TOTP MFA Addendum (`SEC-18`)

**Execution Date:** 2026-12-23  
**Verification Command:** `npm --prefix backend run build && npm --prefix backend test` → **`87 / 87 PASS`** (`0` failed, `0` skipped, `7.77s`)

### Implemented
- **Migration [007_admin_totp_mfa.sql](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/db/migrations/007_admin_totp_mfa.sql):** Additive columns `mfa_enabled` (default `FALSE`), `mfa_secret_encrypted`, `mfa_recovery_hashes`, `mfa_enrolled_at` on `users` + partial index; mounted in `infra/docker-compose.prod.yml`.
- **Crypto Helper [totp.mjs](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/core/totp.mjs):** Zero-dependency RFC 6238 TOTP generator/verifier (`±1` step window, `timingSafeEqual`), Base32 encoder/decoder, `otpauth://` URI builder, AES-256-GCM secret encryption/decryption (random 12-byte IV + auth tag), and HMAC-hashed single-use recovery codes.
- **API Endpoints ([auth.controller.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/modules/auth.controller.ts) & [security.dto.ts](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/src/dto/security.dto.ts)):**
  - `POST /api/v1/auth/mfa/enroll` (`SUPER_ADMIN`, `SYSTEM_ADMIN`, `ADMIN`)
  - `POST /api/v1/auth/mfa/verify-enroll` (confirms TOTP & enables `mfa_enabled = TRUE`)
  - `POST /api/v1/auth/mfa/disable` (requires password + valid TOTP or recovery code)
  - `POST /api/v1/auth/login` enforces TOTP / single-use recovery code whenever `mfa_enabled = TRUE` (logs `FAILED_MFA_LOGIN` / `MFA_RECOVERY_CODE_USED`); optional `MFA_ENFORCE_ADMINS=true` blocks non-enrolled admin logins in production.
- **Tests:** 4 new tests in [mfa-totp.test.mjs](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/backend/test/mfa-totp.test.mjs).
- **Remaining non-code items:** Web Admin MFA enrollment/login input UI (optional UX follow-up), `mobile/.git` consolidation decision, `SEC-25` (CSP `'unsafe-inline'`), `SEC-27` (live external providers), and real Docker/PostGIS/Redis 7/TLS staging run (`infra/scripts/verify-staging.sh`).
