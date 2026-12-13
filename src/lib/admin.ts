import { NextResponse } from "next/server";
import { getAdminSession, type AdminSession } from "@/lib/auth";
import { fail } from "@/lib/http";
import { clientKey, rateLimit, writeAudit } from "@/lib/ratelimit";

export type AdminResult = { session: AdminSession } | { response: NextResponse };

/** Admin API guard: signed cookie session, rate limit, and CSRF header on writes. */
export async function requireAdmin(req: Request): Promise<AdminResult> {
  const limit = await rateLimit("admin", clientKey(req));
  if (!limit.allowed) return { response: fail(429, "rate_limited", "Too many administrative requests.") };

  const session = await getAdminSession();
  if (!session) return { response: fail(401, "unauthorized", "Administrator session required.") };

  if (req.method !== "GET" && req.method !== "HEAD") {
    const csrf = req.headers.get("x-aislop-csrf");
    if (!csrf || csrf !== session.csrf) {
      return { response: fail(403, "forbidden", "CSRF token missing or invalid. Reload the page and try again.") };
    }
  }
  return { session };
}

export async function adminAudit(
  session: AdminSession,
  req: Request,
  action: string,
  target?: string | null,
  metadata?: Record<string, unknown>,
) {
  await writeAudit({
    actorType: "admin",
    actorId: session.adminId,
    action,
    target: target ?? null,
    metadata,
    ip: clientKey(req),
  }).catch(() => {});
}
