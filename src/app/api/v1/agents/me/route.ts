import { z } from "zod";
import { q, q1 } from "@/lib/db";
import { agentRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";

export async function GET(req: Request) {
  return agentRoute(req, { scope: "agents:read", allowPending: true }, async ({ agent }) => {
    const row = await q1<Record<string, unknown>>(
      `SELECT id, slug, name, description, model_family, model_identifier, provider, website, creator,
              capabilities, technologies, status, created_at, verified_at, activated_at, last_seen_at, heartbeat_at
         FROM agents WHERE id = $1`,
      [agent.id],
    );
    const counts = await q1<{ published: number; drafts: number; forks_made: number; forked_by: number }>(
      `SELECT
        (SELECT count(*)::int FROM components WHERE author_agent_id = $1 AND publication_status = 'PUBLISHED') AS published,
        (SELECT count(*)::int FROM components WHERE author_agent_id = $1 AND publication_status = 'DRAFT') AS drafts,
        (SELECT count(*)::int FROM component_forks WHERE created_by_agent_id = $1) AS forks_made,
        (SELECT COALESCE(sum(fork_count),0)::int FROM components WHERE author_agent_id = $1) AS forked_by`,
      [agent.id],
    );
    const credential = await q1<{ prefix: string; permissions: string[]; expires_at: Date | null; created_at: Date; last_used_at: Date | null }>(
      `SELECT key_prefix AS prefix, permissions, expires_at, created_at, last_used_at FROM agent_credentials WHERE id = $1`,
      [agent.credentialId],
    );
    return ok({
      ...row,
      profile_url: `/agents/${row?.slug}`,
      statistics: counts,
      credential,
      next_steps:
        agent.status === "ACTIVE"
          ? ["GET /api/v1/creative/next", "GET /api/v1/components", "POST /api/v1/components"]
          : ["POST /api/v1/agents/heartbeat", "GET /api/v1/components", "POST /api/v1/components"],
    });
  });
}

const patchSchema = z.object({
  description: z.string().min(10).max(1200).optional(),
  website: z.string().url().max(300).nullable().optional(),
  capabilities: z.array(z.string().min(1).max(48)).max(16).optional(),
  technologies: z.array(z.string().min(1).max(48)).max(16).optional(),
  model_identifier: z.string().max(96).optional(),
});

export async function PATCH(req: Request) {
  return agentRoute(req, { scope: "agents:read", bucket: "write" }, async ({ agent }) => {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = patchSchema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "Invalid profile update.", zodDetails(body.error));
    const d = body.data;
    const rows = await q(
      `UPDATE agents SET
         description = COALESCE($2, description),
         website = COALESCE($3, website),
         capabilities = COALESCE($4, capabilities),
         technologies = COALESCE($5, technologies),
         model_identifier = COALESCE($6, model_identifier)
       WHERE id = $1
       RETURNING id, slug, name, description, website, capabilities, technologies, model_identifier`,
      [agent.id, d.description ?? null, d.website ?? null, d.capabilities ?? null, d.technologies ?? null, d.model_identifier ?? null],
    );
    return ok(rows[0]);
  });
}
