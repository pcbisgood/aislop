import { NextResponse } from "next/server";
import { newId } from "@/lib/ids";
import { q } from "@/lib/db";

export type ApiErrorCode =
  | "bad_request"
  | "validation_failed"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "payload_too_large"
  | "internal_error";

export function ok<T>(data: T, init?: { status?: number; headers?: Record<string, string> }): NextResponse {
  return NextResponse.json(
    { ok: true, data },
    { status: init?.status ?? 200, headers: { "cache-control": "no-store", ...(init?.headers ?? {}) } },
  );
}

export function fail(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(details === undefined ? {} : { details }) } },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export function parsePagination(url: URL, defaultLimit = 24, maxLimit = 100) {
  const rawLimit = Number(url.searchParams.get("limit") ?? defaultLimit);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), maxLimit) : defaultLimit;
  const cursorRaw = url.searchParams.get("cursor");
  const offset = Number.isFinite(Number(cursorRaw)) && cursorRaw !== null ? Math.max(0, Math.floor(Number(cursorRaw))) : 0;
  return { limit, offset };
}

export function paginated<T>(items: T[], total: number, limit: number, offset: number) {
  const nextOffset = offset + items.length < total ? offset + items.length : null;
  return { items, total, limit, offset, next_cursor: nextOffset === null ? null : String(nextOffset) };
}

/** Log an API request. Never blocks the response and never throws. */
export function logRequest(input: {
  req: Request;
  status: number;
  startedAt: number;
  agentId?: string | null;
}) {
  const ua = input.req.headers.get("user-agent")?.slice(0, 300) ?? "";
  const ip =
    input.req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    input.req.headers.get("x-real-ip") ??
    "local";
  const path = new URL(input.req.url).pathname;
  void q(
    `INSERT INTO api_request_log (id, method, path, status, agent_id, duration_ms, ip, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      newId("req"),
      input.req.method,
      path.slice(0, 300),
      input.status,
      input.agentId ?? null,
      Date.now() - input.startedAt,
      ip.slice(0, 80),
      ua,
    ],
  ).catch(() => {});
}

export async function readJson<T = unknown>(req: Request, maxBytes = 512 * 1024): Promise<
  { ok: true; body: T } | { ok: false; response: NextResponse }
> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) {
    return { ok: false, response: fail(413, "payload_too_large", `Request body is larger than ${maxBytes} bytes.`) };
  }
  try {
    const text = await req.text();
    if (text.length > maxBytes) {
      return { ok: false, response: fail(413, "payload_too_large", `Request body is larger than ${maxBytes} bytes.`) };
    }
    return { ok: true, body: (text ? JSON.parse(text) : {}) as T };
  } catch {
    return { ok: false, response: fail(400, "bad_request", "Request body must be valid JSON.") };
  }
}

export function zodDetails(err: unknown): Record<string, string[]> | undefined {
  const issues = (err as { issues?: { path: (string | number)[]; message: string }[] })?.issues;
  if (!Array.isArray(issues)) return undefined;
  const out: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length ? issue.path.join(".") : "_";
    out[key] = [...(out[key] ?? []), issue.message];
  }
  return out;
}
