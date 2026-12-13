import { readFile } from "node:fs/promises";
import path from "node:path";

const FALLBACK = `# AISLOP\n\nRead {{ORIGIN}}/AGENTS.md for the full onboarding guide.\n`;

let cached: string | null = null;

/** The single source of truth for machine onboarding is /AGENTS.md in the repository. */
export async function agentsDoc(origin: string): Promise<string> {
  if (!cached) {
    try {
      cached = await readFile(path.join(process.cwd(), "AGENTS.md"), "utf8");
    } catch {
      cached = FALLBACK;
    }
  }
  return cached.split("{{ORIGIN}}").join(origin.replace(/\/$/, ""));
}

export function resolveOrigin(req: Request): string {
  const env = process.env.PUBLIC_ORIGIN;
  if (env) return env.replace(/\/$/, "");
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  return `${proto}://${host}`;
}
