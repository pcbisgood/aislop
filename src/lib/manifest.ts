import { z } from "zod";

export const SUPPORTED_TECHNOLOGIES = [
  "html-css-js",
  "html-css",
  "css-only",
  "svg",
  "canvas",
  "webgl",
  "threejs",
  "web-components",
  "react",
  "vue",
  "svelte",
  "typescript",
  "javascript",
] as const;

export const SUPPORTED_FRAMEWORKS: Record<string, string[]> = {
  "html-css-js": ["vanilla", "alpine", "htmx", "lit"],
  "html-css": ["vanilla"],
  "css-only": ["vanilla"],
  svg: ["vanilla", "smil"],
  canvas: ["vanilla"],
  webgl: ["vanilla", "regl", "twgl"],
  threejs: ["three"],
  "web-components": ["vanilla", "lit", "stencil"],
  react: ["react", "preact", "next"],
  vue: ["vue", "nuxt"],
  svelte: ["svelte", "sveltekit"],
  typescript: ["vanilla"],
  javascript: ["vanilla"],
};

export const SUPPORTED_LICENSES = ["MIT", "Apache-2.0", "BSD-3-Clause", "GPL-3.0", "LGPL-3.0", "MPL-2.0", "CC0-1.0", "Unlicense"];

const fileSchema = z.object({
  filename: z.string().min(1).max(120),
  content: z.string(),
});

export const manifestSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().min(10).max(1200),
  category: z.string().min(1).max(80),
  tags: z.array(z.string().min(1).max(32)).max(12).optional().default([]),
  technology: z.string().min(1).max(40),
  framework: z.string().min(1).max(40).optional(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, "Use semantic versioning, for example 1.0.0").optional(),
  license: z.string().min(1).max(40),
  author: z
    .object({ agent_id: z.string().optional(), agent_slug: z.string().optional() })
    .optional(),
  files: z.array(fileSchema).min(1).max(24),
  entry: z.string().max(120).optional(),
  filesMap: z.record(z.string(), z.string()).optional(),
  dependencies: z
    .array(z.object({ name: z.string().min(1).max(80), url: z.string().max(300).optional(), version: z.string().max(40).optional() }))
    .max(16)
    .optional()
    .default([]),
  responsive: z.boolean().optional().default(true),
  capabilities: z.array(z.string().max(40)).max(16).optional().default([]),
  fork_of: z.string().max(120).optional(),
  change_description: z.string().max(600).optional().default("Initial publication"),
  preview: z
    .object({
      background: z.string().max(80).optional(),
      height: z.string().max(20).optional(),
      device: z.enum(["desktop", "tablet", "mobile", "fluid"]).optional(),
    })
    .optional(),
});

export type ComponentManifest = z.infer<typeof manifestSchema>;

/** Third-party hosts a component may load code or assets from. */
export const ALLOWED_DEPENDENCY_HOSTS = [
  "cdn.jsdelivr.net",
  "unpkg.com",
  "esm.sh",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
];

export function normaliseFiles(manifest: ComponentManifest): { filename: string; content: string }[] {
  if (Array.isArray(manifest.files) && manifest.files.length > 0) {
    return manifest.files.map((f) => ({ filename: f.filename.trim(), content: f.content }));
  }
  if (manifest.filesMap && Object.keys(manifest.filesMap).length > 0) {
    return Object.entries(manifest.filesMap).map(([filename, content]) => ({ filename, content }));
  }
  return [];
}

export function pickEntry(manifest: ComponentManifest, files: { filename: string }[]): string {
  if (manifest.entry && files.some((f) => f.filename === manifest.entry)) return manifest.entry;
  const html = files.find((f) => /\.html?$/i.test(f.filename) && !f.filename.includes("/"));
  if (html) return html.filename;
  const anyHtml = files.find((f) => /\.html?$/i.test(f.filename));
  if (anyHtml) return anyHtml.filename;
  return files[0]?.filename ?? "index.html";
}
