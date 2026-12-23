# BloodLink Ethiopia — Database Backup & Disaster Recovery Runbook

## 1. Automated Backup Script
- Script: [backup-db.sh](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/scripts/backup-db.sh)
- Produces a compressed PostgreSQL custom dump (`bloodlink_<UTC>.dump`) + SHA-256 checksum sidecar (`.sha256`), enforces `chmod 700` on directory & `chmod 600` on files, and prunes backups older than `RETENTION_DAYS` (default `14`).
- Example cron (daily at 02:00 UTC):
  ```cron
  0 2 * * * PGHOST=127.0.0.1 PGPORT=5432 PGUSER=bloodlink PGDATABASE=bloodlink BACKUP_DIR=/var/backups/bloodlink /opt/bloodlink/infra/scripts/backup-db.sh
  ```

## 2. Verified Restore Script
- Script: [restore-db.sh](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/infra/scripts/restore-db.sh)
- **Verifies SHA-256 checksum BEFORE touching the target database**, then runs `pg_restore --clean --if-exists --no-owner --no-acl`.
- Always test restores into an isolated database first (`PGDATABASE=bloodlink_restore_test`).

## 3. Credential & Encryption Requirements (Production)
- Store `PGPASSWORD` in a `0600` `.pgpass` file or secret manager (never commit credentials or backups to git).
- Encrypt off-site backup copies at rest (e.g., `age`, `gpg`, or encrypted object storage bucket) with restricted IAM roles.
- Run a quarterly restore drill and record RPO/RTO verification results in operations logs.
