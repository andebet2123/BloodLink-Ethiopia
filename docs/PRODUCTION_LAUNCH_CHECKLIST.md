# BloodLink Ethiopia — Production Launch Checklist

**Last Updated:** 2026-12-23  
**Current Verdict:**
- **Capstone / Demo / Local Development / Controlled Staging:** **READY**
- **Public Production (live hospitals/donors):** **Complete items 1–4 below first**

---

## 1. Staging Infrastructure Run (Docker Engine + Compose v2.24+)
- Docker `29.10.2` and Compose `v5.8.1` are installed locally, and merged `docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml config --quiet` passed.
- On a host with the Docker daemon running:
  ```bash
  cd infra
  # Confirm infra/.env (chmod 0600) contains strong random secrets & explicit CORS_ORIGIN
  ./scripts/verify-staging.sh
  ```
- Confirm:
  - `SELECT PostGIS_Version();` returns PostGIS 3.4+.
  - `users.mfa_enabled` exists (migration `007_admin_totp_mfa.sql`).
  - Unauthenticated Redis `PING` is rejected and `FLUSHALL` is disabled.
  - `postgres`, `redis`, and `backend` expose zero public host ports.
  - TLS certificate (`infra/nginx/tls.prod.conf.example`) serves HTTPS with HSTS.
  - Optional: copy `infra/redis/users.acl.example` → `infra/redis/users.acl` (`chmod 0600`) for least-privilege Redis ACLs.

---

## 2. Live External Providers (`SEC-27`)
Replace sandbox/mock credentials in server environment only (never commit):
- **SMS Gateway:** Ethio Telecom / approved provider credentials + delivery webhook verification.
- **FCM Push:** Server service account JSON stored outside repo (`GOOGLE_APPLICATION_CREDENTIALS`).
- **Fayda ID:** Set `FAYDA_MODE=live` only after official National ID API integration & MOU.
- **Payments (voluntary support only):** Live `TELEBIRR` / `CBE_BIRR` / card gateway secrets + `PAYMENT_MODE=live` + signed webhook timestamp verification (`X-BloodLink-Timestamp`).
- **Admin MFA Enforcement:** Set `MFA_ENFORCE_ADMINS=true` after all `SUPER_ADMIN` / `ADMIN` accounts enroll via **Profile → Two-Factor Authentication**.

---

## 3. Operational & Security Readiness
- Enable encrypted off-host PostgreSQL backups (`infra/scripts/backup-db.sh` with `BACKUP_ENCRYPTION_PASSPHRASE_FILE` + `OFFHOST_REMOTE`) and test periodic isolated restores (`infra/scripts/restore-db.sh`).
- Configure uptime monitoring & error alerting on `/api/v1/health/ready` and container logs.
- Run `npm audit --omit=dev` in CI (`.github/workflows/ci.yml`) on every PR and resolve any High/Critical advisories.
- Optional hardening (`SEC-25`): refactor React inline styles to tighten `web-admin/nginx.conf` CSP `style-src` without `'unsafe-inline'`.

---

## 4. Final QA & Compliance Sign-Off
- Test rendered **Web Admin / Public Home** (Light/Dark/System, `am`/`en`, desktop/tablet/mobile) in Chrome.
- Test signed release **Android APK** (`API 26+`, non-debug keystore via CI env secrets) on real devices: offline QR card, offline appointment queue sync, Amharic/English, Drawer/About/Contact/Login/Register.
- Replace generated demo photography with documentary photos accompanied by signed donor/staff model releases before national public launch.
- Obtain institutional clinical & legal sign-off (ENBBS policy + PDPP Proclamation No. 1321/2024).
