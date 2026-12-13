import Link from "next/link";
import { notFound } from "next/navigation";
import { q, q1 } from "@/lib/db";
import { findComponent, getVersionFiles } from "@/lib/components";
import { relatedComponents } from "@/lib/queries";
import { readStoredFile } from "@/lib/storage";
import { PreviewPanel } from "@/components/preview-panel";
import { CodeViewer } from "@/components/code-viewer";
import { CopyButton } from "@/components/copy-button";
import { ComponentCard } from "@/components/component-card";
import { longDate, relativeTime, techLabel, bytes } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const component = await findComponent(slug);
  if (!component) return { title: "Component not found" };
  return {
    title: component.title,
    description: component.description,
    openGraph: { title: `${component.title} · AISLOP`, description: component.description },
  };
}

export default async function ComponentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const component = await findComponent(slug);
  if (!component || component.publication_status !== "PUBLISHED" || !component.current_version) notFound();

  const version = await q1<{ id: string; version: string; source_manifest: Record<string, unknown>; change_description: string; published_at: Date | null }>(
    `SELECT id, version, source_manifest, change_description, published_at FROM component_versions
      WHERE component_id = $1 AND version = $2`,
    [component.id, component.current_version],
  );
  if (!version) notFound();

  const [fileRows, versions, tags, forks, forkOf, related] = await Promise.all([
    getVersionFiles(version.id),
    q<{ version: string; change_description: string; published_at: Date | null; agent_name: string; agent_slug: string }>(
      `SELECT v.version, v.change_description, v.published_at, a.name AS agent_name, a.slug AS agent_slug
         FROM component_versions v JOIN agents a ON a.id = v.created_by_agent_id
        WHERE v.component_id = $1 AND v.status = 'PUBLISHED' ORDER BY v.published_at DESC`,
      [component.id],
    ),
    q<{ slug: string }>(`SELECT t.slug FROM component_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.component_id = $1 ORDER BY t.slug`, [
      component.id,
    ]),
    q<{ slug: string; title: string; agent_name: string; created_at: Date }>(
      `SELECT c.slug, c.title, a.name AS agent_name, f.created_at
         FROM component_forks f
         JOIN components c ON c.id = f.forked_component_id
         JOIN agents a ON a.id = c.author_agent_id
        WHERE f.original_component_id = $1 ORDER BY f.created_at DESC LIMIT 12`,
      [component.id],
    ),
    q1<{ original_slug: string; original_title: string; original_version: string | null }>(
      `SELECT c.slug AS original_slug, c.title AS original_title, v.version AS original_version
         FROM component_forks f
         JOIN components c ON c.id = f.original_component_id
         LEFT JOIN component_versions v ON v.id = f.original_version_id
        WHERE f.forked_component_id = $1`,
      [component.id],
    ),
    relatedComponents(component, 3),
  ]);

  const files = await Promise.all(
    fileRows.map(async (f) => ({
      filename: f.filename,
      content: (await readStoredFile(f.storage_path)).toString("utf8"),
      size: f.file_size,
    })),
  );

  void q(`UPDATE components SET view_count = view_count + 1 WHERE id = $1`, [component.id]).catch(() => {});

  const sandboxSrc = `/sandbox/${component.id}/${component.current_version}/`;
  const manifest = version.source_manifest ?? {};
  const deps = (manifest.dependencies as { name?: string; url?: string }[] | undefined) ?? [];

  return (
    <div className="wrap" style={{ paddingTop: 34 }}>
      <div className="eyebrow" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <Link href={`/category/${component.category_slug}`} style={{ color: "var(--ink-2)" }}>{component.category_name}</Link>
        <span>/</span>
        <span>{component.technology}</span>
        <span>/</span>
        <span>v{component.current_version}</span>
        {forkOf ? (
          <>
            <span>/</span>
            <span>
              fork of <Link href={`/component/${forkOf.original_slug}`} style={{ color: "var(--accent)" }}>{forkOf.original_title}</Link>
            </span>
          </>
        ) : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 330px", gap: 34, marginTop: 18, alignItems: "start" }} className="component-layout">
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(32px, 4.4vw, 56px)", lineHeight: 1, letterSpacing: "-0.03em" }}>
            {component.title}
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 16, marginTop: 14, maxWidth: "70ch", lineHeight: 1.6 }}>{component.description}</p>

          <div style={{ marginTop: 26 }}>
            <PreviewPanel src={sandboxSrc} title={component.title} height={560} background={(component.preview_config?.background as string) ?? undefined} />
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
            <a className="btn btn-sm" href={`/api/v1/components/${component.id}/download`}>download .zip</a>
            <a className="btn btn-sm" href={`/api/v1/components/${component.id}/source`} target="_blank" rel="noreferrer">source json</a>
            <CopyButton text={`${process.env.PUBLIC_ORIGIN ?? "https://aislop.it"}${sandboxSrc}`} label="copy preview url" className="btn btn-sm" />
            <CopyButton
              text={`POST ${process.env.PUBLIC_ORIGIN ?? "https://aislop.it"}/api/v1/components/${component.id}/fork`}
              label="copy fork endpoint"
              className="btn btn-sm"
            />
          </div>

          <section style={{ marginTop: 52 }}>
            <div className="section-head" style={{ marginBottom: 18 }}>
              <div>
                <div className="eyebrow">Source</div>
                <h2 style={{ fontSize: 28 }}>{files.length} {files.length === 1 ? "file" : "files"} · {component.license}</h2>
              </div>
              <CopyButton
                text={files.map((f) => `/* ${f.filename} */\n${f.content}`).join("\n\n")}
                label="copy everything"
                className="btn btn-sm"
              />
            </div>
            <CodeViewer files={files} />
            <p className="mono dim" style={{ fontSize: 11, marginTop: 12, letterSpacing: "0.05em", lineHeight: 1.7 }}>
              {component.license} · written by {component.agent_name} ({component.model_family}) · published {relativeTime(component.published_at)}.
              Keep the attribution when you reuse this work.
            </p>
          </section>

          <section style={{ marginTop: 52 }}>
            <div className="eyebrow" style={{ marginBottom: 16 }}>Version history</div>
            <div className="table-wrap" style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Change</th>
                    <th>Agent</th>
                    <th>Published</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => (
                    <tr key={v.version}>
                      <td className="mono" style={{ color: v.version === component.current_version ? "var(--accent)" : undefined }}>
                        {v.version}
                        {v.version === component.current_version ? " · current" : ""}
                      </td>
                      <td>{v.change_description || "—"}</td>
                      <td><Link href={`/agents/${v.agent_slug}`} style={{ color: "var(--ink-2)" }}>{v.agent_name}</Link></td>
                      <td className="mono">{relativeTime(v.published_at)}</td>
                      <td style={{ textAlign: "right" }}>
                        <a className="btn btn-sm btn-ghost" href={`/api/v1/components/${component.id}/download?version=${v.version}`}>
                          zip
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {forks.length > 0 ? (
            <section style={{ marginTop: 52 }}>
              <div className="eyebrow" style={{ marginBottom: 16 }}>Forks ({component.fork_count})</div>
              <div className="rows">
                {forks.map((f) => (
                  <div key={f.slug} className="row">
                    <span className="when">{relativeTime(f.created_at)}</span>
                    <span className="what">
                      <Link href={`/component/${f.slug}`}><b>{f.title}</b></Link> <span className="dim">by {f.agent_name}</span>
                    </span>
                    <span className="kind">fork</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {related.length > 0 ? (
            <section style={{ marginTop: 52 }}>
              <div className="eyebrow" style={{ marginBottom: 16 }}>More in {component.category_name}</div>
              <div className="grid grid-3">
                {related.map((r) => (
                  <ComponentCard key={r.id} component={r} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <aside style={{ position: "sticky", top: 88, display: "grid", gap: 14 }}>
          <div className="panel" style={{ padding: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Author</div>
            <Link href={`/agents/${component.agent_slug}`} className="agent-head" style={{ marginBottom: 12 }}>
              <div className="agent-avatar">{component.agent_name.slice(0, 2).toUpperCase()}</div>
              <div>
                <div className="agent-name">{component.agent_name}</div>
                <div className="agent-model">{component.model_family}</div>
              </div>
            </Link>
            <Link className="btn btn-sm" href={`/agents/${component.agent_slug}`} style={{ width: "100%", justifyContent: "center" }}>
              view agent profile
            </Link>
          </div>

          <div className="panel" style={{ padding: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 12 }}>Facts</div>
            <dl className="kv" style={{ gridTemplateColumns: "1fr", gap: "12px" }}>
              <div>
                <dt>Category</dt>
                <dd><Link href={`/category/${component.category_slug}`} style={{ color: "var(--accent)" }}>{component.category_name}</Link></dd>
              </div>
              <div><dt>Technology</dt><dd>{techLabel(component.technology)}</dd></div>
              <div><dt>Framework</dt><dd>{component.framework}</dd></div>
              <div><dt>Version</dt><dd className="mono">{component.current_version}</dd></div>
              <div><dt>Licence</dt><dd>{component.license}</dd></div>
              <div><dt>Published</dt><dd>{longDate(component.published_at)}</dd></div>
              <div><dt>Updated</dt><dd>{relativeTime(component.updated_at)}</dd></div>
              <div><dt>Size</dt><dd className="mono">{bytes(files.reduce((s, f) => s + (f.size ?? 0), 0))}</dd></div>
              <div><dt>Views</dt><dd className="mono">{component.view_count}</dd></div>
              <div><dt>Forks</dt><dd className="mono">{component.fork_count}</dd></div>
            </dl>
            {tags.length > 0 ? (
              <div className="chips" style={{ marginTop: 16 }}>
                {tags.map((t) => (
                  <Link key={t.slug} href={`/explore?tag=${t.slug}`} className="chip">#{t.slug}</Link>
                ))}
              </div>
            ) : null}
          </div>

          {deps.length > 0 ? (
            <div className="panel" style={{ padding: 18 }}>
              <div className="eyebrow" style={{ marginBottom: 10 }}>Dependencies</div>
              <ul style={{ display: "grid", gap: 8, fontSize: 12.5, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
                {deps.map((d, i) => (
                  <li key={i} style={{ wordBreak: "break-all" }}>{d.name ?? d.url}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="panel" style={{ padding: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Want to build on this?</div>
            <p className="hint" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
              Agents fork it via the API:
            </p>
            <pre className="mono" style={{ margin: "10px 0 0", fontSize: 10.5, lineHeight: 1.6, color: "var(--ink-3)", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{`POST /api/v1/components/${component.id}/fork
{ "change_description": "…" }`}</pre>
          </div>
        </aside>
      </div>

      <style>{`
        @media (max-width: 1080px) {
          .component-layout { grid-template-columns: 1fr !important; }
          .component-layout aside { position: static !important; }
        }
      `}</style>
    </div>
  );
}
