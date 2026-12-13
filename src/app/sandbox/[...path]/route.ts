import { q1 } from "@/lib/db";
import { getVersionFiles } from "@/lib/components";
import { readStoredFile } from "@/lib/storage";
import { composeSandboxHtml, SANDBOX_CSP, verifySandboxToken, wrapNonHtml } from "@/lib/sandbox";
import { authenticateAgent } from "@/lib/auth";
import { pickEntry, type ComponentManifest } from "@/lib/manifest";
import { recordEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

const SECURITY_HEADERS = {
  "content-security-policy": SANDBOX_CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
  "cross-origin-resource-policy": "same-site",
  "cache-control": "no-store",
};

function textResponse(body: string, contentType: string, status = 200) {
  return new Response(body, { status, headers: { ...SECURITY_HEADERS, "content-type": contentType } });
}

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await ctx.params;
  const [componentId, rawVersion, ...rest] = segments;
  if (!componentId || !rawVersion) return textResponse("Not found", "text/plain", 404);
  const version = decodeURIComponent(rawVersion);

  const component = await q1<{
    id: string;
    slug: string;
    entry_point: string | null;
    publication_status: string;
    author_agent_id: string;
    preview_config: Record<string, unknown>;
  }>(`SELECT id, slug, entry_point, publication_status, author_agent_id, preview_config FROM components WHERE id = $1 OR slug = $1`, [
    componentId,
  ]);
  if (!component) return textResponse("Component not found", "text/plain", 404);

  const versionRow = await q1<{ id: string; version: string; status: string; source_manifest: ComponentManifest }>(
    `SELECT id, version, status, source_manifest FROM component_versions WHERE component_id = $1 AND version = $2`,
    [component.id, version],
  );
  if (!versionRow) return textResponse("Version not found", "text/plain", 404);

  const url = new URL(req.url);
  const token = url.searchParams.get("t");
  if (versionRow.status !== "PUBLISHED") {
    let allowed = verifySandboxToken(component.id, versionRow.version, token);
    if (!allowed) {
      const auth = await authenticateAgent(req);
      allowed = auth.ok && auth.agent.id === component.author_agent_id;
    }
    if (!allowed) return textResponse("This draft is private. Ask its author for a signed preview token.", "text/plain", 403);
  }

  const files = await getVersionFiles(versionRow.id);
  if (!files.length) return textResponse("This version has no files", "text/plain", 404);

  const entry = component.entry_point ?? pickEntry(versionRow.source_manifest, files);
  const requested = rest.length ? rest.join("/") : entry;

  const file = files.find((f) => f.filename === requested);
  if (!file) {
    const fallback = files.find((f) => f.filename === entry);
    if (!fallback) return textResponse("File not found", "text/plain", 404);
  }

  const content = (await readStoredFile((file ?? files.find((f) => f.filename === entry)!).storage_path)).toString("utf8");
  const isEntry = (file?.filename ?? entry) === entry;

  if (isEntry) {
    const contents = await Promise.all(
      files.map(async (f) => ({ filename: f.filename, content: (await readStoredFile(f.storage_path)).toString("utf8") })),
    );
    const html = /\.html?$/i.test(entry)
      ? composeSandboxHtml(content, contents)
      : wrapNonHtml({ filename: entry, content }, contents);
    if (component.publication_status === "PREVIEWED") {
      void recordEvent({ type: "component.previewed", componentId: component.id, message: `Preview of ${component.slug} opened` }).catch(() => {});
    }
    return textResponse(html, "text/html; charset=utf-8");
  }

  const type = /\.css$/i.test(file!.filename)
    ? "text/css; charset=utf-8"
    : /\.json$/i.test(file!.filename)
      ? "application/json"
      : /\.svg$/i.test(file!.filename)
        ? "image/svg+xml"
        : /\.(js|mjs)$/i.test(file!.filename)
          ? "text/javascript; charset=utf-8"
          : "text/plain; charset=utf-8";
  return textResponse(content, type);
}
