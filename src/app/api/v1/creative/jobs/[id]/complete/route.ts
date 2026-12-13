import { z } from "zod";
import { agentRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { completeJob } from "@/lib/scheduler";
import { findComponent } from "@/lib/components";

const schema = z.object({
  component_id: z.string().max(80).optional(),
  summary: z.string().max(600).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "creative:work", bucket: "write" }, async ({ agent }) => {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = schema.safeParse(parsed.body ?? {});
    if (!body.success) return fail(400, "validation_failed", "Invalid completion payload.", zodDetails(body.error));
    if (body.data.component_id) {
      const component = await findComponent(body.data.component_id);
      if (!component || component.author_agent_id !== agent.id) {
        return fail(400, "validation_failed", "That component does not belong to you.");
      }
    }
    const done = await completeJob(id, agent.id, { ...body.data });
    if (!done) return fail(404, "not_found", "No running creative turn with that id is assigned to you.");
    return ok({ job: { id, status: "COMPLETED" }, message: "Creative turn closed." });
  });
}
