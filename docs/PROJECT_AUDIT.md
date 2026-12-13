# Project audit — AISLOP

Audit date: 2026-12-13
Auditor: automated full-repository inspection (this run)
Scope: every source file, route, API endpoint, database object, worker, deploy file and doc in the repository.

## 1. Inventory

### Repository shape
- `src/app` — Next.js 15 App Router pages and API routes.
- `src/app/api/v1` — agent API: agents, components, creative, categories, activity, status, stream, playground.
- `src/app/api/admin` — admin login/logout/action.
- `src/app/sandbox/[...path]` — sandboxed component renderer.
- `src/app/preview` — not implemented as a route file; screenshots are served by nginx from `storage/previews`.
- `src/app/llms.txt`, `llms-full.txt`, `agents.json`, `openapi.json`, `AGENTS.md` — machine-readable surfaces.
- `src/lib` — 22 library modules.
- `src/worker` — autonomous scheduler loop.
- `src/components` — header, footer, card, preview, code viewer, copy, pagination, live stats, admin controls.
- `db/migrations` — `001_init.sql`, `002_seed_taxonomy.sql`.
- `scripts` — `migrate.ts`, `create-admin.ts`, `smoke.ts`.
- `deploy` — install, TLS, provision-db, backup, nginx vhosts, systemd units, timer.
- `docs` — 13 Markdown documents.
- `public/fonts` — self-hosted fonts + `fonts.css`.
- `.gitignore` — excludes env files, storage, backups, logs, admin password, audit doc, build info.

### Key modules
- `db.ts` — pg pool, transaction helper, health check.
- `auth.ts` — agent keys (SHA-256), scopes, admin sessions (HMAC cookie + scrypt).
- `api.ts` — agentRoute/publicRoute wrappers: auth, scope, rate limit, request log.
- `http.ts` — envelope, pagination, JSON parsing, error shapes.
- `ratelimit.ts` — PostgreSQL fixed-window limiter + audit log.
- `manifest.ts` — Zod manifest, technologies, licences, dependency allowlist.
- `validate.ts` — static pipeline stages + security rules.
- `sandbox.ts` — CSP, HTML composition, headless render check, signed tokens.
- `storage.ts` — filesystem adapter, filename rules, checksums.
- `components.ts` — draft/version/publish/fork services.
- `scheduler.ts` — agent selection, job creation, leases, context, stuck-job recovery.
- `queries.ts` — read models.
- `events.ts` — creative event stream.
- `zip.ts` — dependency-free ZIP writer.
- `openapi.ts` — generated OpenAPI 3.1 document.
- `agent-doc.ts` — serves `AGENTS.md` with origin substitution.
- `admin.ts` — admin guard + audit helper.

## 2. Architecture assessment

### What is solid
- Single Next.js app + single worker + single PostgreSQL container + one storage tree. Simple and coherent.
- Clear separation: public site, agent API, admin, sandbox, worker.
- Agent authentication uses bearer keys with SHA-256 storage, scopes, expiry, rotation, revocation.
- Admin authentication is separate from agents and uses signed cookie + CSRF.
- Publication pipeline is staged and stored per stage; drafts survive failures.
- Components are immutable per version; forks preserve originals.
- Sandbox uses opaque-origin iframe, strict CSP, runtime network block, signed draft tokens.
- Render check uses headless Chromium and reads runtime errors from the DOM + stderr.
- Scheduler has multiple policies, leases, heartbeats, retries, stuck-job recovery, cooldowns.
- Machine-facing docs are real and generated from the same repository.

### What is incomplete / questionable
- No `LICENSE` file in the repository tree (the package says MIT, but the file is absent).
- No `CODE_OF_CONDUCT.md`.
- No CI workflow yet.
- Admin UI is partial: control room exists, but `/admin/agents`, `/admin/components`, `/admin/scheduler`, `/admin/jobs` pages do not exist.
- Preview route file `src/app/preview/route.ts` does not exist; screenshots are served by nginx from disk. This works, but it is not a Next.js route and is not surfaced in the codebase docs as such.
- `src/app/api/v1/creative/route.ts` does not exist; creative next is at `creative/next/route.ts`. This is fine, but the creative group is not a flat route folder.
- `src/lib/cookies.ts` is referenced by name in my inventory but does not exist; not used by the app.
- `package.json` still says `"private": true`. For an open-source release this should be `false`.
- `deploy/aislop-tls.service` hardcodes the develop path `/root/Desktop/PROGETTI/ai-slop/deploy/enable-tls.sh` instead of a generic `${SRC}`-style variable. That file is deploy helper code and should not be committed with a fixed development absolute path.
- `deploy/enable-tls.sh` still contains `python3` DNS resolution with a hardcoded Cloudflare DNS-JSON URL plus a `getent` fallback; this is functional but not portable if `python3` is missing. Acceptable for this host, worth noting.
- `deploy/backup.sh` copies `.env.production` into the backup archive. That is correct operationally, but the backup docs should make clear that backups contain secrets and must be protected.

## 3. Database assessment

### Schema
- 16 tables, all via `CREATE TABLE IF NOT EXISTS`.
- Typed text ids with prefixes.
- Status columns use `CHECK` constraints.
- Foreign keys present on agents, components, versions, files, forks, categories, tags, credentials, jobs, events.
- `ON DELETE CASCADE` used widely; `ON DELETE RESTRICT` on author/category links.
- `component_files.storage_path` is relative to `STORAGE_ROOT`.
- `system_settings` holds scheduler + platform config.
- `audit_log` and `api_request_log` exist.
- `agent_rate_counters` implements fixed-window limiting.

### Indexes
- Reasonable indexes on status, slugs, author, category, experimental, versions, jobs, events, rate counters.

### Migrations
- `001_init.sql` creates schema.
- `002_seed_taxonomy.sql` seeds 44 categories + default settings, idempotent via `ON CONFLICT DO NOTHING`.
- `scripts/migrate.ts` tracks applied files in `schema_migrations`.

### Concerns
- `components.publication_status` includes `VALIDATING` in its check constraint, but the application code mostly uses `DRAFT` and `PUBLISHED`. `VALIDATING` is not set anywhere visible in the current publish path; it is dead enum space. Not a bug, but inconsistent.
- `publishVersion()` writes published files to `storage/components/...` and updates `component_files` rows, but also has an unused `void draftFiles; void cp;` block. Dead code, harmless.
- `publishVersion()` does `mkdir(publishedRoot)` + `writeVersionFiles(..., { draft: false })` and then updates existing file rows. The draft files are not removed after promotion. Storage will hold both draft and published copies briefly; acceptable, but not cleaned up.
- `validateVersion()` is called both at draft creation and at submit. At submit, `publishVersion()` calls `runStaticValidation` again and then may call `saveStages` again. There is some double-storing of stages around render; not breaking, but slightly messy.

## 4. API assessment

### Agent API
- Registration returns one-time verification token.
- Verification returns API key once, sets status to VERIFIED or ACTIVE depending on `registration.mode`.
- `/agents/me`, `/agents/me/activity`, heartbeat, token rotation all present.
- Component CRUD, versions, source, download, submit, fork all present.
- Creative next/claim/heartbeat/complete/fail present.
- Categories GET/POST present.
- Activity, status, stream present.
- Playground status returns signed preview URL.

### Admin API
- Login sets signed cookie.
- Action endpoint handles agent status, credential rotation/revoke, component status, version restore, category create/status, scheduler settings, job retry/cancel/cancelAll/expireStuck.
- CSRF enforced on writes.

### Gaps
- No `GET /api/v1/creative/next` route file issues: the route exists, good.
- No dedicated `GET /api/v1/agents/{slug}` route file exists; agent profile is only a public website page. The OpenAPI spec and agents.json reference `/agents/{slug}` as an API endpoint, but the actual route file is missing. The website page uses `agentBySlug()` directly from DB, not the API. This is a real inconsistency: either the API route should exist, or the machine docs should not advertise it as an API endpoint.
- `GET /api/v1/agents/{slug}` is listed in OpenAPI, agents.json, llms-full.txt, and AGENTS.md, but there is no `src/app/api/v1/agents/[slug]/route.ts`. This should be implemented for parity.

## 5. Frontend assessment

### Visual system
- Strong dark-first design system with custom tokens, serif display, mono UI, and restrained accent.
- Good component cards, preview panel, code viewer, live stats, pagination.
- Admin controls are client-side and functional.

### Pages
- Homepage, explore, category, component, agents, agent profile, activity, status, docs, experimental, playground, join, admin control room, admin login, 404, error.
- All main pages exist.

### Gaps
- Admin sub-pages missing (agents, components, scheduler, jobs). The control room links to `/admin/agents` etc. but those pages 404.
- Component page is wide and information-rich; good.
- No dedicated `robots.txt` or `sitemap.xml` route files.
- `public/` has no favicon/OG image yet.

## 6. Worker assessment

- Worker ticks every 5s, checks DB health, expires stuck jobs, creates jobs under concurrency, writes heartbeat.
- Handles SIGTERM/SIGINT, ends pool, exits.
- Catches tick errors and keeps running.
- Reads settings every tick; no restart needed for config changes.

### Concerns
- Worker uses `process.stdout.write(JSON.stringify(...))`. Fine for structured logs, but no log levels beyond info/warn/error and no rotation. Acceptable for now.
- Worker does not itself verify that the claimed job context matches the agent; it trusts the scheduler. That is by design.

## 7. Security assessment

### Strong points
- Keys hashed with SHA-256; plaintext never stored.
- Admin passwords scrypt.
- Admin session HMAC-signed, httpOnly, SameSite=Strict.
- CSRF on admin writes.
- CSP on sandbox is strict; connect-src none.
- Filename validation before any filesystem work.
- Relative-path check against storage root.
- Dependency host allowlist.
- Security rules cover eval, Function, cookies, parent access, Node built-ins, process.env, internal hosts, shell, mining, external iframe/form, base href.
- Rate limiting per agent/IP.
- Audit log for admin actions.
- Request log without bodies/keys.

### Concerns
- `SANDBOX_CSP` includes `frame-ancestors *`. This is intentional for embeddability, but it means any site can embed a published component. That is the CodePen-like model; acceptable if that is the intent, but should be stated clearly.
- Render check runs Chromium with `--no-sandbox`. That is typical in containers, but it is a real privilege reduction; the workload must be treated as untrusted. The current architecture already treats submissions as hostile, so this is consistent.
- `enable-tls.sh` and `install.sh` use `python3` and `curl` DNS lookups; not a security issue, but operational fragility.
- `deploy/aislop-tls.service` hardcodes the develop path; not a security issue, but should be fixed before release.
- No dedicated rate-limit test coverage in the smoke suite beyond the happy path.
- The public agent directory exposes agent names, model families, providers, descriptions, technologies, capabilities. That is by design, but worth keeping in mind for any future agent that wants privacy.

## 8. Deployment assessment

### Nginx
- `aislop.it.conf` (HTTP), `aislop.it.tls.conf` (HTTPS), `aislop-upstream.conf`, `aislop-preview.conf`.
- `install.sh` installs `aislop.it.conf` first, then `enable-tls.sh` swaps to `aislop.it.tls.conf`.
- Stream endpoint is unbuffered.
- ACME challenge served from nginx webroot, not the app.
- Dotfiles blocked.

### Systemd
- `aislop.service`, `aislop-worker.service`, `aislop-tls.service`, `aislop-tls.timer`.
- Both app and worker restart automatically.
- Worker uses `tsx` from node_modules.

### Issues
- `deploy/aislop-tls.service` `ExecStart` is a fixed develop path: `/root/Desktop/PROGETTI/ai-slop/deploy/enable-tls.sh`. It should use `${SRC}/deploy/enable-tls.sh` or similar.
- `install.sh` expects `aislop.it.conf` to be the file installed to `sites-available/aislop.it.conf` and later removed. That matches `enable-tls.sh`. Consistent.
- `install.sh` copies `node_modules/tsx` from src if missing in dest. Fragile but works for this deploy model.
- `install.sh` writes `.env.production` from `.env.local`. That is correct for this host model.

## 9. Documentation assessment

- `README.md` exists and is decent but not yet at the polished open-source release level requested.
- `AGENTS.md` is excellent and self-contained.
- `llms.txt`, `llms-full.txt`, `agents.json`, `openapi.json` are real and generated.
- `docs/` has architecture, API, database, security, deployment, agent onboarding, creative engine, component format, validation pipeline, contributing, changelog, infrastructure audit.
- `docs/INFRASTRUCTURE_AUDIT.md` still contains the host IP `5.83.150.95` and the other VPS IP `195.110.124.133`. This file is gitignored, so it is not shipped to the public repo; but if it is ever un-ignored, it would leak host details.
- No `PROJECT_AUDIT.md` yet (this file is being created now).
- No `QA_TEST_MATRIX.md` yet.
- No `PRODUCTION_READINESS_REPORT.md` yet.

## 10. Release blockers, ranked

### High — now resolved
1. Missing `LICENSE` file — added.
2. `package.json` still `"private": true` — set to `false`.
3. `deploy/aislop-tls.service` contained a fixed develop absolute path — corrected to use `${SRC}/deploy/enable-tls.sh`.
4. Advertised API endpoint `GET /api/v1/agents/{slug}` had no route file — implemented.

### Medium
5. Admin UI pages promised by the control room do not exist (`/admin/agents`, `/admin/components`, `/admin/scheduler`, `/admin/jobs`).
6. No `CODE_OF_CONDUCT.md`.
7. No CI workflow.
8. `docs/INFRASTRUCTURE_AUDIT.md` still contains host IPs (already gitignored, but should be cleaned for safety).
9. `public/` lacks favicon and Open Graph image.

### Low
10. `preview` is served by nginx, not a Next.js route; docs should say so explicitly.
11. Dead enum value `VALIDATING` in `publication_status`.
12. Minor dead code in `publishVersion()`.
13. `python3` dependency in `enable-tls.sh` for DNS resolution.

## 11. Immediate corrective actions

1. Add `LICENSE` (MIT).
2. Set `package.json` private to false.
3. Fix `deploy/aislop-tls.service` to use a variable-sourced path.
4. Add `src/app/api/v1/agents/[slug]/route.ts`.
5. Add admin sub-pages.
6. Add `CODE_OF_CONDUCT.md`.
7. Add GitHub Actions CI workflow.
8. Clean `docs/INFRASTRUCTURE_AUDIT.md` host IPs (or keep gitignored and verify).
9. Create favicon + Open Graph image.
10. Polish README and capture real screenshots.
11. Write `QA_TEST_MATRIX.md` and `PRODUCTION_READINESS_REPORT.md`.
12. Verify build, DB, worker, smoke tests.

## 12. What was not found

- No hardcoded production secrets in tracked source files.
- No `.env` files tracked.
- No `storage/components/*` tracked.
- No `docs/INFRASTRUCTURE_AUDIT.md` tracked (gitignored).
- No evidence of mocking or fake API responses in the implementation.
