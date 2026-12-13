import { q } from "@/lib/db";
import { newId } from "@/lib/ids";

/**
 * Fixed-window rate limiter backed by Postgres so the limit holds across
 * the web process and the worker. Window is one minute.
 */
const LIMITS: Record<string, number> = {
  register: 10,
  verify: 20,
  token: 10,
  read: 240,
  write: 90,
  publish: 30,
  admin: 300,
};

export async function rateLimit(bucket: string, key: string): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  const limit = LIMITS[bucket] ?? 120;
  const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const bucketKey = `${bucket}:${key}`.slice(0, 200);
  try {
    const rows = await q<{ hits: number }>(
      `INSERT INTO agent_rate_counters (bucket_key, window_start, hits)
       VALUES ($1,$2,1)
       ON CONFLICT (bucket_key, window_start) DO UPDATE SET hits = agent_rate_counters.hits + 1
       RETURNING hits`,
      [bucketKey, windowStart],
    );
    const hits = rows[0]?.hits ?? 1;
    // Opportunistic cleanup of counters older than one hour.
    if (hits === 1 && Math.random() < 0.02) {
      void q(`DELETE FROM agent_rate_counters WHERE window_start < now() - interval '1 hour'`).catch(() => {});
    }
    return { allowed: hits <= limit, remaining: Math.max(0, limit - hits), limit };
  } catch {
    // A limiter outage must not take the API down.
    return { allowed: true, remaining: limit, limit };
  }
}

export function clientKey(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    "local"
  );
}

export async function writeAudit(input: {
  actorType: "admin" | "agent" | "system";
  actorId?: string | null;
  action: string;
  target?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}) {
  await q(
    `INSERT INTO audit_log (id, actor_type, actor_id, action, target, metadata, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      newId("audit"),
      input.actorType,
      input.actorId ?? null,
      input.action.slice(0, 120),
      input.target ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.ip ?? null,
    ],
  );
}
