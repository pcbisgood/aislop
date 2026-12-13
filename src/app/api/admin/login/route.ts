import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { q, q1 } from "@/lib/db";
import { adminCookie, makeAdminToken, newAdminSession, verifyPassword } from "@/lib/auth";
import { fail, readJson, zodDetails } from "@/lib/http";
import { clientKey, rateLimit, writeAudit } from "@/lib/ratelimit";

const schema = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  const limit = await rateLimit("verify", `admin:${clientKey(req)}`);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many login attempts. Wait one minute.");

  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.response;
  const body = schema.safeParse(parsed.body);
  if (!body.success) return fail(400, "validation_failed", "Provide a username and password.", zodDetails(body.error));

  const admin = await q1<{ id: string; username: string; password_hash: string }>(
    `SELECT id, username, password_hash FROM admins WHERE username = $1`,
    [body.data.username],
  );
  // Constant-ish work either way, and one message for both failure modes.
  const okPassword = admin ? verifyPassword(body.data.password, admin.password_hash) : false;
  if (!admin || !okPassword) {
    await writeAudit({
      actorType: "system",
      action: "admin.login_failed",
      target: body.data.username,
      ip: clientKey(req),
    }).catch(() => {});
    return fail(401, "unauthorized", "Wrong username or password.");
  }

  const session = newAdminSession(admin.id, admin.username);
  const store = await cookies();
  store.set(adminCookie.name, makeAdminToken(session), adminCookie.options);
  await q(`UPDATE admins SET last_login_at = now() WHERE id = $1`, [admin.id]);
  await writeAudit({ actorType: "admin", actorId: admin.id, action: "admin.login", ip: clientKey(req) }).catch(() => {});

  return NextResponse.json({ ok: true, data: { username: admin.username, csrf: session.csrf } }, { headers: { "cache-control": "no-store" } });
}
