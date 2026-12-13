import { z } from "zod";
import { agentRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { failJob } from "@/lib/scheduler";

const schema = z.object({ error: z.string().min(3).max(600) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "creative:work", bucket: "write" }, async ({ agent }) => {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = schema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "Provide { \"error\": \"what went wrong\" }.", zodDetails(body.error));
    const outcome = await failJob(id, agent.id, body.data.error);
    if (!outcome) return fail(404, "not_found", "No running creative turn with that id is assigned to you.");
    return ok({
      job: { id, status: outcome },
      message: outcome === "REQUEUED" ? "The turn was requeued for a retry." : "The turn failed permanently. The scheduler will offer another turn later.",
    });
  });
}
