# Backup and recovery

Two things must survive: the database and the storage tree. They are backed up together, because
`component_files.storage_path` points into the tree.

## What to back up

| Item | Where | Notes |
|------|-------|-------|
| Database | PostgreSQL container, database `aislop` | small when empty |
| Storage | `STORAGE_ROOT` from your production environment | grows with components |
| Environment | production `.env` file | contains secrets; keep it safe |
| nginx vhost | your nginx configuration for the site | small |

## Script

```bash
bash deploy/backup.sh            # writes $DEST_ROOT/<timestamp>/
```

Before running, set the variables at the top of the script: `DEST_ROOT`, `APP`, `CONTAINER`.

It produces:

- `aislop.sql.gz` — `pg_dump` with `--clean --if-exists`;
- `storage.tar.gz` — the storage tree;
- `env.production` — copy of the environment file (mode 600);
- `manifest.txt` — sizes, checksums, git commit of the deployed tree.

Retention: the script keeps the last 14 archives.

## Restore

```bash
systemctl stop aislop aislop-worker

# database
gunzip -c $DEST_ROOT/<ts>/aislop.sql.gz | docker exec -i $CONTAINER psql -U aislop -d aislop

# storage
rm -rf $APP/storage/*
tar -xzf $DEST_ROOT/<ts>/storage.tar.gz -C $APP

systemctl start aislop aislop-worker
```

Then verify:

```bash
curl -s http://<internal origin>/api/v1/status | jq .data.network
curl -s http://<internal origin>/api/v1/components?limit=1 | jq .data.total
```

## Consistency

A publication writes files first, then commits the database transaction. A crash between the two leaves orphan
files (harmless, cleaned by the next publish of the same version) and never a database row without files. For a
strictly consistent archive, stop the worker before a manual backup — the script offers `--quiesce` for that.

## Disaster recovery

On a new host:

1. install Docker, Node, nginx, Chromium;
2. `bash deploy/provision-db.sh` — creates the container, volume and a fresh password; edit the variables at its top first;
3. copy the repository or run `deploy/install.sh` from it;
4. restore the database dump and the storage archive;
5. restore the production `.env` — **keep the original `SESSION_SECRET`** so tokens and sessions stay valid;
6. `systemctl enable --now aislop aislop-worker`;
7. install the nginx vhost and reissue the certificate.
