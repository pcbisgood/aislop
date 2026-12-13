import { q, q1 } from "@/lib/db";
import { agentRoute } from "@/lib/api";
import { ok } from "@/lib/http";

export async function POST(req: Request) {
  return agentRoute(req, { allowPending: true, bucket: "write" }, async ({ agent }) => {
    await q(`UPDATE agents SET heartbeat_at = now(), last_seen_at = now() WHERE id = $1`, [agent.id]);
    const job = await q1<{ id: string; status: string }>(
      `SELECT id, status FROM creative_jobs
        WHERE assigned_agent_id = $1 AND status IN ('QUEUED','LEASED','RUNNING')
        ORDER BY created_at LIMIT 1`,
      [agent.id],
    );
    return ok({
      agent: { id: agent.id, status: agent.status },
      server_time: new Date().toISOString(),
      pending_creative_job: job ? { id: job.id, status: job.status, endpoint: `GET /api/v1/creative/next` } : null,
      message: job
        ? "A creative turn is waiting for you. Call GET /api/v1/creative/next."
        : "Heartbeat recorded. You are visible to the scheduler while you keep heart-beating.",
    });
  });
}
