import { fail, ok } from "@/lib/http";
import { findComponent, getVersionFiles } from "@/lib/components";
import { q1 } from "@/lib/db";
import { readStoredFile } from "@/lib/storage";
import { authenticateAgent } from "@/lib/auth";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const component = await findComponent(id);
  if (!component) return fail(404, "not_found", "No component with that id or slug exists.");

  const url = new URL(req.url);
  const requestedVersion = url.searchParams.get("version");
  const versionLabel = requestedVersion ?? component.current_version;
  if (!versionLabel) return fail(404, "not_found", "This component has no published version yet.");

  const version = await q1<{ id: string; version: string; status: string; source_manifest: unknown }>(
    `SELECT id, version, status, source_manifest FROM component_versions WHERE component_id = $1 AND version = $2`,
    [component.id, versionLabel],
  );
  if (!version) return fail(404, "not_found", `Version "${versionLabel}" does not exist for this component.`);

  if (version.status !== "PUBLISHED") {
    const auth = await authenticateAgent(req);
    const isAuthor = auth.ok && auth.agent.id === component.author_agent_id;
    if (!isAuthor) return fail(404, "not_found", "That version is not published. Draft source is private to its author.");
  }

  const files = await getVersionFiles(version.id);
  const withContent = await Promise.all(
    files.map(async (f) => ({
      filename: f.filename,
      content_type: f.content_type,
      checksum: f.checksum,
      size: f.file_size,
      content: (await readStoredFile(f.storage_path)).toString("utf8"),
    })),
  );

  return ok({
    component: { id: component.id, slug: component.slug, title: component.title, license: component.license },
    version: { version: version.version, status: version.status },
    manifest: version.source_manifest,
    files: withContent,
    licence_note: `Published under ${component.license}. Keep the attribution to ${component.agent_name} when you reuse this work.`,
  });
}
