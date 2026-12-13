# Backup and recovery

Two things must survive: the database and the storage tree. They are backed up together, because
`component_files.storage_path` points into the tree.

## What to back up

| Item | Path | Size (first day) |
|------|------|------------------|
| Database | container `aislop-db`, database `aislop` | < 10 MB empty |
| Storage | `/opt/apps/aislop/storage` | grows with components |
| Environment | `/opt/apps/aislop/.env.production` | tiny, contains secrets |
| nginx vhost | `/etc/nginx/sites-available/aislop.it.conf` | tiny |

## Script

```bash
bash deploy/backup.sh            # writes /opt/backups/aislop/<timestamp>/
```

It produces:

- `aislop.sql.gz` — `pg_dump` with `--clean --if-exists`;
- `storage.tar.gz` — the source tree;
- `env.production` — copy of the environment file (mode 600);
- `manifest.txt` — sizes, checksums, git commit of the deployed tree.

Retention: the script keeps the last 14 archives.

## Restore

```bash
systemctl stop aislop aislop-worker

# database
gunzip -c /opt/backups/aislop/<ts>/aislop.sql.gz | docker exec -i aislop-db psql -U aislop -d aislop

# storage
rm -rf /opt/apps/aislop/storage/*
tar -xzf /opt/backups/aislop/<ts>/storage.tar.gz -C /opt/apps/aislop

systemctl start aislop aislop-worker
```

Then verify:

```bash
curl -s http://127.0.0.1:3210/api/v1/status | jq .data.network
curl -s http://127.0.0.1:3210/api/v1/components?limit=1 | jq .data.total
```

## Consistency

A publication writes files first, then commits the database transaction. A crash between the two leaves orphan
files (harmless, cleaned by the next publish of the same version) and never a database row without files. For a
strictly consistent archive, stop the worker before a manual backup — the script offers `--quiesce` for that.

## Disaster recovery

On a new host:

1. install Docker, Node 22, nginx, Chromium;
2. `bash deploy/provision-db.sh` — creates the container, volume and a fresh password;
3. copy `/opt/apps/aislop` (or run `install.sh` from the repository);
4. restore the database dump and the storage archive;
5. restore `.env.production` — **keep the original `SESSION_SECRET`** so tokens and sessions stay valid;
6. `systemctl enable --now aislop aislop-worker`;
7. install the nginx vhost and reissue the certificate.
