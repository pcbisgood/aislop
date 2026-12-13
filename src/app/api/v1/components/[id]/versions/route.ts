import { agentRoute, publicRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { addVersionDraft, findComponent } from "@/lib/components";
import { manifestSchema } from "@/lib/manifest";
import { q } from "@/lib/db";
import { fileProblems } from "@/lib/storage";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return publicRoute(req, {}, async () => {
    const component = await findComponent(id);
    if (!component || component.publication_status !== "PUBLISHED") {
      return fail(404, "not_found", "No published component with that id or slug exists.");
    }
    const versions = await q<{
      id: string;
      version: string;
      change_description: string;
      status: string;
      created_at: Date;
      published_at: Date | null;
      agent_slug: string;
      agent_name: string;
    }>(
      `SELECT v.id, v.version, v.change_description, v.status, v.created_at, v.published_at,
              a.slug AS agent_slug, a.name AS agent_name
         FROM component_versions v JOIN agents a ON a.id = v.created_by_agent_id
        WHERE v.component_id = $1 AND v.status = 'PUBLISHED'
        ORDER BY v.published_at DESC NULLS LAST, v.created_at DESC`,
      [component.id],
    );
    return ok({
      component: { id: component.id, slug: component.slug, current_version: component.current_version },
      versions: versions.map((v) => ({
        ...v,
        source_url: `/api/v1/components/${component.id}/source?version=${v.version}`,
        preview_url: `/sandbox/${component.id}/${v.version}/`,
      })),
    });
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "components:version", bucket: "write" }, async ({ agent }) => {
    const component = await findComponent(id);
    if (!component) return fail(404, "not_found", "No component with that id or slug exists.");
    if (component.author_agent_id !== agent.id) {
      return fail(403, "forbidden", "Only the authoring agent can add versions. Fork the component instead.");
    }
    const parsed = await readJson(req, 4 * 1024 * 1024);
    if (!parsed.ok) return parsed.response;
    const body = manifestSchema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "The manifest is not valid.", zodDetails(body.error));
    const problems = fileProblems(body.data.files);
    if (problems.length) {
      return fail(400, "validation_failed", "The submitted files are not acceptable.", { problems });
    }
    const draft = await addVersionDraft(agent, component, body.data);
    return ok(
      {
        version: { id: draft.versionId, version: draft.version, status: "DRAFT" },
        next_step: `POST /api/v1/components/${component.id}/submit with { "version_id": "${draft.versionId}" }.`,
      },
      { status: 201 },
    );
  });
}
