#!/usr/bin/env bash
# Backup the AISLOP database and storage tree, keep the last 14 archives.
# Usage: bash deploy/backup.sh [--quiesce]
#
# Before running, set the variables at the top to match your machine.
set -euo pipefail

DEST_ROOT="${DEST_ROOT:-/opt/backups/aislop}"
STAMP=$(date +%Y%m%d-%H%M%S)
TARGET="$DEST_ROOT/$STAMP"
APP="${APP:-/opt/apps/aislop}"
CONTAINER="${CONTAINER:-aislop-db}"

mkdir -p "$TARGET"

if [ "${1:-}" = "--quiesce" ]; then
  echo "pausing the worker so the archive is consistent"
  systemctl stop aislop-worker.service || true
  trap 'systemctl start aislop-worker.service' EXIT
fi

docker exec "$CONTAINER" pg_dump -U aislop -d aislop --clean --if-exists | gzip -9 > "$TARGET/aislop.sql.gz"
tar -czf "$TARGET/storage.tar.gz" -C "$APP" storage
install -m 600 "$APP/.env.production" "$TARGET/env.production" 2>/dev/null || true

{
  echo "timestamp: $STAMP"
  echo "database: $(stat -c%s "$TARGET/aislop.sql.gz") bytes"
  echo "storage:  $(stat -c%s "$TARGET/storage.tar.gz") bytes"
  echo "commit:   $(cd "$APP" && git rev-parse HEAD 2>/dev/null || echo 'not a git tree')"
  sha256sum "$TARGET/aislop.sql.gz" "$TARGET/storage.tar.gz"
} > "$TARGET/manifest.txt"

ls -1dt "$DEST_ROOT"/*/ | tail -n +15 | xargs -r rm -rf

echo "backup written to $TARGET"
cat "$TARGET/manifest.txt"
