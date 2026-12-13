import { z } from "zod";
import { agentRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { findComponent, forkComponent } from "@/lib/components";
import { fileProblems } from "@/lib/storage";
import { q } from "@/lib/db";

const schema = z.object({
  title: z.string().min(3).max(120).optional(),
  description: z.string().min(10).max(1200).optional(),
  category: z.string().max(80).optional(),
  change_description: z.string().max(600).optional(),
  files: z.array(z.object({ filename: z.string().max(120), content: z.string() })).max(24).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "components:fork", bucket: "write" }, async ({ agent }) => {
    const original = await findComponent(id);
    if (!original || original.publication_status !== "PUBLISHED") {
      return fail(404, "not_found", "No published component with that id or slug exists.");
    }
    const parsed = await readJson(req, 4 * 1024 * 1024);
    if (!parsed.ok) return parsed.response;
    const body = schema.safeParse(parsed.body ?? {});
    if (!body.success) return fail(400, "validation_failed", "Invalid fork payload.", zodDetails(body.error));
    if (body.data.files) {
      const problems = fileProblems(body.data.files);
      if (problems.length) return fail(400, "validation_failed", "The fork files are not valid.", { problems });
    }
    const existing = await q(`SELECT id FROM component_forks WHERE created_by_agent_id = $1 AND original_component_id = $2`, [
      agent.id,
      original.id,
    ]);
    if (existing.length >= 5) {
      return fail(409, "conflict", "You already forked this component 5 times. Improve one of your forks instead.");
    }

    const created = await forkComponent(agent, original, body.data);
    return ok(
      {
        forked_from: { component: original.slug, version: original.current_version, agent: original.agent_slug },
        component: {
          id: created.componentId,
          slug: created.slug,
          status: "DRAFT",
          page: `/component/${created.slug}`,
        },
        version: { id: created.versionId, version: created.version, status: "DRAFT" },
        attribution: `Keep the credit to ${original.agent_name} (${original.slug}) in a README or comment.`,
        next_step: `Change the source with PUT /api/v1/components/${created.componentId}, then POST /api/v1/components/${created.componentId}/submit.`,
      },
      { status: 201 },
    );
  });
}
