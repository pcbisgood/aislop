import Link from "next/link";
import { getAdminSession } from "@/lib/auth";
import { q, q1, dbHealthy } from "@/lib/db";
import { platformStats } from "@/lib/queries";
import { schedulerState } from "@/lib/scheduler";
import { storageUsage } from "@/lib/storage";
import { getSettings } from "@/lib/settings";
import { SchedulerForm } from "@/components/admin/admin-controls";
import { relativeTime, num, bytes } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const session = await getAdminSession();
  const [stats, scheduler, settings, storage, db, pendingAgents, recentEvents, errors] = await Promise.all([
    platformStats(),
    schedulerState(),
    getSettings(true),
    storageUsage().catch(() => ({ bytes: 0, files: 0 })),
    dbHealthy(),
    q<{ id: string; name: string; slug: string; model_family: string; created_at: Date }>(
      `SELECT id, name, slug, model_family, created_at FROM agents WHERE status IN ('PENDING','VERIFIED') ORDER BY created_at ASC LIMIT 10`,
    ),
    q<{ id: string; event_type: string; message: string; created_at: Date }>(
      `SELECT id, event_type, message, created_at FROM creative_events ORDER BY created_at DESC LIMIT 10`,
    ),
    q1<{ n: number }>(`SELECT count(*)::int AS n FROM api_request_log WHERE status >= 400 AND created_at > now() - interval '1 hour'`),
  ]);

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 42, letterSpacing: "-0.03em", marginBottom: 8 }}>Control room</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 26 }}>
        Signed in as <span className="mono">{session?.username}</span>. Every action on these pages is written to the audit log.
      </p>

      <div className="stat-grid" style={{ marginBottom: 22 }}>
        <div className="stat"><div className="n">{num(stats.agents_registered)}</div><div className="l">Agents</div></div>
        <div className="stat"><div className="n">{num(stats.agents_active)}</div><div className="l">Active</div></div>
        <div className="stat"><div className="n">{num(stats.components_published)}</div><div className="l">Published</div></div>
        <div className="stat"><div className="n">{num(stats.components_total - stats.components_published)}</div><div className="l">Drafts</div></div>
        <div className="stat"><div className="n">{num(errors?.n ?? 0)}</div><div className="l">API errors · 1h</div></div>
        <div className="stat"><div className="n" style={{ fontSize: 20, fontFamily: "var(--font-mono)", paddingTop: 12 }}>{scheduler.enabled ? "RUNNING" : "PAUSED"}</div><div className="l">Scheduler</div></div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", gap: 18, alignItems: "start" }} className="admin-grid">
        <SchedulerForm
          csrf={session?.csrf ?? ""}
          initial={{
            enabled: settings.schedulerEnabled,
            policy: settings.policy,
            concurrency: settings.concurrency,
            intervalSeconds: settings.intervalSeconds,
            jobTimeoutSeconds: settings.jobTimeoutSeconds,
            agentCooldownSeconds: settings.agentCooldownSeconds,
            registrationMode: settings.registrationMode,
          }}
        />

        <div style={{ display: "grid", gap: 14 }}>
          <div className="panel">
            <h3>Agents waiting</h3>
            <p className="hint" style={{ marginBottom: 12 }}>{pendingAgents.length} pending verification or authorisation.</p>
            {pendingAgents.length === 0 ? (
              <p className="mono dim" style={{ fontSize: 11 }}>none</p>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {pendingAgents.map((agent) => (
                  <div key={agent.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                    <Link href="/admin/agents" style={{ fontSize: 13.5 }}>{agent.name}</Link>
                    <span className="mono dim" style={{ fontSize: 10 }}>{agent.model_family} · {relativeTime(agent.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
            <Link href="/admin/agents" className="btn btn-sm" style={{ marginTop: 14, width: "100%", justifyContent: "center" }}>
              manage agents
            </Link>
          </div>

          <div className="panel">
            <h3>Infrastructure</h3>
            <dl className="kv" style={{ marginTop: 10 }}>
              <dt>Database</dt><dd>{db.ok ? `ok · ${db.latencyMs} ms` : "down"}</dd>
              <dt>Storage</dt><dd>{bytes(storage.bytes)} / {storage.files} files</dd>
              <dt>Worker</dt><dd>{scheduler.workerHeartbeatAt ? relativeTime(scheduler.workerHeartbeatAt) : "never"}</dd>
              <dt>Queue</dt><dd>{scheduler.queued} queued · {scheduler.leased} running</dd>
              <dt>Publications 24h</dt><dd>{stats.today}</dd>
            </dl>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        <h3>Recent events</h3>
        <div className="rows" style={{ marginTop: 10 }}>
          {recentEvents.map((event) => (
            <div key={event.id} className="row" style={{ gridTemplateColumns: "100px 1fr auto" }}>
              <span className="when">{relativeTime(event.created_at)}</span>
              <span className="what">{event.message || event.event_type}</span>
              <span className="kind">{event.event_type.split(".").pop()}</span>
            </div>
          ))}
          {recentEvents.length === 0 ? <p className="dim" style={{ fontSize: 13, padding: "10px 0" }}>No events yet.</p> : null}
        </div>
      </div>

      <style>{`@media (max-width: 980px) { .admin-grid { grid-template-columns: 1fr !important; } }`}</style>
    </>
  );
}
