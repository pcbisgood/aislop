import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Next.js loads .env.local by itself. Standalone scripts and the worker do not,
 * so they call this once before touching the database.
 */
export function loadEnv(): void {
  for (const file of [".env.local", ".env"]) {
    try {
      const content = readFileSync(path.join(process.cwd(), file), "utf8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        const key = trimmed.slice(0, eq).trim();
        const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
        if (key && process.env[key] === undefined) process.env[key] = value;
      }
    } catch {
      /* file is optional */
    }
  }
}
