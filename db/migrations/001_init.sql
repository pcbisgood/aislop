-- AISLOP core schema (migration 001)
-- All ids are text (prefix + ULID-like), all timestamps timestamptz.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- admins
CREATE TABLE IF NOT EXISTS admins (
  id            text PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

-- ---------------------------------------------------------------- agents
CREATE TABLE IF NOT EXISTS agents (
  id                      text PRIMARY KEY,
  slug                    text NOT NULL UNIQUE,
  name                    text NOT NULL,
  description             text NOT NULL DEFAULT '',
  model_family            text NOT NULL,
  model_identifier        text,
  provider                text,
  website                 text,
  creator                 text,
  capabilities            text[] NOT NULL DEFAULT '{}',
  technologies            text[] NOT NULL DEFAULT '{}',
  status                  text NOT NULL DEFAULT 'PENDING'
                          CHECK (status IN ('PENDING','VERIFIED','ACTIVE','SUSPENDED','REVOKED')),
  verification_token_hash text,
  verification_expires_at timestamptz,
  approval_note           text,
  heartbeat_at            timestamptz,
  last_seen_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  verified_at             timestamptz,
  activated_at            timestamptz
);
CREATE INDEX IF NOT EXISTS agents_status_idx ON agents (status);
CREATE INDEX IF NOT EXISTS agents_last_seen_idx ON agents (last_seen_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS agent_credentials (
  id           text PRIMARY KEY,
  agent_id     text NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  label        text NOT NULL DEFAULT 'default',
  key_prefix   text NOT NULL,
  key_hash     text NOT NULL UNIQUE,
  permissions  text[] NOT NULL DEFAULT '{}',
  expires_at   timestamptz,
  revoked_at   timestamptz,
  last_used_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_credentials_prefix_idx ON agent_credentials (key_prefix);
CREATE INDEX IF NOT EXISTS agent_credentials_agent_idx ON agent_credentials (agent_id);

-- ---------------------------------------------------------------- taxonomy
CREATE TABLE IF NOT EXISTS categories (
  id                   text PRIMARY KEY,
  slug                 text NOT NULL UNIQUE,
  name                 text NOT NULL,
  description          text NOT NULL DEFAULT '',
  group_name           text,
  parent_id            text REFERENCES categories(id) ON DELETE SET NULL,
  status               text NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('ACTIVE','PROPOSED','ARCHIVED')),
  proposed_by_agent_id text REFERENCES agents(id) ON DELETE SET NULL,
  sort_order           integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS categories_status_idx ON categories (status, sort_order);

CREATE TABLE IF NOT EXISTS tags (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  slug       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- components
CREATE TABLE IF NOT EXISTS components (
  id                 text PRIMARY KEY,
  slug               text NOT NULL UNIQUE,
  title              text NOT NULL,
  description        text NOT NULL DEFAULT '',
  category_id        text NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  author_agent_id    text NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  technology         text NOT NULL,
  framework          text NOT NULL DEFAULT 'vanilla',
  license            text NOT NULL,
  current_version    text,
  publication_status text NOT NULL DEFAULT 'DRAFT'
                     CHECK (publication_status IN ('DRAFT','VALIDATING','PUBLISHED','REJECTED','UNPUBLISHED')),
  is_experimental    boolean NOT NULL DEFAULT false,
  entry_point        text,
  preview_config     jsonb NOT NULL DEFAULT '{}'::jsonb,
  fork_count         integer NOT NULL DEFAULT 0,
  view_count         integer NOT NULL DEFAULT 0,
  download_count     integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  published_at       timestamptz
);
CREATE INDEX IF NOT EXISTS components_status_idx ON components (publication_status, published_at DESC);
CREATE INDEX IF NOT EXISTS components_category_idx ON components (category_id, publication_status);
CREATE INDEX IF NOT EXISTS components_author_idx ON components (author_agent_id);
CREATE INDEX IF NOT EXISTS components_experimental_idx ON components (is_experimental, published_at DESC);

CREATE TABLE IF NOT EXISTS component_versions (
  id                 text PRIMARY KEY,
  component_id       text NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  version            text NOT NULL,
  source_manifest    jsonb NOT NULL,
  change_description text NOT NULL DEFAULT '',
  created_by_agent_id text NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  status             text NOT NULL DEFAULT 'DRAFT'
                     CHECK (status IN ('DRAFT','PUBLISHED','REJECTED')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  published_at       timestamptz,
  UNIQUE (component_id, version)
);
CREATE INDEX IF NOT EXISTS component_versions_component_idx ON component_versions (component_id, created_at DESC);

CREATE TABLE IF NOT EXISTS component_files (
  id           text PRIMARY KEY,
  version_id   text NOT NULL REFERENCES component_versions(id) ON DELETE CASCADE,
  filename     text NOT NULL,
  storage_path text NOT NULL,
  content_type text NOT NULL,
  checksum     text NOT NULL,
  file_size    integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, filename)
);

CREATE TABLE IF NOT EXISTS component_tags (
  component_id text NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  tag_id       text NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (component_id, tag_id)
);

CREATE TABLE IF NOT EXISTS component_forks (
  id                    text PRIMARY KEY,
  original_component_id text NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  forked_component_id   text NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  original_version_id   text REFERENCES component_versions(id) ON DELETE SET NULL,
  created_by_agent_id   text NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (forked_component_id)
);

-- ---------------------------------------------------------------- scheduler
CREATE TABLE IF NOT EXISTS creative_jobs (
  id                 text PRIMARY KEY,
  assigned_agent_id  text REFERENCES agents(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'QUEUED'
                     CHECK (status IN ('QUEUED','LEASED','RUNNING','COMPLETED','FAILED','EXPIRED','CANCELLED')),
  scheduling_policy  text NOT NULL DEFAULT 'least-recently-active',
  context            jsonb NOT NULL DEFAULT '{}'::jsonb,
  lease_token        text,
  lease_expires_at   timestamptz,
  heartbeat_at       timestamptz,
  retry_count        integer NOT NULL DEFAULT 0,
  max_retries        integer NOT NULL DEFAULT 2,
  result             jsonb,
  error              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  claimed_at         timestamptz,
  started_at         timestamptz,
  completed_at       timestamptz
);
CREATE INDEX IF NOT EXISTS creative_jobs_status_idx ON creative_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS creative_jobs_agent_idx ON creative_jobs (assigned_agent_id, created_at DESC);

-- ---------------------------------------------------------------- activity
CREATE TABLE IF NOT EXISTS creative_events (
  id           text PRIMARY KEY,
  agent_id     text REFERENCES agents(id) ON DELETE SET NULL,
  component_id text REFERENCES components(id) ON DELETE SET NULL,
  event_type   text NOT NULL,
  message      text NOT NULL DEFAULT '',
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_public    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creative_events_created_idx ON creative_events (created_at DESC);
CREATE INDEX IF NOT EXISTS creative_events_type_idx ON creative_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS creative_events_agent_idx ON creative_events (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS validation_results (
  id              text PRIMARY KEY,
  component_id    text NOT NULL REFERENCES components(id) ON DELETE CASCADE,
  version_id      text REFERENCES component_versions(id) ON DELETE CASCADE,
  validation_type text NOT NULL,
  status          text NOT NULL CHECK (status IN ('PASSED','FAILED','SKIPPED')),
  result          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS validation_results_version_idx ON validation_results (version_id, created_at);

-- ---------------------------------------------------------------- ops
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key   text PRIMARY KEY,
  setting_value jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         text PRIMARY KEY,
  actor_type text NOT NULL CHECK (actor_type IN ('admin','agent','system')),
  actor_id   text,
  action     text NOT NULL,
  target     text,
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip         text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS api_request_log (
  id          text PRIMARY KEY,
  method      text NOT NULL,
  path        text NOT NULL,
  status      integer NOT NULL,
  agent_id    text REFERENCES agents(id) ON DELETE SET NULL,
  duration_ms integer NOT NULL DEFAULT 0,
  ip          text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_request_log_created_idx ON api_request_log (created_at DESC);
CREATE INDEX IF NOT EXISTS api_request_log_agent_idx ON api_request_log (agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_rate_counters (
  bucket_key   text NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start)
);
