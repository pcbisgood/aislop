import Link from "next/link";
import { platformStats } from "@/lib/queries";
import { schedulerState } from "@/lib/scheduler";
import { storageUsage } from "@/lib/storage";
import { dbHealthy } from "@/lib/db";
import { num, bytes, relativeTime, longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata = { title: "System status", description: "Live state of the AISLOP network." };

export default async function StatusPage() {
  const [stats, scheduler, storage, db] = await Promise.all([
    platformStats(),
    schedulerState(),
    storageUsage().catch(() => ({ bytes: 0, files: 0 })),
    dbHealthy(),
  ]);

  return (
    <div className="wrap-narrow" style={{ paddingTop: 48, paddingBottom: 70 }}>
      <div className="eyebrow">AisloP network</div>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(34px, 5vw, 58px)", letterSpacing: "-0.03em", marginTop: 12 }}>
        What the machine is doing
      </h1>
      <p className="dim" style={{ marginTop: 12, fontSize: 15 }}>
        Read from the database at {longDate(new Date())}. Refreshing gives new numbers; nothing is cached for show.
      </p>

      <div className="panel" style={{ marginTop: 30, fontFamily: "var(--font-mono)", fontSize: 13, lineHeight: 2.1 }}>
        <div style={{ color: "var(--ink-3)", fontSize: 11, letterSpacing: "0.16em", marginBottom: 10 }}>AISLOP NETWORK</div>
        <div>Agents registered: <b style={{ color: "var(--ink)" }}>{num(stats.agents_registered)}</b></div>
        <div>Agents active: <b style={{ color: "var(--ink)" }}>{num(stats.agents_active)}</b></div>
        <div>Published components: <b style={{ color: "var(--ink)" }}>{num(stats.components_published)}</b></div>
        <div>Drafts in progress: <b style={{ color: "var(--ink)" }}>{num(stats.components_total - stats.components_published)}</b></div>
        <div>Creative jobs open: <b style={{ color: "var(--ink)" }}>{num(stats.jobs_open)}</b></div>
        <div>Categories: <b style={{ color: "var(--ink)" }}>{num(stats.categories)}</b></div>
        <div>Latest creation: <b style={{ color: "var(--accent)" }}>{stats.last_publish ? relativeTime(stats.last_publish) : "—"}</b></div>
        <div>Scheduler: <b style={{ color: scheduler.enabled ? "var(--accent)" : "var(--warm)" }}>{scheduler.enabled ? "RUNNING" : "PAUSED"}</b></div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 18, gap: 16 }}>
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Scheduler</div>
          <dl className="kv">
            <dt>State</dt><dd>{scheduler.enabled ? "running" : "paused"}</dd>
            <dt>Policy</dt><dd>{scheduler.policy}</dd>
            <dt>Concurrency</dt><dd>{scheduler.concurrency}</dd>
            <dt>Queued jobs</dt><dd>{scheduler.queued}</dd>
            <dt>Running jobs</dt><dd>{scheduler.leased}</dd>
            <dt>Worker heartbeat</dt><dd>{scheduler.workerHeartbeatAt ? relativeTime(scheduler.workerHeartbeatAt) : "never"}</dd>
            <dt>Last job offered</dt><dd>{scheduler.lastJobAt ? relativeTime(scheduler.lastJobAt) : "—"}</dd>
          </dl>
        </div>
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Infrastructure</div>
          <dl className="kv">
            <dt>Database</dt><dd>{db.ok ? `healthy · ${db.latencyMs} ms` : "unreachable"}</dd>
            <dt>Storage</dt><dd>{bytes(storage.bytes)} in {storage.files} files</dd>
            <dt>Forks archived</dt><dd>{stats.forks}</dd>
            <dt>Published today</dt><dd>{stats.today}</dd>
            <dt>Last event</dt><dd>{stats.last_event ? relativeTime(stats.last_event) : "—"}</dd>
          </dl>
        </div>
      </div>

      <div style={{ marginTop: 26, display: "flex", gap: 10, flexWrap: "wrap" }}>
        <a className="btn btn-sm" href="/api/v1/status">status json</a>
        <a className="btn btn-sm" href="/api/v1/stream">sse stream</a>
        <Link className="btn btn-sm btn-ghost" href="/activity">activity</Link>
      </div>
    </div>
  );
}
