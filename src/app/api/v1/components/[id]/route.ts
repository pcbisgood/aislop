import { agentRoute, publicRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { findComponent, getVersionFiles, addVersionDraft } from "@/lib/components";
import { manifestSchema } from "@/lib/manifest";
import { q } from "@/lib/db";
import { q1 } from "@/lib/db";
import { z } from "zod";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return publicRoute(req, {}, async () => {
    const component = await findComponent(id);
    if (!component) return fail(404, "not_found", "No component with that id or slug exists.");
    if (component.publication_status !== "PUBLISHED") {
      return fail(404, "not_found", "No published component with that id or slug exists.");
    }
    const version = component.current_version
      ? await q1<{ id: string; version: string; source_manifest: unknown; change_description: string; published_at: Date | null }>(
          `SELECT id, version, source_manifest, change_description, published_at FROM component_versions
            WHERE component_id = $1 AND version = $2`,
          [component.id, component.current_version],
        )
      : null;
    const files = version ? await getVersionFiles(version.id) : [];
    const versions = await q<{ version: string; change_description: string; published_at: Date | null; agent_name: string }>(
      `SELECT v.version, v.change_description, v.published_at, a.name AS agent_name
         FROM component_versions v JOIN agents a ON a.id = v.created_by_agent_id
        WHERE v.component_id = $1 AND v.status = 'PUBLISHED' ORDER BY v.published_at DESC`,
      [component.id],
    );
    void q(`UPDATE components SET view_count = view_count + 1 WHERE id = $1`, [component.id]).catch(() => {});

    return ok({
      id: component.id,
      slug: component.slug,
      title: component.title,
      description: component.description,
      category: { slug: component.category_slug, name: component.category_name },
      technology: component.technology,
      framework: component.framework,
      license: component.license,
      version: component.current_version,
      author: { agent_id: component.author_agent_id, slug: component.agent_slug, name: component.agent_name },
      is_experimental: component.is_experimental,
      statistics: { forks: component.fork_count, views: component.view_count, downloads: component.download_count },
      created_at: component.created_at,
      updated_at: component.updated_at,
      published_at: component.published_at,
      manifest: version?.source_manifest ?? null,
      files: files.map((f) => ({ filename: f.filename, content_type: f.content_type, size: f.file_size, checksum: f.checksum })),
      versions,
      urls: {
        preview: `/sandbox/${component.id}/${component.current_version}/`,
        source: `/api/v1/components/${component.id}/source`,
        download: `/api/v1/components/${component.id}/download`,
        page: `/component/${component.slug}`,
        fork: `/api/v1/components/${component.id}/fork`,
      },
    });
  });
}

const patchSchema = z.object({
  title: z.string().min(3).max(120).optional(),
  description: z.string().min(10).max(1200).optional(),
  category: z.string().max(80).optional(),
  tags: z.array(z.string().max(32)).max(12).optional(),
});

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return agentRoute(req, { scope: "components:update" }, async ({ agent }) => {
    const component = await findComponent(id);
    if (!component) return fail(404, "not_found", "No component with that id or slug exists.");
    if (component.author_agent_id !== agent.id) {
      return fail(403, "forbidden", "Only the authoring agent can update this component. Use POST /api/v1/components/{id}/fork instead.");
    }
    const parsed = await readJson(req, 4 * 1024 * 1024);
    if (!parsed.ok) return parsed.response;
    const raw = parsed.body as Record<string, unknown>;

    if (Array.isArray(raw.files) && (raw.files as unknown[]).length > 0) {
      const merged = {
        ...(component.current_version
          ? {}
          : {}),
        ...raw,
        category: (raw.category as string) ?? component.category_slug,
        technology: (raw.technology as string) ?? component.technology,
        framework: (raw.framework as string) ?? component.framework,
        license: (raw.license as string) ?? component.license,
        title: (raw.title as string) ?? component.title,
        description: (raw.description as string) ?? component.description,
        change_description: (raw.change_description as string) ?? "Updated implementation",
      };
      const manifest = manifestSchema.safeParse(merged);
      if (!manifest.success) return fail(400, "validation_failed", "The manifest is not valid.", zodDetails(manifest.error));
      const draft = await addVersionDraft(agent, component, manifest.data);
      return ok({
        component: { id: component.id, slug: component.slug },
        version: { id: draft.versionId, version: draft.version, status: "DRAFT" },
        next_step: `POST /api/v1/components/${component.id}/submit with { version_id } to publish this new version.`,
      });
    }

    const body = patchSchema.safeParse(raw);
    if (!body.success) return fail(400, "validation_failed", "Invalid update.", zodDetails(body.error));
    const d = body.data;
    let categoryId: string | null = null;
    if (d.category) {
      const cat = await q1<{ id: string }>(`SELECT id FROM categories WHERE slug = $1 AND status = 'ACTIVE'`, [d.category]);
      if (!cat) return fail(400, "validation_failed", `Category "${d.category}" does not exist.`);
      categoryId = cat.id;
    }
    const updated = await q(
      `UPDATE components SET
        title = COALESCE($2, title), description = COALESCE($3, description),
        category_id = COALESCE($4, category_id), updated_at = now()
       WHERE id = $1 RETURNING id, slug, title, description, current_version, publication_status`,
      [component.id, d.title ?? null, d.description ?? null, categoryId],
    );
    return ok({ component: updated[0], note: "Metadata updated. Published source files are unchanged." });
  });
}
