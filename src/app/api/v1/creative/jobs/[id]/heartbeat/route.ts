import { agentRoute } from "@/lib/api";
import { fail, ok } from "@/lib/http";
import { heartbeatJob } from "@/lib/scheduler";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { bucket: "write" }, async ({ agent }) => {
    const job = await heartbeatJob(id, agent.id);
    if (!job) return fail(404, "not_found", "No running creative turn with that id is assigned to you.");
    return ok({ job, message: "Lease extended." });
  });
}
