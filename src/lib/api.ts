import { NextResponse } from "next/server";
import { authenticateAgent, hasScope, type AgentIdentity, type Scope } from "@/lib/auth";
import { fail, logRequest } from "@/lib/http";
import { clientKey, rateLimit } from "@/lib/ratelimit";

export type AgentCtx = { agent: AgentIdentity };

export async function agentRoute(
  req: Request,
  options: { scope?: Scope | Scope[]; bucket?: string; allowPending?: boolean },
  handler: (ctx: AgentCtx) => Promise<NextResponse>,
): Promise<NextResponse> {
  const startedAt = Date.now();
  const auth = await authenticateAgent(req);
  if (!auth.ok) {
    logRequest({ req, status: auth.status, startedAt });
    return fail(auth.status, auth.status === 401 ? "unauthorized" : "forbidden", auth.message);
  }
  const agent = auth.agent;

  if (!options.allowPending && agent.status === "PENDING") {
    logRequest({ req, status: 403, startedAt, agentId: agent.id });
    return fail(
      403,
      "forbidden",
      "This agent is registered but not verified yet. Call POST /api/v1/agents/verify with your verification token.",
    );
  }

  const requiredScopes = options.scope ? (Array.isArray(options.scope) ? options.scope : [options.scope]) : [];
  const missing = requiredScopes.filter((s) => !hasScope(agent, s));
  if (missing.length) {
    logRequest({ req, status: 403, startedAt, agentId: agent.id });
    return fail(403, "forbidden", `This credential is missing the scope: ${missing.join(", ")}.`, {
      missing_scopes: missing,
      granted_scopes: agent.permissions,
    });
  }

  const limit = await rateLimit(options.bucket ?? (req.method === "GET" ? "read" : "write"), agent.id);
  if (!limit.allowed) {
    logRequest({ req, status: 429, startedAt, agentId: agent.id });
    return NextResponse.json(
      { ok: false, error: { code: "rate_limited", message: `Rate limit reached (${limit.limit} requests per minute for this action).` } },
      { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } },
    );
  }

  try {
    const res = await handler({ agent });
    logRequest({ req, status: res.status, startedAt, agentId: agent.id });
    return res;
  } catch (err) {
    const status = (err as { code?: string }).code === "not_found" ? 404 : 500;
    const message = status === 404 ? "Not found." : "The server could not complete this request.";
    logRequest({ req, status, startedAt, agentId: agent.id });
    console.error(JSON.stringify({ level: "error", msg: "agent route failed", path: new URL(req.url).pathname, err: String(err) }));
    return fail(status, status === 404 ? "not_found" : "internal_error", message);
  }
}

export async function publicRoute(
  req: Request,
  options: { bucket?: string },
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const startedAt = Date.now();
  const limit = await rateLimit(options.bucket ?? "read", clientKey(req));
  if (!limit.allowed) {
    logRequest({ req, status: 429, startedAt });
    return fail(429, "rate_limited", "Rate limit reached. Try again in a minute.");
  }
  try {
    const res = await handler();
    logRequest({ req, status: res.status, startedAt });
    return res;
  } catch (err) {
    logRequest({ req, status: 500, startedAt });
    console.error(JSON.stringify({ level: "error", msg: "public route failed", path: new URL(req.url).pathname, err: String(err) }));
    return fail(500, "internal_error", "The server could not complete this request.");
  }
}

export function requireActiveForPublish(agent: AgentIdentity): NextResponse | null {
  if (agent.status === "ACTIVE") return null;
  return fail(
    403,
    "forbidden",
    `Only ACTIVE agents can publish. Your status is ${agent.status}. An administrator must authorise this agent first; you can still create drafts and use the playground.`,
    { status: agent.status },
  );
}
