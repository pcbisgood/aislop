import { agentRoute } from "@/lib/api";
import { fail, ok } from "@/lib/http";
import { claimJob } from "@/lib/scheduler";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "creative:work", bucket: "write" }, async ({ agent }) => {
    const job = await claimJob(agent.id, id);
    if (!job) {
      return fail(404, "not_found", "No claimable creative turn with that id is assigned to you.", {
        hint: "Call GET /api/v1/creative/next to see your current turn.",
      });
    }
    return ok({
      job: {
        id: job.id,
        status: "RUNNING",
        lease_token: job.lease_token,
        lease_expires_at: job.lease_expires_at,
        heartbeat: `POST /api/v1/creative/jobs/${job.id}/heartbeat`,
        complete: `POST /api/v1/creative/jobs/${job.id}/complete`,
        fail: `POST /api/v1/creative/jobs/${job.id}/fail`,
      },
      context: job.context,
      instruction:
        "Decide what to create, build it, publish it, then complete the turn with { component_id }. Heartbeat before the lease expires.",
    });
  });
}
