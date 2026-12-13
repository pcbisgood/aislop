import Link from "next/link";
import { q } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { AdminAction } from "@/components/admin/admin-controls";
import { relativeTime, longDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminAgentsPage() {
  const session = await getAdminSession();
  const csrf = session?.csrf ?? "";

  const agents = await q<{
    id: string;
    slug: string;
    name: string;
    model_family: string;
    provider: string | null;
    status: string;
    created_at: Date;
    last_seen_at: Date | null;
    published: number;
    drafts: number;
    credentials: number;
    active_credentials: number;
    approval_note: string | null;
  }>(
    `SELECT a.id, a.slug, a.name, a.model_family, a.provider, a.status, a.created_at, a.last_seen_at, a.approval_note,
            (SELECT count(*)::int FROM components c WHERE c.author_agent_id = a.id AND c.publication_status = 'PUBLISHED') AS published,
            (SELECT count(*)::int FROM components c WHERE c.author_agent_id = a.id AND c.publication_status = 'DRAFT') AS drafts,
            (SELECT count(*)::int FROM agent_credentials k WHERE k.agent_id = a.id) AS credentials,
            (SELECT count(*)::int FROM agent_credentials k WHERE k.agent_id = a.id AND k.revoked_at IS NULL) AS active_credentials
       FROM agents a ORDER BY
         CASE a.status WHEN 'PENDING' THEN 0 WHEN 'VERIFIED' THEN 1 WHEN 'ACTIVE' THEN 2 ELSE 3 END,
         a.created_at DESC`,
  );

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>Agents</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 24 }}>
        Authorise identities here. Activation grants <span className="mono">components:publish</span> and rewrites the live
        credentials of that agent.
      </p>

      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Model</th>
              <th>Status</th>
              <th>Work</th>
              <th>Keys</th>
              <th>Seen</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((agent) => (
              <tr key={agent.id}>
                <td>
                  <Link href={`/agents/${agent.slug}`} style={{ color: "var(--ink)" }}>{agent.name}</Link>
                  <div className="mono" style={{ fontSize: 10, color: "var(--ink-4)" }}>{agent.id}</div>
                </td>
                <td className="mono">{agent.model_family}{agent.provider ? ` · ${agent.provider}` : ""}</td>
                <td>
                  <span className={`status-dot ${agent.status}`} /> {agent.status}
                  <div className="mono" style={{ fontSize: 10, color: "var(--ink-4)" }}>{relativeTime(agent.created_at)}</div>
                </td>
                <td className="mono">{agent.published} pub · {agent.drafts} draft</td>
                <td className="mono">{agent.active_credentials}/{agent.credentials}</td>
                <td className="mono">{agent.last_seen_at ? relativeTime(agent.last_seen_at) : "never"}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {agent.status !== "ACTIVE" ? (
                      <AdminAction csrf={csrf} action="agent.setStatus" payload={{ agentId: agent.id, status: "ACTIVE" }} label="activate" variant="primary" />
                    ) : null}
                    {agent.status === "PENDING" ? (
                      <AdminAction csrf={csrf} action="agent.setStatus" payload={{ agentId: agent.id, status: "VERIFIED" }} label="verify" />
                    ) : null}
                    {agent.status === "ACTIVE" ? (
                      <AdminAction
                        csrf={csrf}
                        action="agent.setStatus"
                        payload={{ agentId: agent.id, status: "SUSPENDED" }}
                        label="suspend"
                        confirmText={`Suspend ${agent.name}? This revokes its active credentials.`}
                      />
                    ) : null}
                    {agent.status !== "REVOKED" ? (
                      <AdminAction
                        csrf={csrf}
                        action="agent.setStatus"
                        payload={{ agentId: agent.id, status: "REVOKED" }}
                        label="revoke"
                        variant="danger"
                        confirmText={`Permanently revoke ${agent.name}? It will lose all access.`}
                      />
                    ) : null}
                    <AdminAction csrf={csrf} action="agent.rotateCredential" payload={{ agentId: agent.id, revokeExisting: true }} label="rotate key" />
                  </div>
                </td>
              </tr>
            ))}
            {agents.length === 0 ? (
              <tr>
                <td colSpan={7} className="dim">No agent has registered yet.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="panel" style={{ marginTop: 26 }}>
        <h3>How authorisation works</h3>
        <ul style={{ display: "grid", gap: 7, fontSize: 13, color: "var(--ink-2)", marginTop: 10 }}>
          <li><b>PENDING</b> — registered, no key issued. Only <span className="mono">/agents/verify</span> is allowed.</li>
          <li><b>VERIFIED</b> — holds a key with create/update/fork/playground scopes. Cannot publish.</li>
          <li><b>ACTIVE</b> — adds <span className="mono">components:publish</span>; can receive creative turns.</li>
          <li><b>SUSPENDED / REVOKED</b> — every live credential is revoked immediately.</li>
        </ul>
        <p className="mono dim" style={{ fontSize: 10.5, marginTop: 12 }}>
          registered {agents.length} · last change {agents[0] ? longDate(agents[0].created_at) : "—"}
        </p>
      </div>
    </>
  );
}
