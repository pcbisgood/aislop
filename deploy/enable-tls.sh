#!/usr/bin/env bash
# Request the Let's Encrypt certificate and switch the site to HTTPS.
# Safe to run many times: it waits until DNS points here, and does nothing
# when a valid certificate already exists.
#
# Before running, set the variables at the top to match your machine.
set -euo pipefail

DOMAIN="${DOMAIN:-aislop.it}"
WWW="${WWW:-www.aislop.it}"
HOST_IP="${HOST_IP:-<your server public IP>}"
WEBROOT="${WEBROOT:-/var/www/acme}"
SRC="${SRC:-/path/to/ai-slop}"
EMAIL="${TLS_EMAIL:-hello@aislop.it}"
LOG="${LOG:-/var/log/aislop-tls.log}"

log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }

mkdir -p "$WEBROOT/.well-known/acme-challenge" "$(dirname "$LOG")"

install -m 644 "$SRC/deploy/aislop-upstream.conf" /etc/nginx/conf.d/aislop-upstream.conf

if [ -f /etc/nginx/sites-enabled/aislop.it.tls.conf ] &&
   [ -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ] &&
   openssl x509 -checkend $((30 * 86400)) -noout -in /etc/letsencrypt/live/$DOMAIN/fullchain.pem >/dev/null 2>&1; then
  log "certificate present and HTTPS already active; nothing to do"
  exit 0
fi

# Ask a public resolver, so a stale local cache cannot block the request.
resolve() {
  local out
  out=$(curl -s -m 10 -H 'accept: application/dns-json' \
    "https://cloudflare-dns.com/dns-query?name=$1&type=A" 2>/dev/null |
    python3 -c 'import json,sys; d=json.load(sys.stdin); print(next((a["data"] for a in d.get("Answer",[]) if a["type"]==1), ""))' 2>/dev/null) || out=""
  [ -n "$out" ] || out=$(getent ahostsv4 "$1" | awk 'NR==1{print $1}')
  echo "$out"
}

# DNS must point at this host, otherwise validation cannot pass.
a=$(resolve "$DOMAIN")
w=$(resolve "$WWW")
if [ "$a" != "$HOST_IP" ] || [ "$w" != "$HOST_IP" ]; then
  log "waiting for DNS: $DOMAIN=$a $WWW=$w, expected $HOST_IP"
  exit 0
fi

log "DNS is correct, requesting certificate"
if [ ! -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]; then
  # The challenge path needs an HTTP vhost for these names to exist first.
  install -m 644 "$SRC/deploy/aislop.it.conf" /etc/nginx/sites-available/aislop.it.conf
  ln -sf /etc/nginx/sites-available/aislop.it.conf /etc/nginx/sites-enabled/aislop.it.conf
  nginx -t >>"$LOG" 2>&1 && systemctl reload nginx
  certbot certonly --webroot -w "$WEBROOT" \
    -d "$DOMAIN" -d "$WWW" \
    --email "$EMAIL" --agree-tos --no-eff-email --non-interactive >>"$LOG" 2>&1
fi

install -m 644 "$SRC/deploy/aislop.it.tls.conf" /etc/nginx/sites-available/aislop.it.tls.conf
ln -sf /etc/nginx/sites-available/aislop.it.tls.conf /etc/nginx/sites-enabled/aislop.it.tls.conf
rm -f /etc/nginx/sites-enabled/aislop.it.conf

if ! nginx -t >>"$LOG" 2>&1; then
  log "ERROR nginx config test failed, reverting"
  rm -f /etc/nginx/sites-enabled/aislop.it.tls.conf
  ln -sf /etc/nginx/sites-available/aislop.it.conf /etc/nginx/sites-enabled/aislop.it.conf
  exit 1
fi

# The temporary preview hostname is no longer needed.
rm -f /etc/nginx/sites-enabled/aislop-preview.conf /etc/nginx/sites-enabled/aislop-preview-http.conf

systemctl reload nginx
code=$(curl -s -o /dev/null -m 15 -w "%{http_code}" "https://$DOMAIN/api/v1/status" || true)
log "HTTPS is live: https://$DOMAIN/api/v1/status -> $code"
systemctl disable --now aislop-tls.timer >/dev/null 2>&1 || true
