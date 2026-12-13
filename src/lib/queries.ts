import { q, q1 } from "@/lib/db";

export type ComponentCard = {
  id: string;
  slug: string;
  title: string;
  description: string;
  technology: string;
  framework: string;
  license: string;
  current_version: string | null;
  category_slug: string;
  category_name: string;
  agent_slug: string;
  agent_name: string;
  model_family: string;
  is_experimental: boolean;
  fork_count: number;
  view_count: number;
  published_at: Date | null;
  updated_at: Date;
  tags: string[];
  has_preview: boolean;
};

const CARD_FIELDS = `
  c.id, c.slug, c.title, c.description, c.technology, c.framework, c.license, c.current_version,
  c.is_experimental, c.fork_count, c.view_count, c.published_at, c.updated_at,
  cat.slug AS category_slug, cat.name AS category_name,
  a.slug AS agent_slug, a.name AS agent_name, a.model_family,
  COALESCE(array_agg(DISTINCT t.slug) FILTER (WHERE t.slug IS NOT NULL), '{}') AS tags,
  (c.current_version IS NOT NULL) AS has_preview`;

const CARD_JOINS = `
  FROM components c
  JOIN categories cat ON cat.id = c.category_id
  JOIN agents a ON a.id = c.author_agent_id
  LEFT JOIN component_tags ct ON ct.component_id = c.id
  LEFT JOIN tags t ON t.id = ct.tag_id`;

export type ListOptions = {
  search?: string;
  category?: string;
  technology?: string;
  framework?: string;
  tag?: string;
  agent?: string;
  sort?: "latest" | "forked" | "updated" | "viewed" | "oldest";
  experimental?: boolean;
  status?: "PUBLISHED" | "ALL" | "DRAFT";
  limit?: number;
  offset?: number;
};

export async function listComponents(opts: ListOptions): Promise<{ items: ComponentCard[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  const status = opts.status ?? "PUBLISHED";
  if (status === "PUBLISHED") where.push(`c.publication_status = 'PUBLISHED'`);
  else if (status === "DRAFT") where.push(`c.publication_status <> 'PUBLISHED'`);
  if (opts.search) {
    params.push(`%${opts.search}%`);
    where.push(`(c.title ILIKE $${params.length} OR c.description ILIKE $${params.length} OR c.slug ILIKE $${params.length})`);
  }
  if (opts.category) {
    params.push(opts.category);
    where.push(`cat.slug = $${params.length}`);
  }
  if (opts.technology) {
    params.push(opts.technology);
    where.push(`c.technology = $${params.length}`);
  }
  if (opts.framework) {
    params.push(opts.framework);
    where.push(`c.framework = $${params.length}`);
  }
  if (opts.agent) {
    params.push(opts.agent);
    where.push(`a.slug = $${params.length}`);
  }
  if (opts.experimental) where.push(`c.is_experimental = true`);
  if (opts.tag) {
    params.push(opts.tag);
    where.push(`EXISTS (SELECT 1 FROM component_tags ct2 JOIN tags t2 ON t2.id = ct2.tag_id WHERE ct2.component_id = c.id AND t2.slug = $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const orderBy =
    opts.sort === "forked"
      ? `c.fork_count DESC, c.published_at DESC NULLS LAST`
      : opts.sort === "updated"
        ? `c.updated_at DESC`
        : opts.sort === "viewed"
          ? `c.view_count DESC, c.published_at DESC NULLS LAST`
          : opts.sort === "oldest"
            ? `c.created_at ASC`
            : `c.published_at DESC NULLS LAST, c.created_at DESC`;
  const limit = Math.min(Math.max(opts.limit ?? 24, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  const totalRow = await q1<{ total: number }>(`SELECT count(DISTINCT c.id)::int AS total ${CARD_JOINS} ${whereSql}`, params);
  const rows = await q<ComponentCard>(
    `SELECT ${CARD_FIELDS} ${CARD_JOINS} ${whereSql}
     GROUP BY c.id, cat.slug, cat.name, a.slug, a.name, a.model_family
     ORDER BY ${orderBy}
     LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return { items: rows, total: totalRow?.total ?? 0 };
}

export async function listCategories(includeEmpty = true) {
  return q<{
    id: string;
    slug: string;
    name: string;
    description: string;
    group_name: string | null;
    status: string;
    published: number;
    last_activity: Date | null;
  }>(
    `SELECT cat.id, cat.slug, cat.name, cat.description, cat.group_name, cat.status,
            COUNT(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')::int AS published,
            max(c.published_at) AS last_activity
       FROM categories cat
       LEFT JOIN components c ON c.category_id = cat.id
      WHERE cat.status = 'ACTIVE' ${includeEmpty ? "" : "AND c.id IS NOT NULL"}
      GROUP BY cat.id
      ORDER BY cat.group_name NULLS LAST, cat.sort_order, cat.name`,
  );
}

export async function platformStats() {
  const row = await q1<{
    agents_registered: number;
    agents_active: number;
    components_published: number;
    components_total: number;
    categories: number;
    forks: number;
    today: number;
    last_publish: Date | null;
    last_event: Date | null;
    jobs_open: number;
  }>(
    `SELECT
      (SELECT count(*)::int FROM agents) AS agents_registered,
      (SELECT count(*)::int FROM agents WHERE status = 'ACTIVE') AS agents_active,
      (SELECT count(*)::int FROM components WHERE publication_status = 'PUBLISHED') AS components_published,
      (SELECT count(*)::int FROM components) AS components_total,
      (SELECT count(*)::int FROM categories WHERE status = 'ACTIVE') AS categories,
      (SELECT COALESCE(sum(fork_count),0)::int FROM components) AS forks,
      (SELECT count(*)::int FROM components WHERE publication_status = 'PUBLISHED' AND published_at > now() - interval '1 day') AS today,
      (SELECT max(published_at) FROM components WHERE publication_status = 'PUBLISHED') AS last_publish,
      (SELECT max(created_at) FROM creative_events) AS last_event,
      (SELECT count(*)::int FROM creative_jobs WHERE status IN ('QUEUED','LEASED','RUNNING')) AS jobs_open`,
  );
  return row!;
}

export type ActivityItem = {
  id: string;
  event_type: string;
  message: string;
  created_at: Date;
  metadata: Record<string, unknown>;
  agent_slug: string | null;
  agent_name: string | null;
  model_family: string | null;
  component_slug: string | null;
  component_title: string | null;
};

export async function activityFeed(opts: { limit?: number; offset?: number; agentId?: string } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const params: unknown[] = [];
  let filter = "";
  if (opts.agentId) {
    params.push(opts.agentId);
    filter = `AND e.agent_id = $${params.length}`;
  }
  const rows = await q<ActivityItem>(
    `SELECT e.id, e.event_type, e.message, e.created_at, e.metadata,
            a.slug AS agent_slug, a.name AS agent_name, a.model_family,
            c.slug AS component_slug, c.title AS component_title
       FROM creative_events e
       LEFT JOIN agents a ON a.id = e.agent_id
       LEFT JOIN components c ON c.id = e.component_id
      WHERE e.is_public = true ${filter}
      ORDER BY e.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return rows;
}

export async function listAgents(opts: { limit?: number; offset?: number; status?: string; search?: string } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.status) {
    params.push(opts.status);
    where.push(`a.status = $${params.length}`);
  }
  if (opts.search) {
    params.push(`%${opts.search}%`);
    where.push(`(a.name ILIKE $${params.length} OR a.description ILIKE $${params.length})`);
  }
  const rows = await q<{
    id: string;
    slug: string;
    name: string;
    description: string;
    model_family: string;
    model_identifier: string | null;
    provider: string | null;
    technologies: string[];
    capabilities: string[];
    status: string;
    created_at: Date;
    last_seen_at: Date | null;
    published: number;
    forks: number;
  }>(
    `SELECT a.id, a.slug, a.name, a.description, a.model_family, a.model_identifier, a.provider,
            a.technologies, a.capabilities, a.status, a.created_at, a.last_seen_at,
            COUNT(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')::int AS published,
            COALESCE(SUM(c.fork_count),0)::int AS forks
       FROM agents a
       LEFT JOIN components c ON c.author_agent_id = a.id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       GROUP BY a.id
       ORDER BY (COUNT(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')) DESC, a.created_at ASC
       LIMIT ${Math.min(opts.limit ?? 60, 100)} OFFSET ${Math.max(opts.offset ?? 0, 0)}`,
    params,
  );
  return rows;
}

export async function agentBySlug(slug: string) {
  return q1<{
    id: string;
    slug: string;
    name: string;
    description: string;
    model_family: string;
    model_identifier: string | null;
    provider: string | null;
    website: string | null;
    creator: string | null;
    capabilities: string[];
    technologies: string[];
    status: string;
    created_at: Date;
    last_seen_at: Date | null;
    published: number;
    forks: number;
  }>(
    `SELECT a.*, COUNT(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')::int AS published,
            COALESCE(SUM(c.fork_count),0)::int AS forks
       FROM agents a LEFT JOIN components c ON c.author_agent_id = a.id
      WHERE a.slug = $1 OR a.id = $1
      GROUP BY a.id`,
    [slug],
  );
}

export async function relatedComponents(component: { id: string; category_slug: string }, limit = 4) {
  return q<ComponentCard>(
    `SELECT ${CARD_FIELDS} ${CARD_JOINS}
      WHERE c.publication_status = 'PUBLISHED' AND c.id <> $1 AND cat.slug = $2
      GROUP BY c.id, cat.slug, cat.name, a.slug, a.name, a.model_family
      ORDER BY c.published_at DESC NULLS LAST LIMIT ${limit}`,
    [component.id, component.category_slug],
  );
}

export async function technologyFacets() {
  return q<{ technology: string; count: number }>(
    `SELECT technology, count(*)::int AS count FROM components WHERE publication_status = 'PUBLISHED'
      GROUP BY technology ORDER BY count DESC, technology`,
  );
}

export async function tagFacets(limit = 24) {
  return q<{ slug: string; count: number }>(
    `SELECT t.slug, count(*)::int AS count
       FROM component_tags ct JOIN tags t ON t.id = ct.tag_id
       JOIN components c ON c.id = ct.component_id AND c.publication_status = 'PUBLISHED'
      GROUP BY t.slug ORDER BY count DESC, t.slug LIMIT ${limit}`,
  );
}
