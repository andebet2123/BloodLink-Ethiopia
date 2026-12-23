# BloodLink Ethiopia — Staging Infrastructure Verification Report

**Date (UTC):** 2026-12-22  
**Project Root:** `/home/maedot/Documents/Blood Donation Management System`  
**Git Status:** Not a Git repository (`fatal: not a git repository`)  
**Host Tools Available:** Node.js `v20.19.2`, PostgreSQL `17.12` binaries, Flutter `3.47.7` (Dart `3.13.5`), Python `3.13.5` (`PyYAML`), `openssl`, `gpg`  
**Host Tools Missing:** `docker`, `docker-compose`, `podman`, `redis-server`, `redis-cli`, Debian `postgis` package, `rclone`, `aws`, `age`

**Allowed Statuses:** `PASS` | `FAIL` | `BLOCKED` | `NOT EXECUTED`

---

## 1. Exact Files Created
- `infra/nginx/tls.prod.conf.example` — Production TLS 1.2/1.3 reverse proxy template (HTTP→HTTPS `301`, HSTS `max-age=63072000; includeSubDomains; preload`, CSP, security headers, SSE unbuffered proxy)
- `infra/scripts/verify-staging.sh` — Runnable Docker/PostGIS/Redis 7 staging verification script for a Docker-enabled host
- `docs/STAGING_INFRASTRUCTURE_VERIFICATION.md` — This report

## 2. Exact Files Modified
- `web-admin/Dockerfile` — Added `COPY public ./public` so all 10 local SVG assets in `web-admin/public/images/` are bundled inside Nginx container builds (defect discovered during audit)
- `web-admin/nginx.conf` — Added strict `Content-Security-Policy` header alongside `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off`, and unbuffered SSE block
- `infra/scripts/backup-db.sh` — Added optional AES-256 GPG encryption (`BACKUP_ENCRYPTION_PASSPHRASE_FILE`), immediate plaintext `.dump` removal after encryption, optional `OFFHOST_REMOTE` sync via `rclone`, and `.dump.gpg` retention pruning
- `infra/scripts/restore-db.sh` — Added `.dump.gpg` decryption after SHA-256 verification and protected-DB guard refusing restores into `bloodlink` or `postgres` unless `ALLOW_PRIMARY_RESTORE=true`

**Protected Flutter files preserved untouched (`Dec 21`):**
- `mobile/lib/core/ethiopian_calendar.dart`
- `mobile/lib/core/offline_sync_queue.dart`
- `mobile/lib/core/certificate_pdf.dart`

---

## 3. Docker Compose Validation Results

| Check | Status | Notes |
| --- | --- | --- |
| `docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml config` | **BLOCKED** | Docker Engine & Compose v2.24+ are not installed on this host |
| Static YAML structure & `!override` port/seed audit (`PyYAML`) | **PASS** | `postgres`/`redis`/`backend` use `ports: !override []`; `postgres` prod `volumes: !override` excludes `001_seed_data.sql`; `redis` enforces `--requirepass`; `backend` sets `NODE_ENV=production`, `ENABLE_SWAGGER=false`, `REQUIRE_HTTPS=true` |
| `web-admin/Dockerfile` static asset bundling fix | **PASS** | Fixed missing `COPY public ./public` (10 SVG assets verified present) |
| Live container build, healthchecks, restart policies & network isolation | **BLOCKED** | Run `./infra/scripts/verify-staging.sh` on a Docker-enabled host |

**Commands to execute on a Docker-enabled staging host:**
```bash
cd infra
cp .env.example .env && chmod 600 .env   # populate strong random secrets & explicit CORS_ORIGIN
./scripts/verify-staging.sh
```

---

## 4. PostgreSQL / PostGIS Runtime Evidence

| Check | Status | Evidence |
| --- | --- | --- |
| `postgis/postgis:16-3.4` container start | **BLOCKED** | No Docker Engine locally |
| `SELECT PostGIS_Version();` & real PostGIS spatial query | **BLOCKED** | Debian `postgis` OS package not installed locally |
| Local PostgreSQL `17.12` migrations `001`–`004` + seed compatibility (via `pg17_compat_preamble.sql` shim) | **PASS** | Applied cleanly with `ON_ERROR_STOP=1` (`compat=107`, `units=6`, `users=8`) |
| DB persistence across container restart | **BLOCKED** | Requires Docker volume restart test on staging host |

---

## 5. Real Redis 7 Authentication & Persistence Evidence

| Check | Status | Evidence |
| --- | --- | --- |
| Real `redis:7-alpine` container start with `--requirepass` & AOF persistence | **BLOCKED** | `redis-server` and Docker are not installed on this host |
| Real Redis `INCR`, `PEXPIRE`, `PUBLISH`/`SUBSCRIBE`, reconnect & restart persistence | **NOT EXECUTED** | Requires real Redis 7 daemon (previous turn tested against a loopback RESP2 broker only, which is **not** a substitute for Redis 7) |
| Application-level Redis outage safe degradation (`REDIS_URL` unreachable port `59999`) | **PASS** | Verified in prior run against live NestJS + PG17 (`dbOk=true`, `redisMode=degraded-unavailable`, local fallback active, `publicStatus=200`) |

---

## 6. Two-Instance Integration Results

| Check | Status | Evidence |
| --- | --- | --- |
| Two NestJS (`NODE_ENV=production`) instances sharing real PostgreSQL 17.12 + **real Redis 7** | **BLOCKED** | Real Redis 7 not installed locally |
| Two NestJS instances sharing PostgreSQL 17.12 + loopback RESP2 broker (protocol test) | **PASS** | Verified in prior run: `A->B` SSE Pub/Sub delivery, distributed rate limit (`A:200,A:200,B:200,B:200,A:400`), concurrent sync deduplication (`appt=1 scr=1 vol=1`) |
| Restarting one NestJS instance against real Redis 7 + PostGIS | **NOT EXECUTED** | Requires staging Docker host |

---

## 7. TLS / HSTS Verification

| Check | Status | Evidence |
| --- | --- | --- |
| Static Nginx security headers (`web-admin/nginx.conf` + `infra/nginx/tls.prod.conf.example`) | **PASS** | `server_tokens off`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Content-Security-Policy`, `client_max_body_size 4m`, SSE `proxy_buffering off` + `proxy_read_timeout 3600s` |
| Live HTTPS termination, HTTP→HTTPS redirect, real TLS cert, HSTS live header | **NOT EXECUTED** | No public domain, DNS, or TLS certificate provisioned on this host |

---

## 8. External Provider Readiness

| Provider | Env Vars Referenced | Code Mode | Live Status |
| --- | --- | --- | --- |
| `TELEBIRR` | `TELEBIRR_APP_ID`, `TELEBIRR_APP_KEY`, `TELEBIRR_PUBLIC_KEY` | Sandbox adapter + HMAC webhook + idempotency | **NOT EXECUTED** (live HTTP client & creds not configured) |
| `CBE_BIRR` | `CBE_BIRR_MERCHANT_ID`, `CBE_BIRR_API_KEY` | Sandbox adapter + HMAC webhook + idempotency | **NOT EXECUTED** (live HTTP client & creds not configured) |
| `CARD_GATEWAY` | `CARD_GATEWAY_SECRET_KEY`, `CARD_GATEWAY_WEBHOOK_SECRET` | Sandbox adapter (raw card/CVV/PIN blocked) | **NOT EXECUTED** (live HTTP client & creds not configured) |
| `BANK_TRANSFER` | `BANK_SETTLEMENT_WEBHOOK_SECRET` | Sandbox adapter + HMAC webhook | **NOT EXECUTED** (live creds not configured) |
| `SMS` | `SMS_PROVIDER` (`mock`) | Mock SMS (`devOtp` suppressed when `NODE_ENV=production`) | **NOT EXECUTED** (live SMS provider not configured) |
| `FCM` | `FCM_ENABLED` (`false`) | Feature flag only | **NOT EXECUTED** (Firebase credentials not configured) |
| `FAYDA` | `FAYDA_MODE` (`sandbox`) | Sandbox hash mock | **NOT EXECUTED** (live Fayda API not configured) |

- **Secrets hygiene:** `find . -maxdepth 3 -name ".env*"` returned only `./infra/.env.example`. No committed credentials exist.
- **Voluntary donation rule:** Confirmed intact — no payment condition exists on blood donation.

---

## 9. Backup and Restore Verification

| Check | Status | Evidence |
| --- | --- | --- |
| Shell syntax (`bash -n backup-db.sh restore-db.sh verify-staging.sh`) | **PASS** | `SHELL_SYNTAX_OK` |
| GPG AES-256 encrypted backup + plaintext removal + SHA-256 sidecar | **PASS** | `BACKUP_OK: .../bloodlink_20261222T150715Z.dump.gpg`, `CHECKSUM_OK`, `PLAINTEXT_REMOVED=PASS` |
| Primary database overwrite guard (`PGDATABASE=bloodlink`) | **PASS** | `PRIMARY_GUARD=PASS` (refused overwrite without `ALLOW_PRIMARY_RESTORE=true`) |
| SHA-256 verify + GPG decrypt + isolated `pg_restore` into `bloodlink_restore_test` | **PASS** | `GPG_RESTORE_OK compat=107 units=6 users=8 sync_log=0` |
| Automated off-host replication (`OFFHOST_REMOTE` via `rclone`) & cron schedule | **NOT EXECUTED** | `rclone`/remote object storage credentials not configured locally |

---

## 10. Backend, Web, and Flutter Regression Results

| Suite | Command | Status | Result |
| --- | --- | --- | --- |
| Backend build + tests (incl. route-coverage gate) | `npm --prefix backend run build && npm --prefix backend test` | **PASS** | Exit `0`; **64 / 64 passed** (`0` failed, `0` skipped, `8.63s`) |
| Web Admin typecheck + production build | `npm --prefix web-admin run typecheck && npm --prefix web-admin run build` | **PASS** | Exit `0`; `52 modules`, `dist/assets/index-CBJwz1Zx.js` `276.68 kB` (`6.65s`) |
| Flutter analyze + tests | `cd mobile && /home/maedot/flutter/bin/flutter analyze --no-pub && /home/maedot/flutter/bin/flutter test` | **PASS** | `No issues found!` (`15.2s`); **`+7: All tests passed!`** (`16s`) |

---

## 11. Security Issues Discovered and Fixed
1. **`web-admin/Dockerfile` missing `COPY public ./public`** — all 10 local SVG images would have 404'd in container deployments. Fixed.
2. **`web-admin/nginx.conf` missing `Content-Security-Policy`** — added strict SPA/SSE-compatible CSP. Fixed.
3. **`infra/scripts/backup-db.sh` plaintext-only dumps** — added optional GPG AES-256 encryption with automatic plaintext removal and off-host `rclone` hook. Fixed and verified.
4. **`infra/scripts/restore-db.sh` lacked primary DB overwrite guard** — now refuses restoring into `bloodlink` or `postgres` unless `ALLOW_PRIMARY_RESTORE=true`. Fixed and verified.

---

## 12. Remaining Blockers
1. No Docker Engine / Compose v2.24+ available on this host to execute `docker compose config/up`, container healthchecks, port-exposure checks, and restart persistence tests.
2. No native `postgis/postgis:16-3.4` instance available to verify `PostGIS_Version()` and spatial queries.
3. No real `redis:7-alpine` daemon available to verify real Redis authentication, AOF persistence, reconnect, and two-instance tests.
4. No public domain or real TLS certificate to verify live HTTPS termination, HTTP→HTTPS redirect, and HSTS.
5. No live external provider HTTP clients/credentials (`TELEBIRR`, `CBE_BIRR`, `CARD_GATEWAY`, `SMS`, `FCM`, `FAYDA`).
6. No off-host encrypted backup destination credentials (`OFFHOST_REMOTE` / `rclone` / object storage IAM).

---

## 13. Exact Commands Used
- `pwd && (git status -s 2>&1 || echo "NOT_A_GIT_REPO") && ls -la infra/ infra/scripts/ && which docker docker-compose podman redis-server openssl gpg age rclone aws 2>&1 || true`
- `ls -la web-admin/public/images/ ; grep -rnE "process\.env\." backend/src/ ; grep -rnE "TELEBIRR|CBE_BIRR|CARD_GATEWAY|SMS_PROVIDER|FCM_|FAYDA_" backend/src/ infra/ ; find . -maxdepth 3 -name ".env*" -not -path "*/node_modules/*"`
- `chmod +x infra/scripts/backup-db.sh infra/scripts/restore-db.sh infra/scripts/verify-staging.sh && bash -n ...`
- Ephemeral PG17 + `GNUPGHOME` encrypted `backup-db.sh` → `PRIMARY_GUARD` → `restore-db.sh` drill
- `npm --prefix backend run build && npm --prefix backend test`
- `npm --prefix web-admin run typecheck && npm --prefix web-admin run build`
- `cd mobile && /home/maedot/flutter/bin/flutter analyze --no-pub && /home/maedot/flutter/bin/flutter test`

---

## 14. Final Deployment Gate Decision

- **Application & Regression Gate:** **PASS** (Backend `64/64`, Web Admin build `0` errors, Flutter `No issues` & `7/7`, GPG encrypted backup/restore `PASS`)
- **Staging Infrastructure Verification:** **BLOCKED** (requires executing `./infra/scripts/verify-staging.sh` on a Docker Compose v2.24+ host with real `postgis/postgis:16-3.4` and `redis:7-alpine`)
- **PUBLIC PRODUCTION: NO-GO** (retain until Docker/PostGIS/Redis 7 runtime, live TLS/HSTS, encrypted off-host backup sync, and required live external provider integrations have actual verification evidence)
