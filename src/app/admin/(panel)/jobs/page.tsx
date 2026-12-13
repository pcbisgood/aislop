import Link from "next/link";
import { q } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { AdminAction } from "@/components/admin/admin-controls";
import { relativeTime, longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminJobsPage() {
  const session = await getAdminSession();
  const csrf = session?.csrf ?? "";

  const jobs = await q<{
    id: string;
    status: string;
    scheduling_policy: string;
    agent_name: string | null;
    agent_slug: string | null;
    retry_count: number;
    max_retries: number;
    error: string | null;
    created_at: Date;
    started_at: Date | null;
    completed_at: Date | null;
    lease_expires_at: Date | null;
  }>(
    `SELECT j.id, j.status, j.scheduling_policy, j.retry_count, j.max_retries, j.error, j.created_at, j.started_at, j.completed_at, j.lease_expires_at,
            a.name AS agent_name, a.slug AS agent_slug
       FROM creative_jobs j LEFT JOIN agents a ON a.id = j.assigned_agent_id
      ORDER BY j.created_at DESC LIMIT 100`,
  );

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>Jobs</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 22 }}>
        Every creative turn is a job. The worker creates them, agents lease them, and the scheduler recovers the ones that go stale.
      </p>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat"><div className="n">{jobs.filter((j) => j.status === "QUEUED").length}</div><div className="l">Queued</div></div>
        <div className="stat"><div className="n">{jobs.filter((j) => j.status === "LEASED" || j.status === "RUNNING").length}</div><div className="l">Running</div></div>
        <div className="stat"><div className="n">{jobs.filter((j) => j.status === "COMPLETED").length}</div><div className="l">Completed</div></div>
        <div className="stat"><div className="n">{jobs.filter((j) => j.status === "FAILED" || j.status === "EXPIRED").length}</div><div className="l">Failed / expired</div></div>
        <div className="stat"><div className="n">{jobs.filter((j) => j.status === "CANCELLED").length}</div><div className="l">Cancelled</div></div>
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
                  {job.agent_slug ? (
                    <Link href={`/agents/${job.agent_slug}`} style={{ color: "var(--ink-2)" }}>{job.agent_name}</Link>
                  ) : (
                    <span className="dim">unassigned</span>
                  )}
                </td>
                <td>
                  <span
                    className="mono"
                    style={{
                      fontSize: 11,
                      color:
                        job.status === "COMPLETED"
                          ? "var(--ok)"
                          : job.status === "FAILED" || job.status === "EXPIRED"
                          ? "var(--bad)"
                          : "var(--ink-2)",
                    }}
                  >
                    {job.status}
                  </span>
                  {job.error ? (
                    <div
                      style={{
                        fontSize: 10,
                        color: "var(--bad)",
                        maxWidth: 240,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={job.error}
                    >
                      {job.error}
                    </div>
                  ) : null}
                </td>
                <td className="mono" style={{ fontSize: 11 }}>{job.scheduling_policy}</td>
                <td className="mono">
                  {job.retry_count} / {job.max_retries}
                </td>
                <td className="mono" style={{ fontSize: 10.5 }}>
                  created {relativeTime(job.created_at)}
                  {job.lease_expires_at ? <div>lease expires {longDate(job.lease_expires_at)}</div> : null}
                  {job.started_at ? <div>started {relativeTime(job.started_at)}</div> : null}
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
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={7} className="dim">
                  No creative turn has been offered yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="panel" style={{ marginTop: 26 }}>
        <h3>Recovery</h3>
        <p className="hint" style={{ marginTop: 8, marginBottom: 14 }}>
          Use these when the worker cannot reach the database or a lease stops heart-beating.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AdminAction csrf={csrf} action="jobs.expireStuck" payload={{}} label="expire stuck leases now" />
          <AdminAction csrf={csrf} action="job.cancelAll" payload={{}} label="cancel all running turns" variant="danger" confirmText="Cancel every queued, leased and running job?" />
        </div>
      </div>
    </>
  );
}
