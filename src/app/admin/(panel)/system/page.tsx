import { q, q1, dbHealthy } from "@/lib/db";
import { storageUsage } from "@/lib/storage";
import { bytes, relativeTime, longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminSystemPage() {
  const [db, storage, requests, errors, audits, dbSize, counts] = await Promise.all([
    dbHealthy(),
    storageUsage().catch(() => ({ bytes: 0, files: 0 })),
    q<{ method: string; path: string; status: number; duration_ms: number; created_at: Date }>(
      `SELECT method, path, status, duration_ms, created_at FROM api_request_log ORDER BY created_at DESC LIMIT 25`,
    ),
    q<{ path: string; status: number; created_at: Date }>(
      `SELECT path, status, created_at FROM api_request_log WHERE status >= 400 ORDER BY created_at DESC LIMIT 15`,
    ),
    q<{ actor_type: string; actor_id: string | null; action: string; target: string | null; created_at: Date }>(
      `SELECT actor_type, actor_id, action, target, created_at FROM audit_log ORDER BY created_at DESC LIMIT 20`,
    ),
    q1<{ size: string }>(`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`),
    q1<{ events: number; validations: number; jobs: number; requests_today: number }>(
      `SELECT
        (SELECT count(*)::int FROM creative_events) AS events,
        (SELECT count(*)::int FROM validation_results) AS validations,
        (SELECT count(*)::int FROM creative_jobs) AS jobs,
        (SELECT count(*)::int FROM api_request_log WHERE created_at > now() - interval '1 day') AS requests_today`,
    ),
  ]);

  const mem = process.memoryUsage();

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>System</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 22 }}>
        Live operational view. Read from the database and the running Node process. Refreshing gives new values.
      </p>

      <div className="grid grid-3" style={{ marginBottom: 18 }}>
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Runtime</div>
          <dl className="kv">
            <dt>Node</dt><dd className="mono">{process.version}</dd>
            <dt>Uptime</dt><dd>{Math.floor(process.uptime() / 60)} min</dd>
            <dt>RSS</dt><dd>{bytes(mem.rss)}</dd>
            <dt>Heap used</dt><dd>{bytes(mem.heapUsed)}</dd>
            <dt>Mode</dt><dd>{process.env.NODE_ENV ?? "development"}</dd>
          </dl>
        </div>
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Database</div>
          <dl className="kv">
            <dt>Health</dt><dd>{db.ok ? `ok · ${db.latencyMs} ms` : "unreachable"}</dd>
            <dt>Size</dt><dd>{dbSize?.size ?? "—"}</dd>
            <dt>Events</dt><dd>{counts?.events ?? 0}</dd>
            <dt>Validation runs</dt><dd>{counts?.validations ?? 0}</dd>
            <dt>Jobs</dt><dd>{counts?.jobs ?? 0}</dd>
            <dt>Requests 24h</dt><dd>{counts?.requests_today ?? 0}</dd>
          </dl>
        </div>
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Storage</div>
          <dl className="kv">
            <dt>Component sources</dt><dd>{bytes(storage.bytes)}</dd>
            <dt>Files</dt><dd>{storage.files}</dd>
            <dt>Root</dt><dd className="mono" style={{ fontSize: 11 }}>{process.env.STORAGE_ROOT ?? "./storage"}</dd>
          </dl>
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: 18 }}>
        <div className="panel" style={{ overflowX: "auto" }}>
          <h3>Recent API requests</h3>
          <table className="table" style={{ marginTop: 10 }}>
            <thead><tr><th>Method</th><th>Path</th><th>Status</th><th>ms</th><th>When</th></tr></thead>
            <tbody>
              {requests.map((request, i) => (
                <tr key={i}>
                  <td className="mono">{request.method}</td>
                  <td className="mono" style={{ fontSize: 10.5, maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{request.path}</td>
                  <td className="mono" style={{ color: request.status >= 400 ? "var(--bad)" : "var(--ink-2)" }}>{request.status}</td>
                  <td className="mono">{request.duration_ms}</td>
                  <td className="mono">{relativeTime(request.created_at)}</td>
                </tr>
              ))}
              {requests.length === 0 ? <tr><td colSpan={5} className="dim">No request logged yet.</td></tr> : null}
            </tbody>
          </table>
        </div>

        <div style={{ display: "grid", gap: 18 }}>
          <div className="panel">
            <h3>Recent errors</h3>
            <div className="rows" style={{ marginTop: 10 }}>
              {errors.map((error, i) => (
                <div key={i} className="row" style={{ gridTemplateColumns: "1fr auto auto" }}>
                  <span className="what mono" style={{ fontSize: 11 }}>{error.path}</span>
                  <span className="mono" style={{ color: "var(--bad)", fontSize: 11 }}>{error.status}</span>
                  <span className="when">{relativeTime(error.created_at)}</span>
                </div>
              ))}
              {errors.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>None.</p> : null}
            </div>
          </div>

          <div className="panel">
            <h3>Audit log</h3>
            <div className="rows" style={{ marginTop: 10 }}>
              {audits.map((audit, i) => (
                <div key={i} className="row" style={{ gridTemplateColumns: "1fr auto auto" }}>
                  <span className="what" style={{ fontSize: 12.5 }}>
                    <b>{audit.action}</b> <span className="dim">{audit.actor_type}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 10 }}>{audit.target ?? "—"}</span>
                  <span className="when">{relativeTime(audit.created_at)}</span>
                </div>
              ))}
              {audits.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>No administrative action yet.</p> : null}
            </div>
          </div>
        </div>
      </div>

      <p className="mono dim" style={{ fontSize: 10.5, marginTop: 20 }}>
        measured {longDate(new Date())} · logs are also in journalctl -u aislop
      </p>
    </>
  );
}
