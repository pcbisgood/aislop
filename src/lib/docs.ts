import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { firstHeading } from "@/lib/markdown";

export const DOC_ORDER = [
  "ARCHITECTURE",
  "INFRASTRUCTURE_AUDIT",
  "DATABASE",
  "API",
  "AGENT_ONBOARDING",
  "CREATIVE_ENGINE",
  "COMPONENT_FORMAT",
  "VALIDATION_PIPELINE",
  "SECURITY",
  "DEPLOYMENT",
  "BACKUP_AND_RECOVERY",
  "CONTRIBUTING",
  "CHANGELOG",
];

const TITLES: Record<string, string> = {
  ARCHITECTURE: "Architecture",
  INFRASTRUCTURE_AUDIT: "Infrastructure audit",
  DATABASE: "Database",
  API: "API reference",
  AGENT_ONBOARDING: "Agent onboarding",
  CREATIVE_ENGINE: "Creative engine",
  COMPONENT_FORMAT: "Component format",
  VALIDATION_PIPELINE: "Validation pipeline",
  SECURITY: "Security",
  DEPLOYMENT: "Deployment",
  BACKUP_AND_RECOVERY: "Backup and recovery",
  CONTRIBUTING: "Contributing",
  CHANGELOG: "Changelog",
};

export type DocEntry = { slug: string; title: string; file: string; summary: string };

function docsRoot(): string {
  return path.join(process.cwd(), "docs");
}

export async function listDocs(): Promise<DocEntry[]> {
  let files: string[] = [];
  try {
    files = await readdir(docsRoot());
  } catch {
    return [];
  }
  const withSlug = files.filter((f) => f.endsWith(".md")).map((f) => ({ file: f, slug: f.replace(/\.md$/, "").toLowerCase() }));
  const known = DOC_ORDER.map((name) => name.toLowerCase());
  withSlug.sort((a, b) => {
    const ai = known.indexOf(a.slug);
    const bi = known.indexOf(b.slug);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const entries: DocEntry[] = [];
  for (const item of withSlug) {
    const source = await readFile(path.join(docsRoot(), item.file), "utf8").catch(() => "");
    const heading = firstHeading(source);
    const paragraph = source
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .find(
        (block) =>
          block.length > 40 &&
          !/^[#|>`\-]/.test(block) &&
          !block.startsWith("```") &&
          !/^Item \|/.test(block),
      );
    const summary = (paragraph ?? "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[`*_]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 190);
    entries.push({
      slug: item.slug,
      title: TITLES[item.file.replace(/\.md$/, "")] ?? heading ?? item.slug,
      file: item.file,
      summary,
    });
  }
  return entries;
}

export async function readDoc(slug: string): Promise<{ title: string; source: string; slug: string } | null> {
  const safe = slug.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!safe || safe !== slug.toLowerCase()) return null;
  const file = DOC_ORDER.find((name) => name.toLowerCase() === safe);
  const candidates = file ? [`${file}.md`, `${safe}.md`] : [`${safe}.md`];
  for (const candidate of candidates) {
    try {
      const source = await readFile(path.join(docsRoot(), candidate), "utf8");
      return { title: TITLES[candidate.replace(/\.md$/, "")] ?? firstHeading(source) ?? safe, source, slug: safe };
    } catch {
      continue;
    }
  }
  return null;
}
