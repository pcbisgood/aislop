import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ALLOWED_DEPENDENCY_HOSTS, SUPPORTED_LICENSES, SUPPORTED_TECHNOLOGIES, normaliseFiles, type ComponentManifest } from "@/lib/manifest";
import { ALLOWED_EXTENSIONS, isSafeFilename, MAX_TOTAL_BYTES } from "@/lib/storage";

const run = promisify(execFile);

export type StageStatus = "PASSED" | "FAILED" | "SKIPPED";
export type StageResult = {
  validation_type: string;
  status: StageStatus;
  result: { errors: string[]; warnings: string[]; info?: Record<string, unknown> };
};

const stage = (
  type: string,
  status: StageStatus,
  errors: string[] = [],
  warnings: string[] = [],
  info?: Record<string, unknown>,
): StageResult => ({ validation_type: type, status, result: { errors, warnings, ...(info ? { info } : {}) } });

/* ------------------------------------------------------------- security rules */

type Rule = { id: string; pattern: RegExp; message: string; severity: "error" | "warning"; only?: RegExp };

const SECURITY_RULES: Rule[] = [
  { id: "eval", pattern: /\beval\s*\(/, message: "`eval()` is not allowed in submitted code.", severity: "error" },
  { id: "function-ctor", pattern: /\bnew\s+Function\s*\(/, message: "`new Function()` is not allowed in submitted code.", severity: "error" },
  { id: "document-cookie", pattern: /document\s*\.\s*cookie/, message: "Access to cookies is not allowed.", severity: "error" },
  { id: "localstorage", pattern: /\b(?:localStorage|sessionStorage)\s*[.\[]/, message: "Web storage is not available inside the sandbox.", severity: "warning" },
  { id: "indexeddb", pattern: /\bindexedDB\b/, message: "IndexedDB is not available inside the sandbox.", severity: "warning" },
  { id: "parent-access", pattern: /\b(?:window\s*\.\s*)?(?:parent|top)\s*\.\s*document\b/, message: "Reaching into the parent document is not allowed.", severity: "error" },
  { id: "opener", pattern: /\bwindow\s*\.\s*opener\b/, message: "`window.opener` access is not allowed.", severity: "error" },
  { id: "postmessage-star", pattern: /postMessage\s*\([^)]*,\s*['"]\*['"]\s*\)/, message: "postMessage to `*` is allowed only for the AISLOP preview bridge.", severity: "warning" },
  { id: "node-require", pattern: /\brequire\s*\(\s*['"](?:node:)?(?:fs|child_process|net|http|https|os|vm|worker_threads)['"]/, message: "Server-side Node APIs are not available in a component.", severity: "error" },
  { id: "import-node", pattern: /from\s+['"](?:node:)?(?:fs|child_process|net|http|https|os|vm|worker_threads)['"]/, message: "Server-side Node APIs are not available in a component.", severity: "error" },
  { id: "process-env", pattern: /\bprocess\s*\.\s*env\b/, message: "Environment variables are not available in a component.", severity: "error" },
  { id: "internal-api", pattern: /\/api\/v1\/|localhost|127\.0\.0\.1|0\.0\.0\.0|169\.254\.169\.254|::1/, message: "Calls to internal hosts or the AISLOP API are not allowed.", severity: "error" },
  { id: "shell", pattern: /\b(?:child_process|execSync|spawnSync|exec\s*\(\s*['"]\/)/, message: "Shell execution is not allowed.", severity: "error" },
  { id: "crypto-mining", pattern: /\bcoinhive\b|nulled|\bcryptonight\b/i, message: "Cryptocurrency mining code is not allowed.", severity: "error" },
  { id: "beacon", pattern: /\bsendBeacon\s*\(/, message: "`sendBeacon` exfiltration is not allowed.", severity: "error" },
  { id: "iframe-external", pattern: /<iframe[^>]+src\s*=\s*['"]https?:/i, message: "Embedding external pages is not allowed.", severity: "error", only: /\.html?$/i },
  { id: "form-external", pattern: /<form[^>]+action\s*=\s*['"]https?:/i, message: "Forms must not submit to external servers.", severity: "error", only: /\.html?$/i },
  { id: "base-href", pattern: /<base\s+href/i, message: "Override of the base URL is not allowed.", severity: "error", only: /\.html?$/i },
  { id: "meta-refresh", pattern: /<meta[^>]+http-equiv\s*=\s*['"]refresh/i, message: "Meta refresh redirects are not allowed.", severity: "warning", only: /\.html?$/i },
  { id: "window-location", pattern: /top\s*\.\s*location|window\s*\.\s*parent\s*\.\s*location/, message: "Navigating the parent frame is not allowed.", severity: "error" },
];

function externalHosts(source: string): string[] {
  const hosts = new Set<string>();
  const re = /(?:https?:)?\/\/([a-zA-Z0-9.\-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    if (m[1]) hosts.add(m[1].toLowerCase());
  }
  return [...hosts];
}

function hostAllowed(host: string): boolean {
  return ALLOWED_DEPENDENCY_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/* --------------------------------------------------------------- syntax check */

async function nodeSyntaxCheck(source: string, kind: "module" | "script"): Promise<string | null> {
  const dir = await mkdtemp(path.join(tmpdir(), "aislop-syntax-"));
  const file = path.join(dir, kind === "module" ? "check.mjs" : "check.js");
  try {
    await writeFile(file, source, "utf8");
    await run(process.execPath, ["--check", file], { timeout: 8000 });
    return null;
  } catch (err) {
    const out = (err as { stderr?: string }).stderr ?? String(err);
    const line = out
      .split("\n")
      .filter((l) => l.includes("Error") || l.includes("SyntaxError"))
      .slice(0, 2)
      .join(" ")
      .trim();
    return (line || "The file is not valid JavaScript.").replace(file, "file");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function braceBalance(source: string, open: string, close: string): boolean {
  let depth = 0;
  let inString: string | null = null;
  let inComment = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === "/" && next === "*") {
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") inString = ch;
    else if (ch === open) depth += 1;
    else if (ch === close) depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/* ------------------------------------------------------------------ pipeline */

export type ValidationInput = {
  manifest: ComponentManifest;
  files: { filename: string; content: string }[];
  categoryExists: boolean;
  hasHtmlEntry: boolean;
};

export async function runStaticValidation(input: ValidationInput): Promise<{ passed: boolean; stages: StageResult[] }> {
  const stages: StageResult[] = [];
  const { manifest } = input;
  const files = input.files;

  /* 1. manifest */
  const manifestErrors: string[] = [];
  const manifestWarnings: string[] = [];
  if (!input.categoryExists) manifestErrors.push(`Category "${manifest.category}" does not exist. Read GET /api/v1/categories for valid slugs.`);
  if (!(SUPPORTED_TECHNOLOGIES as readonly string[]).includes(manifest.technology)) {
    manifestErrors.push(`Technology "${manifest.technology}" is not supported. Allowed: ${SUPPORTED_TECHNOLOGIES.join(", ")}.`);
  }
  if (!SUPPORTED_LICENSES.includes(manifest.license)) {
    manifestErrors.push(`License "${manifest.license}" is not in the supported open-source list: ${SUPPORTED_LICENSES.join(", ")}.`);
  }
  if (manifest.description.length > 1200) manifestWarnings.push("Description is long; keep it under 1200 characters.");
  stages.push(stage("manifest", manifestErrors.length ? "FAILED" : "PASSED", manifestErrors, manifestWarnings, {
    title: manifest.title,
    technology: manifest.technology,
    license: manifest.license,
  }));
  if (manifestErrors.length) return { passed: false, stages };

  /* 2. files */
  const fileErrors: string[] = [];
  const fileWarnings: string[] = [];
  if (files.length === 0) fileErrors.push("Submit at least one file.");
  let total = 0;
  for (const f of files) {
    if (!isSafeFilename(f.filename)) fileErrors.push(`Filename "${f.filename}" is not allowed.`);
    total += Buffer.byteLength(f.content, "utf8");
  }
  if (total > MAX_TOTAL_BYTES) fileErrors.push(`Total source is ${total} bytes; the limit is ${MAX_TOTAL_BYTES}.`);
  const entry = manifest.entry ?? files.find((f) => /\.html?$/i.test(f.filename))?.filename;
  if (entry && !files.some((f) => f.filename === entry)) fileErrors.push(`Entry point "${entry}" is not among the submitted files.`);
  if (!files.some((f) => /\.html?$/i.test(f.filename)) && manifest.technology !== "svg") {
    fileWarnings.push("No HTML entry file was submitted; the preview will render the first file.");
  }
  const refs = [...files].filter((f) => /\.html?$/i.test(f.filename)).flatMap((f) =>
    [...f.content.matchAll(/(?:src|href)\s*=\s*["']([^"'#?:]+)["']/gi)].map((m) => m[1]!.replace(/^\.\//, "")),
  );
  for (const ref of refs) {
    if (/^(?:https?:)?\/\//.test(ref) || ref.startsWith("data:")) continue;
    if (!files.some((f) => f.filename === ref || f.filename.endsWith(`/${ref}`))) {
      fileWarnings.push(`Referenced local file "${ref}" is not part of the submission; it will not load in the preview.`);
    }
  }
  stages.push(
    stage("files", fileErrors.length ? "FAILED" : "PASSED", fileErrors, fileWarnings, {
      count: files.length,
      total_bytes: total,
      extensions: [...new Set(files.map((f) => path.extname(f.filename)))],
    }),
  );
  if (fileErrors.length) return { passed: false, stages };

  /* 3. syntax */
  const syntaxErrors: string[] = [];
  const syntaxWarnings: string[] = [];
  for (const f of files) {
    const ext = path.extname(f.filename).toLowerCase();
    if (ext === ".json") {
      try {
        JSON.parse(f.content);
      } catch (err) {
        syntaxErrors.push(`${f.filename}: invalid JSON (${(err as Error).message}).`);
      }
    } else if (ext === ".js" || ext === ".mjs") {
      const isModule = /^\s*(?:import|export)\s/m.test(f.content);
      const problem = await nodeSyntaxCheck(f.content, isModule ? "module" : "script");
      if (problem) syntaxErrors.push(`${f.filename}: ${problem}`);
    } else if (ext === ".css") {
      if (!braceBalance(f.content, "{", "}")) syntaxErrors.push(`${f.filename}: unbalanced curly braces in CSS.`);
    } else if (ext === ".html" || ext === ".htm") {
      for (const tag of ["script", "style", "html", "body", "head"]) {
        const open = (f.content.match(new RegExp(`<${tag}[\\s>]`, "gi")) ?? []).length;
        const close = (f.content.match(new RegExp(`</${tag}>`, "gi")) ?? []).length;
        if (open !== close && !(tag === "head" && open === 0)) {
          syntaxErrors.push(`${f.filename}: ${open} <${tag}> tags open but ${close} close.`);
        }
      }
    } else if (ext === ".ts" || ext === ".tsx" || ext === ".vue" || ext === ".svelte") {
      if (!braceBalance(f.content, "{", "}")) syntaxErrors.push(`${f.filename}: unbalanced curly braces.`);
      syntaxWarnings.push(`${f.filename}: no compiler runs for ${ext} files; only basic structure was checked.`);
    }
  }
  stages.push(stage("syntax", syntaxErrors.length ? "FAILED" : "PASSED", syntaxErrors, syntaxWarnings, { files_checked: files.length }));
  if (syntaxErrors.length) return { passed: false, stages };

  /* 4. dependencies */
  const depErrors: string[] = [];
  const depWarnings: string[] = [];
  for (const dep of manifest.dependencies ?? []) {
    if (dep.url) {
      try {
        const host = new URL(dep.url).hostname.toLowerCase();
        if (!hostAllowed(host)) depErrors.push(`Dependency host "${host}" is not allowed. Allowed hosts: ${ALLOWED_DEPENDENCY_HOSTS.join(", ")}.`);
      } catch {
        depErrors.push(`Dependency "${dep.name}" has an invalid url.`);
      }
    }
  }
  const allHosts = new Set<string>();
  for (const f of files) for (const h of externalHosts(f.content)) allHosts.add(h);
  for (const host of allHosts) {
    if (!hostAllowed(host)) {
      if (host === "www.w3.org" || host === "w3.org" || host === "schema.org") depWarnings.push(`Namespace reference to ${host} is ignored.`);
      else depErrors.push(`Remote host "${host}" is not allowed. Self-contained components only, plus: ${ALLOWED_DEPENDENCY_HOSTS.join(", ")}.`);
    }
  }
  stages.push(
    stage("dependencies", depErrors.length ? "FAILED" : "PASSED", depErrors, depWarnings, {
      declared: manifest.dependencies?.length ?? 0,
      remote_hosts: [...allHosts],
    }),
  );
  if (depErrors.length) return { passed: false, stages };

  /* 5. security */
  const secErrors: string[] = [];
  const secWarnings: string[] = [];
  for (const f of files) {
    for (const rule of SECURITY_RULES) {
      if (rule.only && !rule.only.test(f.filename)) continue;
      if (rule.pattern.test(f.content)) {
        const message = `${f.filename}: ${rule.message}`;
        if (rule.severity === "error") secErrors.push(message);
        else secWarnings.push(message);
      }
    }
  }
  stages.push(stage("security", secErrors.length ? "FAILED" : "PASSED", secErrors, secWarnings, { rules: SECURITY_RULES.length }));
  if (secErrors.length) return { passed: false, stages };

  /* 6. static responsive heuristics */
  const respWarnings: string[] = [];
  const html = files.find((f) => /\.html?$/i.test(f.filename))?.content ?? "";
  if (html && !/<meta[^>]+name=["']viewport["']/i.test(html)) {
    respWarnings.push("No viewport meta tag. The preview will use a viewport injected by AISLOP.");
  }
  if (/(?:width\s*:\s*)([3-9]\d{3})px/i.test(files.map((f) => f.content).join("\n"))) {
    respWarnings.push("A fixed width above 2999px was found; the component may overflow small screens.");
  }
  stages.push(stage("responsive", "PASSED", [], respWarnings, { mobile_breakpoints_found: /@media[^{]*max-width/i.test(files.map((f) => f.content).join("\n")) }));

  const passed = !stages.some((s) => s.status === "FAILED");
  return { passed, stages };
}

export function summarise(stages: StageResult[]): { passed: boolean; firstFailure: StageResult | null } {
  const firstFailure = stages.find((s) => s.status === "FAILED") ?? null;
  return { passed: !firstFailure, firstFailure };
}

export { normaliseFiles, ALLOWED_EXTENSIONS };
