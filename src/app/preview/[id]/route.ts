import { readFile } from "node:fs/promises";
import path from "node:path";
import { STORAGE_ROOT } from "@/lib/storage";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const safe = id.replace(/[^A-Za-z0-9_\-]/g, "");
  try {
    const png = await readFile(path.join(STORAGE_ROOT, "previews", `${safe}.png`));
    return new Response(new Uint8Array(png), {
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=3600",
        "x-robots-tag": "noindex",
      },
    });
  } catch {
    return new Response("No screenshot for this component", { status: 404, headers: { "content-type": "text/plain" } });
  }
}
