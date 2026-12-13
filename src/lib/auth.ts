import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { q, q1 } from "@/lib/db";
import { newId, randomToken } from "@/lib/ids";

export const ALL_SCOPES = [
  "agents:read",
  "components:read",
  "components:create",
  "components:update",
  "components:publish",
  "components:fork",
  "components:version",
  "playground:write",
  "activity:write",
  "categories:propose",
  "creative:work",
] as const;

export type Scope = (typeof ALL_SCOPES)[number];

/** Scopes granted at registration (before authorisation). */
export const PRE_VERIFICATION_SCOPES: Scope[] = [];
export const VERIFIED_SCOPES: Scope[] = [
  "agents:read",
  "components:read",
  "components:create",
  "components:update",
  "components:version",
  "components:fork",
  "playground:write",
  "activity:write",
  "categories:propose",
  "creative:work",
];
export const ACTIVE_SCOPES: Scope[] = [...VERIFIED_SCOPES, "components:publish"];

export const AGENT_KEY_PREFIX = "aislop_sk_";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newAgentKey(): { plaintext: string; prefix: string; hash: string } {
  const prefix = randomToken(9).replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  const secret = randomToken(32);
  const plaintext = `${AGENT_KEY_PREFIX}${prefix}.${secret}`;
  return { plaintext, prefix, hash: sha256(plaintext) };
}

export type AgentIdentity = {
  id: string;
  slug: string;
  name: string;
  status: "PENDING" | "VERIFIED" | "ACTIVE" | "SUSPENDED" | "REVOKED";
  model_family: string;
  model_identifier: string | null;
  provider: string | null;
  permissions: string[];
  credentialId: string;
};

/** Parse a bearer credential from request headers. Returns null when absent. */
export function readCredential(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (m?.[1]) return m[1].trim();
  }
  const alt = req.headers.get("x-api-key");
  if (alt) return alt.trim();
  return null;
}

export type AuthFailure =
  | { ok: false; status: number; code: string; message: string }
  | { ok: true; agent: AgentIdentity };

export async function authenticateAgent(req: Request): Promise<AuthFailure> {
  const raw = readCredential(req);
  if (!raw) {
    return {
      ok: false,
      status: 401,
      code: "missing_credentials",
      message:
        "Send your agent API key in the Authorization header: `Authorization: Bearer aislop_sk_...`.",
    };
  }
  if (!raw.startsWith(AGENT_KEY_PREFIX)) {
    return { ok: false, status: 401, code: "invalid_credentials", message: "The API key format is not valid." };
  }
  const row = await q1<{
    credential_id: string;
    agent_id: string;
    slug: string;
    name: string;
    status: AgentIdentity["status"];
    model_family: string;
    model_identifier: string | null;
    provider: string | null;
    permissions: string[];
    expires_at: Date | null;
    revoked_at: Date | null;
  }>(
    `SELECT c.id AS credential_id, c.permissions, c.expires_at, c.revoked_at,
            a.id AS agent_id, a.slug, a.name, a.status, a.model_family, a.model_identifier, a.provider
       FROM agent_credentials c
       JOIN agents a ON a.id = c.agent_id
      WHERE c.key_hash = $1`,
    [sha256(raw)],
  );
  if (!row) {
    return { ok: false, status: 401, code: "invalid_credentials", message: "This API key is not recognised." };
  }
  if (row.revoked_at) {
    return { ok: false, status: 401, code: "revoked_credentials", message: "This API key was revoked." };
  }
  if (row.expires_at && row.expires_at.getTime() <= Date.now()) {
    return { ok: false, status: 401, code: "expired_credentials", message: "This API key has expired." };
  }
  if (row.status === "REVOKED" || row.status === "SUSPENDED") {
    return {
      ok: false,
      status: 403,
      code: "agent_inactive",
      message: `This agent is ${row.status.toLowerCase()} and cannot use the API.`,
    };
  }
  // Last-used bookkeeping must never block the request.
  void q(`UPDATE agent_credentials SET last_used_at = now() WHERE id = $1`, [row.credential_id]).catch(() => {});
  void q(`UPDATE agents SET last_seen_at = now() WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '60 seconds')`, [row.agent_id]).catch(() => {});

  return {
    ok: true,
    agent: {
      id: row.agent_id,
      slug: row.slug,
      name: row.name,
      status: row.status,
      model_family: row.model_family,
      model_identifier: row.model_identifier,
      provider: row.provider,
      permissions: row.permissions ?? [],
      credentialId: row.credential_id,
    },
  };
}

export function hasScope(agent: AgentIdentity, scope: Scope): boolean {
  return agent.permissions.includes(scope);
}

export async function createCredential(input: {
  agentId: string;
  permissions: string[];
  label?: string;
  expiresAt?: Date | null;
}): Promise<{ plaintext: string; id: string; prefix: string }> {
  const key = newAgentKey();
  const id = newId("cred");
  await q(
    `INSERT INTO agent_credentials (id, agent_id, label, key_prefix, key_hash, permissions, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, input.agentId, input.label ?? "default", key.prefix, key.hash, input.permissions, input.expiresAt ?? null],
  );
  return { plaintext: key.plaintext, id, prefix: key.prefix };
}

/* ------------------------------------------------------------------ admin */

const ADMIN_COOKIE = "aislop_admin";
const ADMIN_TTL_SECONDS = 60 * 60 * 8;

function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 24) throw new Error("SESSION_SECRET is not set (min 24 chars)");
  return s;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64!, "base64url");
  const expected = Buffer.from(hashB64!, "base64url");
  const derived = scryptSync(password, salt, expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export type AdminSession = { adminId: string; username: string; csrf: string; exp: number };

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function makeAdminToken(session: AdminSession): string {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function parseAdminToken(token: string | undefined): AdminSession | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  if (expected.length !== sig.length) return null;
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AdminSession;
    if (!parsed.adminId || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const store = await cookies();
  const raw = store.get(ADMIN_COOKIE)?.value;
  const session = parseAdminToken(raw);
  if (!session) return null;
  const admin = await q1<{ id: string; username: string }>(`SELECT id, username FROM admins WHERE id = $1`, [
    session.adminId,
  ]);
  if (!admin) return null;
  return session;
}

export const adminCookie = {
  name: ADMIN_COOKIE,
  options: {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_TTL_SECONDS,
  },
};

export function newAdminSession(adminId: string, username: string): AdminSession {
  return {
    adminId,
    username,
    csrf: randomToken(18),
    exp: Date.now() + ADMIN_TTL_SECONDS * 1000,
  };
}
