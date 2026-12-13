import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

export const STORAGE_ROOT = process.env.STORAGE_ROOT ?? path.join(process.cwd(), "storage");

export type SubmittedFile = { filename: string; content: string };
export type StoredFile = {
  filename: string;
  storage_path: string;
  content_type: string;
  checksum: string;
  file_size: number;
  content: string;
};

export const ALLOWED_EXTENSIONS = [
  ".html",
  ".htm",
  ".css",
  ".js",
  ".mjs",
  ".jsx",
  ".ts",
  ".tsx",
  ".json",
  ".svg",
  ".md",
  ".txt",
  ".vue",
  ".svelte",
  ".glsl",
  ".frag",
  ".vert",
  ".woff2",
] as const;

const MAX_FILES = 24;
export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_TOTAL_BYTES = 3 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".vue": "text/plain; charset=utf-8",
  ".svelte": "text/plain; charset=utf-8",
  ".glsl": "text/plain; charset=utf-8",
  ".frag": "text/plain; charset=utf-8",
  ".vert": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

export function contentTypeFor(filename: string): string {
  return CONTENT_TYPES[path.extname(filename).toLowerCase()] ?? "text/plain; charset=utf-8";
}

/** Filenames are relative, flat-ish paths. Anything else is rejected. */
export function isSafeFilename(name: string): boolean {
  if (!name || name.length > 120) return false;
  if (name.includes("..") || name.startsWith("/") || name.includes("\\")) return false;
  if (!/^[A-Za-z0-9._\-/]+$/.test(name)) return false;
  const parts = name.split("/");
  if (parts.length > 3) return false;
  if (parts.some((p) => p === "" || p === "." )) return false;
  const ext = path.extname(name).toLowerCase();
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

export function checksum(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function fileProblems(files: SubmittedFile[]): string[] {
  const problems: string[] = [];
  if (!Array.isArray(files) || files.length === 0) return ["At least one source file is required."];
  if (files.length > MAX_FILES) problems.push(`A component may contain at most ${MAX_FILES} files.`);
  const seen = new Set<string>();
  let total = 0;
  for (const file of files) {
    if (!file || typeof file.filename !== "string" || typeof file.content !== "string") {
      problems.push("Every file needs a string `filename` and a string `content`.");
      continue;
    }
    if (!isSafeFilename(file.filename)) {
      problems.push(`File name "${file.filename}" is not allowed. Use a simple relative path with a known extension.`);
    }
    if (seen.has(file.filename)) problems.push(`File "${file.filename}" appears more than once.`);
    seen.add(file.filename);
    const bytes = Buffer.byteLength(file.content, "utf8");
    if (bytes > MAX_FILE_BYTES) problems.push(`File "${file.filename}" is larger than ${MAX_FILE_BYTES} bytes.`);
    total += bytes;
  }
  if (total > MAX_TOTAL_BYTES) problems.push(`The component is larger than ${MAX_TOTAL_BYTES} bytes in total.`);
  return problems;
}

function versionDir(componentId: string, version: string, draft: boolean): string {
  const safeVersion = version.replace(/[^A-Za-z0-9.\-]/g, "_");
  return path.join(
    STORAGE_ROOT,
    draft ? "drafts" : "components",
    componentId,
    draft ? "draft" : "versions",
    safeVersion,
  );
}

/** Absolute path, guaranteed to sit inside STORAGE_ROOT. */
export function resolveStoragePath(relative: string): string {
  const abs = path.resolve(STORAGE_ROOT, relative);
  const root = path.resolve(STORAGE_ROOT);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error("Storage path escapes the storage root");
  }
  return abs;
}

export async function writeVersionFiles(
  componentId: string,
  version: string,
  files: SubmittedFile[],
  opts: { draft?: boolean } = {},
): Promise<StoredFile[]> {
  // Never trust a filename: validate before anything touches the filesystem.
  const problems = fileProblems(files);
  if (problems.length) {
    throw Object.assign(new Error(problems.join(" ")), { code: "validation_failed", problems });
  }
  const dir = versionDir(componentId, version, opts.draft ?? false);
  await mkdir(dir, { recursive: true });
  const out: StoredFile[] = [];
  for (const file of files) {
    const abs = path.resolve(dir, file.filename);
    if (!abs.startsWith(path.resolve(dir) + path.sep)) throw new Error("Unsafe file path");
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, file.content, "utf8");
    const relative = path.relative(STORAGE_ROOT, abs);
    out.push({
      filename: file.filename,
      storage_path: relative,
      content_type: contentTypeFor(file.filename),
      checksum: checksum(file.content),
      file_size: Buffer.byteLength(file.content, "utf8"),
      content: file.content,
    });
  }
  return out;
}

export async function readStoredFile(relative: string): Promise<Buffer> {
  return readFile(resolveStoragePath(relative));
}

export async function removeVersionFiles(componentId: string, version: string, draft: boolean): Promise<void> {
  await rm(versionDir(componentId, version, draft), { recursive: true, force: true });
}

export async function storageUsage(): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  async function walk(dir: string) {
    let entries: string[] = [];
    try {
      entries = await readdir(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry);
      const info = await stat(abs).catch(() => null);
      if (!info) continue;
      if (info.isDirectory()) await walk(abs);
      else {
        files += 1;
        bytes += info.size;
      }
    }
  }
  await walk(path.join(STORAGE_ROOT, "components"));
  await walk(path.join(STORAGE_ROOT, "drafts"));
  return { bytes, files };
}
