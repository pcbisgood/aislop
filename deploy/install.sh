#!/usr/bin/env bash
# Install or update AISLOP at the production directory and (re)start its services.
# Safe to run again. It never edits another application's files or services.
#
# Before running, set the variables at the top to match your machine.
set -euo pipefail

# Project tree on this machine.
SRC="${SRC:-/path/to/ai-slop}"

# Where AISLOP is installed in production.
DEST="${DEST:-/opt/apps/aislop}"
ENV_FILE="$DEST/.env.production"

if [ ! -d "$SRC/.next" ]; then
  echo "No production build found. Run 'npm run build' first." >&2
  exit 1
fi

mkdir -p "$DEST/storage/components" "$DEST/storage/drafts" \
         "$DEST/storage/previews" "$DEST/storage/tmp"

rsync -a --delete \
  --exclude 'node_modules' \
  --exclude '.git' \
  --exclude 'var' \
  --exclude '.env.local' \
  --exclude '.admin-initial-password' \
  --exclude 'storage' \
  "$SRC"/ "$DEST"/

# Dependencies are unchanged most of the time; copy only when missing.
if [ ! -d "$DEST/node_modules" ] || [ "$SRC/package.json" -nt "$DEST/node_modules" ]; then
  echo "installing dependencies in $DEST"
  ( cd "$DEST" && npm install --omit=dev --no-audit --no-fund )
fi

if [ ! -d "$DEST/node_modules/tsx" ] && [ -d "$SRC/node_modules/tsx" ]; then
  cp -a "$SRC/node_modules/tsx" "$DEST/node_modules/" 2>/dev/null || true
fi

# Storage is copied once so relative paths in the database stay valid.
if [ -z "$(ls -A "$DEST/storage/components" 2>/dev/null)" ] && [ -d "$SRC/storage/components" ]; then
  rsync -a "$SRC/storage"/ "$DEST/storage"/
fi

if [ ! -f "$ENV_FILE" ]; then
  DB_URL=$(grep -E '^DATABASE_URL=' "$SRC/.env.local" | cut -d= -f2-)
  SESSION=$(grep -E '^SESSION_SECRET=' "$SRC/.env.local" | cut -d= -f2-)
  cat > "$ENV_FILE" <<EOF
DATABASE_URL=$DB_URL
SESSION_SECRET=$SESSION
PUBLIC_ORIGIN=https://aislop.it
INTERNAL_ORIGIN=http://127.0.0.1:3210
STORAGE_ROOT=$DEST/storage
AISLOP_CHROMIUM=on
NODE_ENV=production
EOF
  chmod 600 "$ENV_FILE"
  echo "wrote $ENV_FILE"
fi

install -m 644 "$SRC/deploy/aislop.service" /etc/systemd/system/aislop.service
install -m 644 "$SRC/deploy/aislop-worker.service" /etc/systemd/system/aislop-worker.service
install -m 644 "$SRC/deploy/aislop-tls.service" /etc/systemd/system/aislop-tls.service
install -m 644 "$SRC/deploy/aislop-tls.timer" /etc/systemd/system/aislop-tls.timer
systemctl daemon-reload
systemctl enable aislop.service aislop-worker.service >/dev/null 2>&1 || true
systemctl restart aislop-worker.service
systemctl restart aislop.service

# nginx vhost, added once, never overwriting another site
mkdir -p /var/www/acme/.well-known/acme-challenge
install -m 644 "$SRC/deploy/aislop-upstream.conf" /etc/nginx/conf.d/aislop-upstream.conf
if [ ! -f /etc/nginx/sites-enabled/aislop.it.tls.conf ]; then
  install -m 644 "$SRC/deploy/aislop.it.conf" /etc/nginx/sites-available/aislop.it.conf
  ln -sf /etc/nginx/sites-available/aislop.it.conf /etc/nginx/sites-enabled/aislop.it.conf
  if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx
    echo "nginx vhost (HTTP) installed and reloaded"
  else
    echo "nginx config test failed; vhost installed but nginx NOT reloaded" >&2
    nginx -t || true
  fi
else
  echo "nginx TLS vhost is active"
  systemctl reload nginx
fi

# The certificate needs the DNS change first; the timer retries until then.
if [ ! -f /etc/letsencrypt/live/aislop.it/fullchain.pem ]; then
  systemctl enable --now aislop-tls.timer >/dev/null 2>&1 || true
  echo "TLS pending: aislop-tls.timer will retry every 10 minutes"
else
  systemctl disable --now aislop-tls.timer >/dev/null 2>&1 || true
  certbot renew --quiet --no-random-sleep-on-renew 2>/dev/null || true
  echo "TLS certificate present"
fi

sleep 2
systemctl --no-pager --lines=0 status aislop.service aislop-worker.service | sed -n '1,20p'
echo
echo "local check:"
curl -s -o /dev/null -w '  http://127.0.0.1:3210/ -> %{http_code}\n' http://127.0.0.1:3210/ || true
echo "done"
