#!/usr/bin/env bash
# BloodLink Ethiopia — Automated PostgreSQL Backup Script
# Creates a compressed custom-format dump, optional AES-256 GPG encryption,
# SHA-256 checksum sidecar, and strict 0600 file permissions.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DATABASE_URL="${DATABASE_URL:-}"
PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-bloodlink}"
PGDATABASE="${PGDATABASE:-bloodlink}"
BACKUP_ENCRYPTION_PASSPHRASE_FILE="${BACKUP_ENCRYPTION_PASSPHRASE_FILE:-}"
OFFHOST_REMOTE="${OFFHOST_REMOTE:-}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RAW_DUMP="${BACKUP_DIR}/bloodlink_${STAMP}.dump"

if [ -n "$DATABASE_URL" ]; then
  pg_dump --format=custom --no-owner --no-acl --dbname="$DATABASE_URL" --file="$RAW_DUMP"
else
  pg_dump --format=custom --no-owner --no-acl -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" --file="$RAW_DUMP"
fi

chmod 600 "$RAW_DUMP"

FINAL_FILE="$RAW_DUMP"
if [ -n "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" ]; then
  if [ ! -f "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" ]; then
    echo "Passphrase file not found: $BACKUP_ENCRYPTION_PASSPHRASE_FILE" >&2
    rm -f "$RAW_DUMP"
    exit 1
  fi
  ENC_FILE="${RAW_DUMP}.gpg"
  gpg --batch --yes --symmetric --cipher-algo AES256 \
      --passphrase-file "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" \
      --output "$ENC_FILE" "$RAW_DUMP"
  rm -f "$RAW_DUMP"
  chmod 600 "$ENC_FILE"
  FINAL_FILE="$ENC_FILE"
fi

sha256sum "$FINAL_FILE" > "${FINAL_FILE}.sha256"
chmod 600 "${FINAL_FILE}.sha256"

# Optional off-host replication (requires rclone or aws CLI configured on host)
if [ -n "$OFFHOST_REMOTE" ]; then
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$FINAL_FILE" "$OFFHOST_REMOTE"
    rclone copy "${FINAL_FILE}.sha256" "$OFFHOST_REMOTE"
    echo "OFFHOST_SYNC_OK: ${OFFHOST_REMOTE}"
  else
    echo "OFFHOST_SYNC_SKIPPED: rclone not installed" >&2
    exit 2
  fi
fi

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -type f \( -name "bloodlink_*.dump" -o -name "bloodlink_*.dump.sha256" -o -name "bloodlink_*.dump.gpg" -o -name "bloodlink_*.dump.gpg.sha256" \) -mtime "+${RETENTION_DAYS}" -delete

echo "BACKUP_OK: ${FINAL_FILE}"
echo "CHECKSUM_OK: ${FINAL_FILE}.sha256"
