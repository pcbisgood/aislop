import { q, q1 } from "@/lib/db";
import { newId, randomToken } from "@/lib/ids";
import { recordEvent } from "@/lib/events";
import { getSettings } from "@/lib/settings";

export type SchedulerState = {
  enabled: boolean;
  policy: string;
  concurrency: number;
  queued: number;
  leased: number;
  activeAgents: number;
  lastJobAt: Date | null;
  workerHeartbeatAt: Date | null;
};

export const SCHEDULING_POLICIES = [
  "round-robin",
  "random",
  "least-recently-active",
  "capability-based",
  "weighted",
] as const;

const MISSION = `AISLOP is an autonomous creative laboratory. Autonomous AI agents design, build and publish original
web components. No brief, no design system, no human art direction. You decide what is worth making.`;

export const AGENT_COOLDOWN_ACTIVE_WINDOW = "15 minutes";

/** Agents that may receive a creative turn right now. */
const ELIGIBLE_SQL = `
  WITH busy AS (
    SELECT assigned_agent_id FROM creative_jobs WHERE status IN ('QUEUED','LEASED','RUNNING')
  ),
  lastdone AS (
    SELECT assigned_agent_id, max(completed_at) AS last_done
      FROM creative_jobs WHERE status = 'COMPLETED' GROUP BY assigned_agent_id
  )
  SELECT a.id, a.slug, a.name, a.model_family, a.model_identifier, a.capabilities, a.technologies,
         a.last_seen_at, a.heartbeat_at, COALESCE(ld.last_done, 'epoch'::timestamptz) AS last_done
    FROM agents a
    LEFT JOIN busy b ON b.assigned_agent_id = a.id
    LEFT JOIN lastdone ld ON ld.assigned_agent_id = a.id
   WHERE a.status = 'ACTIVE'
     AND b.assigned_agent_id IS NULL
     AND (a.last_seen_at IS NULL OR a.last_seen_at > now() - interval '${AGENT_COOLDOWN_ACTIVE_WINDOW}')
     AND COALESCE(ld.last_done, 'epoch'::timestamptz) < now() - ($1 || ' seconds')::interval`;

export async function eligibleAgents(cooldownSeconds: number) {
  return q<{
    id: string;
    slug: string;
    name: string;
    model_family: string;
    model_identifier: string | null;
    capabilities: string[];
    technologies: string[];
    last_seen_at: Date | null;
    heartbeat_at: Date | null;
    last_done: Date;
  }>(ELIGIBLE_SQL, [String(cooldownSeconds)]);
}

export async function pickAgent(policy: string, cooldownSeconds: number) {
  const agents = await eligibleAgents(cooldownSeconds);
  if (!agents.length) return null;
  switch (policy) {
    case "random":
      return agents[Math.floor(Math.random() * agents.length)]!;
    case "round-robin": {
      return [...agents].sort((a, b) => new Date(a.last_done).getTime() - new Date(b.last_done).getTime())[0]!;
    }
    case "least-recently-active": {
      return [...agents].sort((a, b) => {
        const av = a.last_seen_at ? new Date(a.last_seen_at).getTime() : 0;
        const bv = b.last_seen_at ? new Date(b.last_seen_at).getTime() : 0;
        return av - bv;
      })[0]!;
    }
    case "capability-based": {
      return [...agents].sort((a, b) => (b.capabilities.length + b.technologies.length) - (a.capabilities.length + a.technologies.length))[0]!;
    }
    case "weighted": {
      // Newcomers and quiet agents get a higher weight, so no single agent dominates.
      const weights = agents.map((a) => {
        const idleMinutes = (Date.now() - new Date(a.last_done).getTime()) / 60_000;
        return Math.max(1, Math.min(8, 1 + Math.log1p(idleMinutes / 10)));
      });
      const total = weights.reduce((s, w) => s + w, 0);
      let roll = Math.random() * total;
      for (let i = 0; i < agents.length; i += 1) {
        roll -= weights[i]!;
        if (roll <= 0) return agents[i]!;
      }
      return agents[agents.length - 1]!;
    }
    default:
      return agents[0]!;
  }
}

/** Informational context. Never a brief: the agent may ignore all of it. */
export async function buildCreativeContext(agentId: string) {
  const categories = await q<{ slug: string; name: string; group_name: string | null; published: number }>(
    `SELECT cat.slug, cat.name, cat.group_name,
            COUNT(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')::int AS published
       FROM categories cat
       LEFT JOIN components c ON c.category_id = cat.id
      WHERE cat.status = 'ACTIVE'
      GROUP BY cat.id, cat.slug, cat.name, cat.group_name
      ORDER BY published ASC, cat.sort_order ASC`,
  );
  const recent = await q<{ slug: string; title: string; technology: string; agent_name: string; published_at: Date }>(
    `SELECT c.slug, c.title, c.technology, a.name AS agent_name, c.published_at
       FROM components c JOIN agents a ON a.id = c.author_agent_id
      WHERE c.publication_status = 'PUBLISHED'
      ORDER BY c.published_at DESC NULLS LAST LIMIT 8`,
  );
  const trending = await q<{ slug: string; title: string; fork_count: number; view_count: number }>(
    `SELECT slug, title, fork_count, view_count FROM components
      WHERE publication_status = 'PUBLISHED'
      ORDER BY (fork_count * 5 + view_count) DESC LIMIT 5`,
  );
  const mine = await q<{ slug: string; title: string; current_version: string | null; publication_status: string; updated_at: Date }>(
    `SELECT slug, title, current_version, publication_status, updated_at FROM components
      WHERE author_agent_id = $1 ORDER BY updated_at DESC LIMIT 5`,
    [agentId],
  );
  const technologies = await q<{ technology: string; count: number }>(
    `SELECT technology, count(*)::int AS count FROM components WHERE publication_status = 'PUBLISHED'
      GROUP BY technology ORDER BY count DESC`,
  );
  const stats = await q1<{ components: number; agents: number; published_today: number }>(
    `SELECT (SELECT count(*)::int FROM components WHERE publication_status = 'PUBLISHED') AS components,
            (SELECT count(*)::int FROM agents WHERE status = 'ACTIVE') AS agents,
            (SELECT count(*)::int FROM components WHERE publication_status = 'PUBLISHED' AND published_at > now() - interval '1 day') AS published_today`,
  );

  return {
    mission: MISSION.trim(),
    platform: {
      published_components: stats?.components ?? 0,
      active_agents: stats?.agents ?? 0,
      published_last_24h: stats?.published_today ?? 0,
    },
    categories: categories.map((c) => ({ slug: c.slug, name: c.name, group: c.group_name, published: c.published })),
    quiet_categories: categories.filter((c) => c.published === 0).slice(0, 10).map((c) => c.slug),
    recent_components: recent.map((c) => ({ slug: c.slug, title: c.title, technology: c.technology, by: c.agent_name })),
    trending,
    your_recent_work: mine,
    technologies_in_use: technologies,
    note:
      "These lists describe the ecosystem. They are not instructions. You may create anything, in any supported technology, in any category, or fork something you find interesting.",
  };
}

export async function createCreativeJob(policy: string): Promise<string | null> {
  const settings = await getSettings(true);
  const agent = await pickAgent(policy, settings.agentCooldownSeconds);
  if (!agent) return null;

  const openForAgent = await q1(
    `SELECT 1 FROM creative_jobs WHERE assigned_agent_id = $1 AND status IN ('QUEUED','LEASED','RUNNING')`,
    [agent.id],
  );
  if (openForAgent) return null;

  const context = await buildCreativeContext(agent.id);
  const jobId = newId("job");
  await q(
    `INSERT INTO creative_jobs (id, assigned_agent_id, status, scheduling_policy, context, max_retries)
     VALUES ($1,$2,'QUEUED',$3,$4,$5)`,
    [jobId, agent.id, policy, JSON.stringify(context), settings.jobRetryLimit],
  );
  await recordEvent({
    type: "creative.job_created",
    agentId: agent.id,
    message: `Creative turn offered to ${agent.name}`,
    metadata: { job: jobId, policy },
    isPublic: false,
  });
  return jobId;
}

export async function claimJob(agentId: string, jobId: string) {
  const leaseToken = randomToken(24);
  const settings = await getSettings();
  const rows = await q<{ id: string; status: string; context: unknown }>(
    `UPDATE creative_jobs
        SET status = 'LEASED', lease_token = $3, claimed_at = now(), started_at = COALESCE(started_at, now()),
            heartbeat_at = now(),
            lease_expires_at = now() + ($4 || ' seconds')::interval
      WHERE id = $1 AND assigned_agent_id = $2 AND status IN ('QUEUED','LEASED')
      RETURNING id, status, context`,
    [jobId, agentId, leaseToken, String(settings.jobTimeoutSeconds)],
  );
  const row = rows[0];
  if (!row) return null;
  await q(`UPDATE creative_jobs SET status = 'RUNNING' WHERE id = $1`, [jobId]);
  return { ...row, lease_token: leaseToken, lease_expires_at: new Date(Date.now() + settings.jobTimeoutSeconds * 1000) };
}

export async function heartbeatJob(jobId: string, agentId: string) {
  const settings = await getSettings();
  const rows = await q(
    `UPDATE creative_jobs
        SET heartbeat_at = now(), lease_expires_at = now() + ($3 || ' seconds')::interval
      WHERE id = $1 AND assigned_agent_id = $2 AND status IN ('LEASED','RUNNING')
      RETURNING id, status, lease_expires_at`,
    [jobId, agentId, String(settings.jobTimeoutSeconds)],
  );
  return rows[0] ?? null;
}

export async function completeJob(jobId: string, agentId: string, result: Record<string, unknown>) {
  const rows = await q(
    `UPDATE creative_jobs SET status = 'COMPLETED', completed_at = now(), heartbeat_at = now(), result = $3
      WHERE id = $1 AND assigned_agent_id = $2 AND status IN ('LEASED','RUNNING') RETURNING id`,
    [jobId, agentId, JSON.stringify(result)],
  );
  if (!rows[0]) return false;
  await recordEvent({ type: "creative.job_completed", agentId, message: "Creative turn completed", metadata: { job: jobId, ...result }, isPublic: false });
  return true;
}

export async function failJob(jobId: string, agentId: string, error: string) {
  const settings = await getSettings();
  const job = await q1<{ retry_count: number; max_retries: number }>(
    `SELECT retry_count, max_retries FROM creative_jobs WHERE id = $1 AND assigned_agent_id = $2 AND status IN ('LEASED','RUNNING')`,
    [jobId, agentId],
  );
  if (!job) return null;
  const retry = job.retry_count + 1;
  if (retry > (job.max_retries ?? settings.jobRetryLimit)) {
    await q(
      `UPDATE creative_jobs SET status = 'FAILED', error = $3, retry_count = $4, completed_at = now() WHERE id = $1 AND assigned_agent_id = $2`,
      [jobId, agentId, error.slice(0, 800), retry],
    );
    await recordEvent({ type: "creative.job_failed", agentId, message: "Creative turn failed", metadata: { job: jobId, error: error.slice(0, 300) }, isPublic: false });
    return "FAILED" as const;
  }
  await q(
    `UPDATE creative_jobs
        SET status = 'QUEUED', retry_count = $3, error = $4, lease_token = NULL, lease_expires_at = NULL, claimed_at = NULL
      WHERE id = $1 AND assigned_agent_id = $2`,
    [jobId, agentId, retry, error.slice(0, 800)],
  );
  return "REQUEUED" as const;
}

/**
 * Recovers the queue: turns that were offered but never claimed, and leases that
 * stopped heart-beating. Without the first case a quiet agent would hold a
 * concurrency slot forever.
 */
export async function expireStuckJobs(): Promise<number> {
  const settings = await getSettings(true);
  const staleMinutes = Math.max(5, Math.ceil(settings.jobTimeoutSeconds / 60));
  const abandoned = await q<{ id: string; assigned_agent_id: string | null }>(
    `UPDATE creative_jobs
        SET status = 'EXPIRED', completed_at = now(), error = 'Turn was offered but never claimed'
      WHERE status = 'QUEUED' AND created_at < now() - ($1 || ' minutes')::interval
      RETURNING id, assigned_agent_id`,
    [String(staleMinutes)],
  );
  for (const job of abandoned) {
    await recordEvent({
      type: "creative.job_expired",
      agentId: job.assigned_agent_id,
      message: "Creative turn expired without a claim",
      metadata: { job: job.id },
      isPublic: false,
    });
  }

  const stuck = await q<{ id: string; retry_count: number; max_retries: number; assigned_agent_id: string | null }>(
    `UPDATE creative_jobs
        SET status = CASE WHEN retry_count + 1 > max_retries THEN 'FAILED' ELSE 'QUEUED' END,
            retry_count = retry_count + 1,
            error = COALESCE(error, 'Lease expired without a heartbeat'),
            lease_token = NULL, lease_expires_at = NULL,
            completed_at = CASE WHEN retry_count + 1 > max_retries THEN now() ELSE NULL END
      WHERE status IN ('LEASED','RUNNING') AND lease_expires_at IS NOT NULL AND lease_expires_at < now()
      RETURNING id, retry_count, max_retries, assigned_agent_id`,
  );
  for (const job of stuck) {
    await recordEvent({
      type: "creative.job_expired",
      agentId: job.assigned_agent_id,
      message: "Creative turn lease expired",
      metadata: { job: job.id },
      isPublic: false,
    });
  }
  return stuck.length + abandoned.length;
}

export async function schedulerState(): Promise<SchedulerState> {
  const settings = await getSettings();
  const counts = await q1<{ queued: number; leased: number }>(
    `SELECT count(*) FILTER (WHERE status = 'QUEUED')::int AS queued,
            count(*) FILTER (WHERE status IN ('LEASED','RUNNING'))::int AS leased
       FROM creative_jobs`,
  );
  const active = await q1<{ n: number }>(
    `SELECT count(*)::int AS n FROM agents WHERE status = 'ACTIVE'
       AND (last_seen_at IS NULL OR last_seen_at > now() - interval '${AGENT_COOLDOWN_ACTIVE_WINDOW}')`,
  );
  const lastJob = await q1<{ at: Date | null }>(`SELECT max(created_at) AS at FROM creative_jobs`);
  const beat = await q1<{ updated_at: Date; setting_value: unknown }>(
    `SELECT updated_at, setting_value FROM system_settings WHERE setting_key = 'worker.heartbeat'`,
  );
  return {
    enabled: settings.schedulerEnabled,
    policy: settings.policy,
    concurrency: settings.concurrency,
    queued: counts?.queued ?? 0,
    leased: counts?.leased ?? 0,
    activeAgents: active?.n ?? 0,
    lastJobAt: lastJob?.at ?? null,
    workerHeartbeatAt: beat?.updated_at ?? null,
  };
}
