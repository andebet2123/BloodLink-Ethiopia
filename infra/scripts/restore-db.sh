#!/usr/bin/env bash
# BloodLink Ethiopia — Verified PostgreSQL Restore Script
# Verifies SHA-256 checksum, optionally decrypts GPG AES-256 backups,
# and guards against accidental overwrite of primary databases.
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.dump|backup.dump.gpg>" >&2
  exit 1
fi

BACKUP_FILE="$1"
SUM_FILE="${BACKUP_FILE}.sha256"
PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-bloodlink}"
PGDATABASE="${PGDATABASE:-bloodlink_restore_test}"
BACKUP_ENCRYPTION_PASSPHRASE_FILE="${BACKUP_ENCRYPTION_PASSPHRASE_FILE:-}"
ALLOW_PRIMARY_RESTORE="${ALLOW_PRIMARY_RESTORE:-false}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [[ "$PGDATABASE" == "bloodlink" || "$PGDATABASE" == "postgres" ]] && [ "$ALLOW_PRIMARY_RESTORE" != "true" ]; then
  echo "REFUSING restore into protected database '$PGDATABASE'. Use an isolated staging DB or set ALLOW_PRIMARY_RESTORE=true." >&2
  exit 1
fi

if [ -f "$SUM_FILE" ]; then
  sha256sum --check "$SUM_FILE"
else
  echo "Checksum file missing: $SUM_FILE" >&2
  exit 1
fi

RESTORE_SOURCE="$BACKUP_FILE"
TEMP_DECRYPT=""
cleanup() {
  if [ -n "$TEMP_DECRYPT" ] && [ -f "$TEMP_DECRYPT" ]; then rm -f "$TEMP_DECRYPT"; fi
}
trap cleanup EXIT

if [[ "$BACKUP_FILE" == *.gpg ]]; then
  if [ -z "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" ] || [ ! -f "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" ]; then
    echo "BACKUP_ENCRYPTION_PASSPHRASE_FILE is required to decrypt .gpg backup." >&2
    exit 1
  fi
  TEMP_DECRYPT="$(mktemp /tmp/bloodlink_restore_XXXXXX.dump)"
  chmod 600 "$TEMP_DECRYPT"
  gpg --batch --yes --decrypt \
      --passphrase-file "$BACKUP_ENCRYPTION_PASSPHRASE_FILE" \
      --output "$TEMP_DECRYPT" "$BACKUP_FILE"
  RESTORE_SOURCE="$TEMP_DECRYPT"
fi

pg_restore --clean --if-exists --no-owner --no-acl -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" "$RESTORE_SOURCE"
echo "RESTORE_OK: Restored ${BACKUP_FILE} into ${PGDATABASE}"
