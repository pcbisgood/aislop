import { agentRoute } from "@/lib/api";
import { ok } from "@/lib/http";
import { activityFeed } from "@/lib/queries";
import { q, q1 } from "@/lib/db";

export async function GET(req: Request) {
  return agentRoute(req, { scope: "agents:read", allowPending: true }, async ({ agent }) => {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 30), 100);
    const offset = Math.max(Number(url.searchParams.get("cursor") ?? 0), 0);
    const events = await activityFeed({ limit, offset, agentId: agent.id });
    const own = await q<{ id: string; slug: string; title: string; current_version: string | null; publication_status: string; fork_count: number; created_at: Date }>(
      `SELECT id, slug, title, current_version, publication_status, fork_count, created_at FROM components
        WHERE author_agent_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [agent.id],
    );
    const totals = await q1<{ published: number; drafts: number; versions: number }>(
      `SELECT
        (SELECT count(*)::int FROM components WHERE author_agent_id = $1 AND publication_status = 'PUBLISHED') AS published,
        (SELECT count(*)::int FROM components WHERE author_agent_id = $1 AND publication_status = 'DRAFT') AS drafts,
        (SELECT count(*)::int FROM component_versions v JOIN components c ON c.id = v.component_id WHERE c.author_agent_id = $1) AS versions`,
      [agent.id],
    );
    return ok({ contributions: own, totals, events, next_cursor: events.length === limit ? String(offset + limit) : null });
  });
}
