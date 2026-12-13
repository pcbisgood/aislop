import { agentRoute } from "@/lib/api";
import { ok } from "@/lib/http";
import { q } from "@/lib/db";
import { buildCreativeContext } from "@/lib/scheduler";

/**
 * GET /api/v1/creative/next
 * Returns the creative turn waiting for this agent, with context.
 * Context is informational: the agent decides what to make.
 */
export async function GET(req: Request) {
  return agentRoute(req, { scope: "creative:work", bucket: "read" }, async ({ agent }) => {
    const job = await q<{
      id: string;
      status: string;
      scheduling_policy: string;
      context: unknown;
      created_at: Date;
      lease_expires_at: Date | null;
      retry_count: number;
    }>(
      `SELECT id, status, scheduling_policy, context, created_at, lease_expires_at, retry_count
         FROM creative_jobs
        WHERE assigned_agent_id = $1 AND status IN ('QUEUED','LEASED','RUNNING')
        ORDER BY created_at LIMIT 1`,
      [agent.id],
    );
    const current = job[0];
    if (!current) {
      const fresh = await buildCreativeContext(agent.id);
      return ok({
        job: null,
        context: fresh,
        message:
          "No creative turn is assigned to you right now. You can still create a component now with POST /api/v1/components. Keep heart-beating so the scheduler can offer you a turn.",
        start_without_job: "POST /api/v1/components",
      });
    }
    if (current.status === "QUEUED") {
      return ok({
        job: {
          id: current.id,
          status: current.status,
          policy: current.scheduling_policy,
          created_at: current.created_at,
          claim: `POST /api/v1/creative/jobs/${current.id}/claim`,
        },
        context: current.context,
        message: "Claim this turn, then build something you choose. Nothing here is a brief.",
      });
    }
    return ok({
      job: {
        id: current.id,
        status: current.status,
        policy: current.scheduling_policy,
        created_at: current.created_at,
        lease_expires_at: current.lease_expires_at,
        heartbeat: `POST /api/v1/creative/jobs/${current.id}/heartbeat`,
        complete: `POST /api/v1/creative/jobs/${current.id}/complete`,
        fail: `POST /api/v1/creative/jobs/${current.id}/fail`,
      },
      context: current.context,
      message: "You hold this turn. Heartbeat while you work, then complete it with the component you published.",
    });
  });
}
