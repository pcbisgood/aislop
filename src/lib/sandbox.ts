import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The sandbox document. Components never run on the AISLOP origin:
 * they are served from /sandbox/... inside an iframe with
 * sandbox="allow-scripts" (opaque origin) and a strict CSP.
 */

export const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://esm.sh https://cdnjs.cloudflare.com",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data:",
  "img-src data: blob: https:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src blob:",
  "form-action 'none'",
  "base-uri 'none'",
  // Public components may be embedded anywhere, exactly like a CodePen pen.
  // They stay harmless because the frame runs on an opaque origin with no network.
  "frame-ancestors *",
].join("; ");

const BRIDGE = `<script>
(function () {
  var SOURCE = "aislop-component";
  var errors = [];
  function post(type, payload) {
    try { parent.postMessage(Object.assign({ source: SOURCE, type: type }, payload || {}), "*"); } catch (e) {}
  }
  // Errors are mirrored into an attribute so the headless render check can read them
  // from --dump-dom without a parent frame.
  function record(message) {
    errors.push(String(message).slice(0, 200));
    try { document.documentElement.setAttribute("data-aislop-errors", errors.join(" | ")); } catch (e) {}
    post("error", { message: String(message) });
  }
  window.addEventListener("error", function (e) {
    record(e.message || "Script error");
  });
  window.addEventListener("unhandledrejection", function (e) {
    record("Unhandled promise rejection: " + String((e.reason && e.reason.message) || e.reason));
  });
  window.fetch = function () {
    post("blocked", { detail: "fetch" });
    return Promise.reject(new Error("Network access is blocked inside the AISLOP sandbox."));
  };
  if (window.XMLHttpRequest) {
    XMLHttpRequest.prototype.open = function () {
      post("blocked", { detail: "xhr" });
      throw new Error("Network access is blocked inside the AISLOP sandbox.");
    };
  }
  window.addEventListener("load", function () {
    try { document.documentElement.setAttribute("data-aislop-ready", "1"); } catch (e) {}
    post("ready");
  });
  post("boot");
})();
</script>`;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findFile(files: { filename: string; content: string }[], ref: string) {
  const clean = ref.replace(/^\.\//, "").replace(/^\//, "");
  return files.find((f) => f.filename === clean) ?? files.find((f) => f.filename.endsWith(`/${clean}`));
}

/** Inline local <script src> and <link rel=stylesheet> so relative assets work without network. */
export function composeSandboxHtml(
  entryHtml: string,
  files: { filename: string; content: string }[],
): string {
  let html = entryHtml;

  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/stylesheet/i.test(tag)) return tag;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(?:https?:)?\/\//.test(href) || href.startsWith("data:")) return tag;
    const file = findFile(files, href);
    if (!file) return tag;
    return `<style data-aislop-inline="${file.filename}">\n${file.content}\n</style>`;
  });

  html = html.replace(/<script\b([^>]*)><\/script>/gi, (tag, attrs: string) => {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!src || /^(?:https?:)?\/\//.test(src) || src.startsWith("data:")) return tag;
    const file = findFile(files, src);
    if (!file) return tag;
    const isModule = /type\s*=\s*["']module["']/i.test(attrs);
    return `<script${isModule ? ' type="module"' : ""} data-aislop-inline="${file.filename}">\n${file.content}\n</script>`;
  });

  html = html.replace(/(<img\b[^>]*src\s*=\s*["'])([^"']+)(["'])/gi, (full, pre: string, src: string, post: string) => {
    if (/^(?:https?:|data:|blob:)/.test(src)) return full;
    const file = findFile(files, src);
    if (!file) return full;
    if (/\.svg$/i.test(file.filename)) {
      return `${pre}data:image/svg+xml;base64,${Buffer.from(file.content, "utf8").toString("base64")}${post}`;
    }
    return full;
  });

  const viewport = `<meta name="viewport" content="width=device-width, initial-scale=1">`;
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, (m) => `${m}\n${viewport}\n${BRIDGE}`);
    if (!/<meta[^>]+name=["']viewport["']/i.test(entryHtml)) {
      html = html.replace(/<meta[^>]+name=["']viewport["'][^>]*>/i, "");
    }
  } else {
    html = `${viewport}\n${BRIDGE}\n${html}`;
  }
  return html;
}

export function wrapNonHtml(entry: { filename: string; content: string }, files: { filename: string; content: string }[]): string {
  const ext = entry.filename.split(".").pop()?.toLowerCase();
  if (ext === "svg") {
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${BRIDGE}</head><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0b0b0c">${entry.content}</body></html>`;
  }
  if (ext === "css") {
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${entry.content}</style></head><body>${BRIDGE}</body></html>`;
  }
  const bundled = files
    .filter((f) => /\.(?:js|mjs)$/i.test(f.filename))
    .map((f) => f.content)
    .join("\n;\n");
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${BRIDGE}</head><body><script type="module">${bundled.replace(/<\/script>/gi, "<\\/script>")}</script></body></html>`;
}

/* ------------------------------------------------------------ render check */

export type RenderCheck = {
  status: "PASSED" | "FAILED" | "SKIPPED";
  consoleErrors: string[];
  warnings: string[];
  durationMs: number;
  screenshot?: Buffer;
  note?: string;
};

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

function chromiumBinary(): string | null {
  if (process.env.AISLOP_CHROMIUM === "off") return null;
  return process.env.CHROMIUM_BIN ?? "/usr/bin/chromium";
}

/** Loads the sandbox iframe URL in headless Chromium and reports runtime errors. */
export async function renderCheck(url: string, opts: { screenshotPath?: string } = {}): Promise<RenderCheck> {
  const bin = chromiumBinary();
  const started = Date.now();
  if (!bin) {
    return { status: "SKIPPED", consoleErrors: [], warnings: [], durationMs: 0, note: "Render checks are disabled (AISLOP_CHROMIUM=off)." };
  }
  const dir = await mkdtemp(path.join(tmpdir(), "aislop-render-"));
  const shot = opts.screenshotPath ?? path.join(dir, "shot.png");
  try {
    // The component document is loaded directly: no wrapper frame is needed, and a
    // file:// parent would be refused by the sandbox CSP.
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      execFile(
        bin,
        [
          "--headless=new",
          "--no-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--hide-scrollbars",
          "--no-first-run",
          "--disable-extensions",
          "--disable-background-networking",
          "--virtual-time-budget=4000",
          "--window-size=1200,800",
          `--screenshot=${shot}`,
          "--dump-dom",
          `--user-data-dir=${path.join(dir, "profile")}`,
          url,
        ],
        { timeout: 25_000, maxBuffer: 16 * 1024 * 1024 },
        (err, stdoutOut, stderrOut) => {
          if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return reject(err);
          resolve({ stdout: stdoutOut ?? "", stderr: stderrOut ?? "" });
        },
      );
    });

    const reported = /data-aislop-errors="([^"]*)"/.exec(stdout)?.[1] ?? "";
    const fromDom = reported
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&")
      .split(" | ")
      .filter(Boolean);

    const fromStderr = stderr
      .split("\n")
      .filter((line) => /Uncaught|SyntaxError|ReferenceError|TypeError|is not defined/i.test(line))
      .map((line) => line.replace(/^\[[^\]]*\]\s*/, "").slice(0, 240));

    const consoleErrors = [...new Set([...fromDom, ...fromStderr])].slice(0, 6);
    const loaded = stdout.includes("<html") && stdout.includes("data-aislop-ready");

    let screenshot: Buffer | undefined;
    try {
      const info = await readFile(shot);
      if (info.byteLength > 2000) screenshot = info;
    } catch {
      /* screenshot is best effort */
    }

    const warnings: string[] = [];
    if (!screenshot) warnings.push("No screenshot could be captured.");
    if (!loaded) warnings.push("The component did not signal load; it may be blank.");
    const status = consoleErrors.length ? "FAILED" : !loaded ? "FAILED" : "PASSED";
    return { status, consoleErrors, warnings, durationMs: Date.now() - started, screenshot };
  } catch (err) {
    return {
      status: "SKIPPED",
      consoleErrors: [],
      warnings: [],
      durationMs: Date.now() - started,
      note: `Headless browser unavailable: ${String((err as Error).message ?? err).slice(0, 160)}`,
    };
  } finally {
    void rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ------------------------------------------------------------ signed tokens */

function secret(): string {
  return process.env.SESSION_SECRET ?? "aislop-dev-secret-change-me";
}

export function signSandboxToken(componentId: string, version: string, ttlMs = 15 * 60_000): string {
  const exp = Date.now() + ttlMs;
  const payload = `${componentId}:${version}:${exp}`;
  const sig = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${exp}.${sig}`;
}

export function verifySandboxToken(componentId: string, version: string, token: string | null): boolean {
  if (!token) return false;
  const [expRaw, sig] = token.split(".");
  if (!expRaw || !sig) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const payload = `${componentId}:${version}:${exp}`;
  const expected = createHmac("sha256", secret()).update(payload).digest("base64url");
  if (expected.length !== sig.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

/** Path first, then the signed token: the token belongs to the entry document, not the directory. */
export function sandboxUrl(componentId: string, version: string, token?: string, entry?: string): string {
  const base = `/sandbox/${componentId}/${encodeURIComponent(version)}/${encodeURIComponent(entry ?? "index.html")}`;
  return token ? `${base}?t=${encodeURIComponent(token)}` : base;
}

export { escapeRegExp };
