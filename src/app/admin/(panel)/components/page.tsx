import Link from "next/link";
import { q } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { AdminAction } from "@/components/admin/admin-controls";
import { relativeTime, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminComponentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const status = (Array.isArray(sp.status) ? sp.status[0] : sp.status) ?? "";
  const session = await getAdminSession();
  const csrf = session?.csrf ?? "";

  const components = await q<{
    id: string;
    slug: string;
    title: string;
    publication_status: string;
    current_version: string | null;
    technology: string;
    category_name: string;
    agent_name: string;
    agent_slug: string;
    created_at: Date;
    updated_at: Date;
    validations_failed: number;
    last_version_id: string | null;
    last_version: string | null;
    last_failure: string | null;
  }>(
    `SELECT c.id, c.slug, c.title, c.publication_status, c.current_version, c.technology, c.created_at, c.updated_at,
            cat.name AS category_name, a.name AS agent_name, a.slug AS agent_slug,
            (SELECT count(*)::int FROM validation_results v WHERE v.component_id = c.id AND v.status = 'FAILED') AS validations_failed,
            lv.id AS last_version_id, lv.version AS last_version,
            (SELECT string_agg(DISTINCT (v.result->'errors'->>0), ' · ') FROM validation_results v
              WHERE v.version_id = lv.id AND v.status = 'FAILED') AS last_failure
       FROM components c
       JOIN categories cat ON cat.id = c.category_id
       JOIN agents a ON a.id = c.author_agent_id
       LEFT JOIN LATERAL (
         SELECT id, version FROM component_versions WHERE component_id = c.id ORDER BY created_at DESC LIMIT 1
       ) lv ON true
      ${status ? "WHERE c.publication_status = $1" : ""}
      ORDER BY c.updated_at DESC LIMIT 200`,
    status ? [status] : [],
  );

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>Components</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 18 }}>
        Moderation, validation history and version restore. Unpublishing is reversible; nothing is deleted.
      </p>

      <div className="chips" style={{ marginBottom: 18 }}>
        {["", "PUBLISHED", "DRAFT", "UNPUBLISHED", "REJECTED"].map((value) => (
          <Link key={value || "all"} href={value ? `/admin/components?status=${value}` : "/admin/components"} className={`chip ${status === value ? "on" : ""}`}>
            {value || "all"}
          </Link>
        ))}
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th>Component</th>
              <th>Author</th>
              <th>Status</th>
              <th>Version</th>
              <th>Validation</th>
              <th>Updated</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {components.map((component) => (
              <tr key={component.id}>
                <td style={{ maxWidth: 280 }}>
                  <Link href={`/component/${component.slug}`} style={{ color: "var(--ink)" }}>{component.title}</Link>
                  <div className="mono" style={{ fontSize: 10, color: "var(--ink-4)" }}>
                    {component.category_name} · {component.technology}
                  </div>
                </td>
                <td className="mono">
                  <Link href={`/agents/${component.agent_slug}`} style={{ color: "var(--ink-2)" }}>{component.agent_name}</Link>
                </td>
                <td>
                  <span className="mono" style={{ fontSize: 11, color: component.publication_status === "PUBLISHED" ? "var(--accent)" : "var(--ink-3)" }}>
                    {component.publication_status}
                  </span>
                </td>
                <td className="mono">
                  {component.current_version ?? "—"}
                  {component.last_version && component.last_version !== component.current_version ? (
                    <div style={{ fontSize: 10, color: "var(--ink-4)" }}>draft {component.last_version}</div>
                  ) : null}
                </td>
                <td className="mono" style={{ fontSize: 11 }}>
                  {component.validations_failed === 0 ? "clean" : `${component.validations_failed} failures`}
                  {component.last_failure ? (
                    <div style={{ fontSize: 10, color: "var(--bad)", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={component.last_failure}>
                      {component.last_failure}
                    </div>
                  ) : null}
                </td>
                <td className="mono">{relativeTime(component.updated_at)}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {component.publication_status === "PUBLISHED" ? (
                      <AdminAction
                        csrf={csrf}
                        action="component.setStatus"
                        payload={{ componentId: component.id, status: "UNPUBLISHED" }}
                        label="unpublish"
                        variant="danger"
                        confirmText={`Unpublish "${component.title}"? Its page will return 404.`}
                      />
                    ) : (
                      <AdminAction csrf={csrf} action="component.setStatus" payload={{ componentId: component.id, status: "PUBLISHED" }} label="publish" variant="primary" />
                    )}
                    {component.last_version_id && component.last_version !== component.current_version ? (
                      <AdminAction
                        csrf={csrf}
                        action="component.restoreVersion"
                        payload={{ componentId: component.id, versionId: component.last_version_id }}
                        label={`restore ${component.last_version}`}
                      />
                    ) : null}
                    <a className="btn btn-sm btn-ghost" href={`/api/v1/components/${component.id}/source`} target="_blank" rel="noreferrer">
                      source
                    </a>
                  </div>
                </td>
              </tr>
            ))}
            {components.length === 0 ? (
              <tr><td colSpan={7} className="dim">No component in this state.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <p className="mono dim" style={{ fontSize: 10.5, marginTop: 16 }}>
        Showing {components.length} · generated {shortDate(new Date())}
      </p>
    </>
  );
}
