#!/usr/bin/env bash
# One-time provisioning for AISLOP.
# Creates a dedicated PostgreSQL container so AISLOP never shares a database with
# another application on the same host. Idempotent: safe to run again.
#
# Before running, set the variables at the top to match your machine.
set -euo pipefail

# Where the project tree lives on this machine.
PROJECT_DIR="${PROJECT_DIR:-/path/to/ai-slop}"

# Where the production-like storage tree lives during development.
STORAGE_DIR="${STORAGE_DIR:-$PROJECT_DIR/storage}"

# Database container name and port (127.0.0.1 only).
CONTAINER="${CONTAINER:-aislop-db}"
PORT="${PORT:-5433}"
DB_NAME="${DB_NAME:-aislop}"
DB_USER="${DB_USER:-aislop}"
VOLUME="${VOLUME:-aislop_pgdata}"

ENV_FILE="$PROJECT_DIR/.env.local"
ADMIN_PASSWORD_FILE="$PROJECT_DIR/.admin-initial-password"

mkdir -p "$STORAGE_DIR/components" "$STORAGE_DIR/drafts" \
         "$STORAGE_DIR/previews" "$STORAGE_DIR/tmp"

if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "container $CONTAINER already exists"
  docker start "$CONTAINER" >/dev/null 2>&1 || true
  if [ -f "$ENV_FILE" ]; then
    echo "env file present; nothing else to do"
    docker ps --filter "name=$CONTAINER" --format '{{.Names}} {{.Status}}'
    exit 0
  fi
  echo "ERROR: container exists but $ENV_FILE is missing. Recreate the container to set a new password." >&2
  exit 1
fi

PW=$(openssl rand -hex 24)
SESSION=$(openssl rand -hex 32)

if ! docker image inspect postgres:17-alpine >/dev/null 2>&1; then
  docker pull postgres:17-alpine
fi

docker volume create "$VOLUME" >/dev/null

docker run -d \
  --name "$CONTAINER" \
  --restart unless-stopped \
  -e POSTGRES_USER="$DB_USER" \
  -e POSTGRES_PASSWORD="$PW" \
  -e POSTGRES_DB="$DB_NAME" \
  -p "127.0.0.1:$PORT:5432" \
  -v "$VOLUME":/var/lib/postgresql/data \
  --memory 1g --memory-swap 1g \
  --log-opt max-size=10m --log-opt max-file=3 \
  postgres:17-alpine >/dev/null

echo "waiting for postgres to accept connections..."
for i in $(seq 1 40); do
  if docker exec "$CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    echo "postgres ready after ${i}s"
    break
  fi
  sleep 1
done

cat > "$ENV_FILE" <<EOF
DATABASE_URL=postgresql://$DB_USER:$PW@127.0.0.1:$PORT/$DB_NAME
SESSION_SECRET=$SESSION
PUBLIC_ORIGIN=https://aislop.it
STORAGE_ROOT=$STORAGE_DIR
AISLOP_CHROMIUM=on
NODE_ENV=development
EOF
chmod 600 "$ENV_FILE"

ADMIN_PW=$(openssl rand -base64 18 | tr -d '=+/')
printf '%s\n' "$ADMIN_PW" > "$ADMIN_PASSWORD_FILE"
chmod 600 "$ADMIN_PASSWORD_FILE"

echo "wrote $ENV_FILE (mode 600)"
echo "wrote $ADMIN_PASSWORD_FILE (mode 600)"
echo "admin password is in $ADMIN_PASSWORD_FILE — change it at the first login"
docker ps --filter "name=$CONTAINER" --format '{{.Names}} {{.Status}} {{.Ports}}'
