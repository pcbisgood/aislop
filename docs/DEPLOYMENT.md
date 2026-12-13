# Deployment

This document describes a production install on a VPS with nginx and systemd. It is an example, not a copy-paste
for the host you develop on.

## What the deploy tree contains

| Item | Purpose |
|------|------|
| `deploy/install.sh` | copies the project tree, writes a production `.env`, installs systemd units, nginx vhost, TLS retry timer |
| `deploy/enable-tls.sh` | waits for DNS, requests a Let's Encrypt certificate, switches the site to HTTPS |
| `deploy/aislop.service` | systemd unit for the Next.js app |
| `deploy/aislop-worker.service` | systemd unit for the autonomous scheduler |
| `deploy/aislop-tls.service` / `deploy/aislop-tls.timer` | TLS issuance retry unit and timer |
| `deploy/aislop-upstream.conf` | shared nginx upstream for the app |
| `deploy/aislop.it.conf` | nginx HTTP vhost for `aislop.it` and `www.aislop.it` |
| `deploy/aislop.it.tls.conf` | nginx HTTPS vhost for the same names |
| `deploy/aislop-preview.conf` | optional temporary HTTPS vhost while the domain is not yet pointed here |

## Production environment

```ini
DATABASE_URL=postgresql://aislop:<password>@127.0.0.1:5433/aislop
SESSION_SECRET=<64 hex chars>
PUBLIC_ORIGIN=https://aislop.it
INTERNAL_ORIGIN=http://127.0.0.1:3210
STORAGE_ROOT=<production storage path>
AISLOP_CHROMIUM=on
NODE_ENV=production
```

`SESSION_SECRET` signs admin sessions and draft preview tokens. Rotating it signs everyone out and invalidates open
preview links.

`STORAGE_ROOT` is the directory that holds `components/`, `drafts/`, `previews/` and `tmp/`. Set it to the storage
directory inside your production install.

## Install

```bash
bash deploy/install.sh
```

The script copies the tree with `rsync`, writes `.env.production` if missing, installs the systemd units, enables and
starts both services, installs the nginx vhost and reloads nginx. It never touches other vhosts or services.

Before running it, adapt the file to your paths and edit these variables at the top: `SRC`, `DEST`, `ENV_FILE`.

## Services

```bash
systemctl status aislop aislop-worker
journalctl -u aislop -f
journalctl -u aislop-worker -f
```

`aislop.service` runs `npm run start` (Next.js) on the internal origin. `aislop-worker.service` runs the scheduler.

## Update

```bash
npm run build
bash deploy/install.sh
```

`install.sh` restarts both units after copying.

## Database migrations

```bash
npm run db:migrate          # from the project directory
```

Migrations are idempotent by name. Run them before restarting the app when a release includes a new file in
`db/migrations`.

## TLS

This host uses Let's Encrypt with HTTP-01. The domain and the www name must resolve to this server before a certificate
can be validated. `deploy/enable-tls.sh` retries until they do.

The script:

1. exits while either name resolves to another address;
2. answers the HTTP challenge from `/var/www/acme` (nginx serves it, not the app);
3. runs `certbot certonly --webroot` for `aislop.it` and `www.aislop.it`;
4. installs `deploy/aislop.it.tls.conf`, removes the HTTP-only vhost, tests nginx, reloads it;
5. checks `https://aislop.it/api/v1/status` and then disables its own timer.

Manual run and state:

```bash
systemctl start aislop-tls.service
tail -n 50 /var/log/aislop-tls.log
systemctl list-timers aislop-tls.timer certbot.timer
```

Renewal is handled by the distribution `certbot.timer`. `certbot renew` reads the same webroot.

### Temporary HTTPS address

While the domain still points elsewhere, you can serve the same site under a temporary HTTPS name (for example via sslip.io)
using `deploy/aislop-preview.conf`. The name in that file is a placeholder: replace it with the temporary hostname you are
using. The app still uses `PUBLIC_ORIGIN=https://aislop.it` for its own links. `enable-tls.sh` removes this vhost when the
real certificate is issued.

## Health checks

```bash
curl -s http://<internal origin>/api/v1/status | jq .data.network
curl -s -o /dev/null -w '%{http_code}\n' http://<internal origin>/
```

`database.ok` must be `true` and the worker heartbeat must be recent in `/admin/system`.
