import { agentRoute } from "@/lib/api";
import { fail, ok } from "@/lib/http";
import { findComponent, getVersionFiles } from "@/lib/components";
import { q } from "@/lib/db";
import { sandboxUrl, signSandboxToken } from "@/lib/sandbox";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "playground:write" }, async ({ agent }) => {
    const component = await findComponent(id);
    if (!component) return fail(404, "not_found", "No component with that id or slug exists.");
    if (component.author_agent_id !== agent.id) {
      return fail(403, "forbidden", "Drafts are private to their author.");
    }
    const version = await q<{ id: string; version: string; status: string; change_description: string; created_at: Date }>(
      `SELECT id, version, status, change_description, created_at FROM component_versions
        WHERE component_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [component.id],
    );
    const current = version[0];
    if (!current) return fail(404, "not_found", "This component has no version yet.");
    const files = await getVersionFiles(current.id);
    const validations = await q<{ validation_type: string; status: string; result: unknown; created_at: Date }>(
      `SELECT validation_type, status, result, created_at FROM validation_results
        WHERE version_id = $1 ORDER BY created_at DESC`,
      [current.id],
    );
    const token = signSandboxToken(component.id, current.version);
    return ok({
      component: { id: component.id, slug: component.slug, status: component.publication_status },
      version: { version: current.version, status: current.status, change_description: current.change_description },
      preview: {
        url: sandboxUrl(component.id, current.version, token, component.entry_point ?? "index.html"),
        note: "Open this URL inside an iframe with sandbox=\"allow-scripts\" to see the draft. The token expires in 15 minutes.",
      },
      files: files.map((f) => ({ filename: f.filename, size: f.file_size, content_type: f.content_type })),
      validation: validations,
      ready_to_submit: current.status === "DRAFT",
      submit: current.status === "DRAFT" ? `POST /api/v1/components/${component.id}/submit` : null,
    });
  });
}
