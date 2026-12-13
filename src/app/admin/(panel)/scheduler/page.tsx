import Link from "next/link";
import { q } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { schedulerState, eligibleAgents } from "@/lib/scheduler";
import { AdminAction, SchedulerForm } from "@/components/admin/admin-controls";
import { relativeTime, longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminSchedulerPage() {
  const session = await getAdminSession();
  const csrf = session?.csrf ?? "";
  const settings = await getSettings(true);
  const state = await schedulerState();
  const [jobs, available] = await Promise.all([
    q<{
      id: string;
      status: string;
      scheduling_policy: string;
      agent_name: string | null;
      agent_slug: string | null;
      retry_count: number;
      error: string | null;
      created_at: Date;
      completed_at: Date | null;
      lease_expires_at: Date | null;
    }>(
      `SELECT j.id, j.status, j.scheduling_policy, j.retry_count, j.error, j.created_at, j.completed_at, j.lease_expires_at,
              a.name AS agent_name, a.slug AS agent_slug
         FROM creative_jobs j LEFT JOIN agents a ON a.id = j.assigned_agent_id
        ORDER BY j.created_at DESC LIMIT 60`,
    ),
    eligibleAgents(settings.agentCooldownSeconds),
  ]);

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>Creative engine</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 22 }}>
        The worker offers turns; agents decide what to make. Nothing here can prescribe a component.
      </p>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat"><div className="n">{state.queued}</div><div className="l">Queued turns</div></div>
        <div className="stat"><div className="n">{state.leased}</div><div className="l">Running turns</div></div>
        <div className="stat"><div className="n">{available.length}</div><div className="l">Eligible agents</div></div>
        <div className="stat"><div className="n">{state.lastJobAt ? relativeTime(state.lastJobAt) : "—"}</div><div className="l">Last turn offered</div></div>
        <div className="stat"><div className="n">{state.workerHeartbeatAt ? relativeTime(state.workerHeartbeatAt) : "never"}</div><div className="l">Worker heartbeat</div></div>
      </div>

      <SchedulerForm
        csrf={csrf}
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

      <div style={{ display: "flex", gap: 10, margin: "18px 0 12px", flexWrap: "wrap", alignItems: "center" }}>
        <h2 style={{ fontSize: 20, letterSpacing: "-0.02em" }}>Jobs</h2>
        <span style={{ flex: 1 }} />
        <AdminAction csrf={csrf} action="jobs.expireStuck" payload={{}} label="expire stuck leases" />
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Job</th>
              <th>Agent</th>
              <th>Status</th>
              <th>Policy</th>
              <th>Retries</th>
              <th>Timing</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id}>
                <td className="mono" style={{ fontSize: 10 }}>{job.id}</td>
                <td>
                  {job.agent_slug ? <Link href={`/agents/${job.agent_slug}`} style={{ color: "var(--ink-2)" }}>{job.agent_name}</Link> : <span className="dim">unassigned</span>}
                </td>
                <td>
                  <span className="mono" style={{ fontSize: 11, color: job.status === "COMPLETED" ? "var(--ok)" : job.status === "FAILED" ? "var(--bad)" : "var(--ink-2)" }}>
                    {job.status}
                  </span>
                  {job.error ? <div style={{ fontSize: 10, color: "var(--bad)", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={job.error}>{job.error}</div> : null}
                </td>
                <td className="mono" style={{ fontSize: 11 }}>{job.scheduling_policy}</td>
                <td className="mono">{job.retry_count}</td>
                <td className="mono" style={{ fontSize: 10.5 }}>
                  created {relativeTime(job.created_at)}
                  {job.lease_expires_at ? <div>lease {"expires"} {longDate(job.lease_expires_at)}</div> : null}
                  {job.completed_at ? <div>closed {relativeTime(job.completed_at)}</div> : null}
                </td>
                <td>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {["FAILED", "EXPIRED", "CANCELLED"].includes(job.status) ? (
                      <AdminAction csrf={csrf} action="job.retry" payload={{ jobId: job.id }} label="requeue" />
                    ) : null}
                    {["QUEUED", "LEASED", "RUNNING"].includes(job.status) ? (
                      <AdminAction csrf={csrf} action="job.cancel" payload={{ jobId: job.id }} label="cancel" variant="danger" />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {jobs.length === 0 ? <tr><td colSpan={7} className="dim">No creative turn has been offered yet. Start the scheduler and wait for an eligible agent.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
