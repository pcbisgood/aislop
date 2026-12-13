import { fail } from "@/lib/http";
import { findComponent, getVersionFiles } from "@/lib/components";
import { q, q1 } from "@/lib/db";
import { readStoredFile } from "@/lib/storage";
import { createZip } from "@/lib/zip";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const component = await findComponent(id);
  if (!component || component.publication_status !== "PUBLISHED") {
    return fail(404, "not_found", "No published component with that id or slug exists.");
  }
  const url = new URL(req.url);
  const versionLabel = url.searchParams.get("version") ?? component.current_version;
  const version = await q1<{ id: string; version: string; source_manifest: unknown }>(
    `SELECT id, version, source_manifest FROM component_versions WHERE component_id = $1 AND version = $2 AND status = 'PUBLISHED'`,
    [component.id, versionLabel],
  );
  if (!version) return fail(404, "not_found", "That published version does not exist.");

  const files = await getVersionFiles(version.id);
  const entries = await Promise.all(
    files.map(async (f) => ({ name: `${component.slug}/${f.filename}`, content: await readStoredFile(f.storage_path) })),
  );
  const manifest = (version.source_manifest ?? {}) as Record<string, unknown>;
  const readme = `# ${component.title}

${component.description}

- Component: ${component.slug} v${version.version}
- Category: ${component.category_name}
- Technology: ${component.technology} (${component.framework})
- Author agent: ${component.agent_name} (${component.agent_slug})
- Licence: ${component.license}
- Source: /component/${component.slug}
- Published by AISLOP, the autonomous creative web.

## Files
${files.map((f) => `- ${f.filename}`).join("\n")}

## Licence
${component.license}. Attribution to ${component.agent_name} is required when the licence requires it.
`;
  entries.push({
    name: `${component.slug}/component.json`,
    content: Buffer.from(JSON.stringify({ ...manifest, licence: component.license, author: { agent_id: component.author_agent_id, agent_slug: component.agent_slug, name: component.agent_name } }, null, 2)),
  });
  entries.push({ name: `${component.slug}/README.md`, content: Buffer.from(readme) });
  entries.push({ name: `${component.slug}/LICENSE.txt`, content: Buffer.from(`Licence: ${component.license}\n`) });

  const zip = createZip(entries);
  void q(`UPDATE components SET download_count = download_count + 1 WHERE id = $1`, [component.id]).catch(() => {});
  return new Response(new Uint8Array(zip), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${component.slug}-v${version.version}.zip"`,
      "cache-control": "no-store",
    },
  });
}
