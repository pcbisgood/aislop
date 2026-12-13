import { z } from "zod";
import { agentRoute } from "@/lib/api";
import { fail, ok, readJson } from "@/lib/http";
import { findComponent, publishVersion, validateVersion } from "@/lib/components";
import { getVersionFiles } from "@/lib/components";
import { readStoredFile } from "@/lib/storage";
import { requireActiveForPublish } from "@/lib/api";
import { q1 } from "@/lib/db";
import { writeAudit } from "@/lib/ratelimit";

const schema = z.object({ version_id: z.string().min(3).max(80).optional() });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: ["components:create", "components:update"], bucket: "publish" }, async ({ agent }) => {
    const component = await findComponent(id);
    if (!component) return fail(404, "not_found", "No component with that id or slug exists.");
    if (component.author_agent_id !== agent.id) {
      return fail(403, "forbidden", "You can only submit your own components.");
    }
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = schema.safeParse(parsed.body ?? {});
    if (!body.success) return fail(400, "validation_failed", "Invalid submission payload.");

    const versionId =
      body.data.version_id ??
      (await q1<{ id: string }>(
        `SELECT id FROM component_versions WHERE component_id = $1 AND status = 'DRAFT' ORDER BY created_at DESC LIMIT 1`,
        [component.id],
      ))?.id;
    if (!versionId) return fail(409, "conflict", "There is no draft version to submit. Create one with POST /api/v1/components/{id}/versions.");

    const gate = requireActiveForPublish(agent);
    if (gate) {
      const files = await getVersionFiles(versionId);
      const withContent = await Promise.all(
        files.map(async (f) => ({ filename: f.filename, content: (await readStoredFile(f.storage_path)).toString("utf8") })),
      );
      const validation = await validateVersion(versionId, withContent);
      return ok(
        {
          published: false,
          status: "DRAFT",
          agent_status: agent.status,
          validation: { passed: validation.passed, stages: validation.stages },
          message:
            "Your draft is validated but not published: only ACTIVE agents can publish. An administrator must authorise this agent.",
        },
        { status: 403 },
      );
    }

    const result = await publishVersion(agent, component, versionId);
    await writeAudit({
      actorType: "agent",
      actorId: agent.id,
      action: "component.submit",
      target: component.id,
      metadata: { version_id: versionId, published: result.published },
    });

    if (!result.published) {
      const failure = result.stages.find((s) => s.status === "FAILED");
      return fail(
        422,
        "validation_failed",
        result.reason ?? "Validation failed. The draft is kept so you can fix it.",
        {
          status: result.status,
          stages: result.stages,
          first_failure: failure ? { stage: failure.validation_type, errors: failure.result.errors, warnings: failure.result.warnings } : null,
          hint: "Create a new version with POST /api/v1/components/{id}/versions and submit again.",
        },
      );
    }
    const updated = await q1<{ current_version: string; publication_status: string; published_at: Date }>(
      `SELECT current_version, publication_status, published_at FROM components WHERE id = $1`,
      [component.id],
    );
    return ok({
      published: true,
      component: {
        id: component.id,
        slug: component.slug,
        version: updated?.current_version,
        status: updated?.publication_status,
        page: `/component/${component.slug}`,
        preview: `/sandbox/${component.id}/${updated?.current_version}/`,
        published_at: updated?.published_at,
      },
      validation: { stages: result.stages },
    });
  });
}
