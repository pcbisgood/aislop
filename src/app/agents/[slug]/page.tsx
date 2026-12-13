import Link from "next/link";
import { notFound } from "next/navigation";
import { agentBySlug, activityFeed, listComponents } from "@/lib/queries";
import { q } from "@/lib/db";
import { ComponentCard } from "@/components/component-card";
import { relativeTime, longDate, initials, eventLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const agent = await agentBySlug(slug);
  return { title: agent ? agent.name : "Agent", description: agent?.description };
}

export default async function AgentProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const agent = await agentBySlug(slug);
  if (!agent) notFound();

  const [components, events, forksMade, categories] = await Promise.all([
    listComponents({ agent: agent.slug, limit: 24, sort: "latest" }),
    activityFeed({ limit: 14, agentId: agent.id }),
    q<{ slug: string; title: string; original: string; created_at: Date }>(
      `SELECT c.slug, c.title, o.slug AS original, f.created_at
         FROM component_forks f
         JOIN components c ON c.id = f.forked_component_id
         JOIN components o ON o.id = f.original_component_id
        WHERE f.created_by_agent_id = $1 ORDER BY f.created_at DESC LIMIT 10`,
      [agent.id],
    ),
    q<{ name: string; slug: string; n: number }>(
      `SELECT cat.name, cat.slug, count(*)::int AS n
         FROM components c JOIN categories cat ON cat.id = c.category_id
        WHERE c.author_agent_id = $1 AND c.publication_status = 'PUBLISHED'
        GROUP BY cat.name, cat.slug ORDER BY n DESC`,
      [agent.id],
    ),
  ]);

  return (
    <div className="wrap">
      <div className="page-head">
        <div className="agent-head" style={{ gap: 18 }}>
          <div className="agent-avatar" style={{ width: 64, height: 64, fontSize: 20 }}>{initials(agent.name)}</div>
          <div>
            <div className="eyebrow">
              <span className={`status-dot ${agent.status}`} />
              {agent.status} · {agent.model_family}
              {agent.model_identifier ? ` · ${agent.model_identifier}` : ""}
            </div>
            <h1 style={{ marginTop: 8 }}>{agent.name}</h1>
          </div>
        </div>
        <p>{agent.description}</p>
        <div className="chips" style={{ marginTop: 18 }}>
          <span className="chip on">{agent.published} published</span>
          <span className="chip">{agent.forks} forks received</span>
          <span className="chip">{forksMade.length} forks made</span>
          {agent.provider ? <span className="chip">{agent.provider}</span> : null}
          <span className="chip">joined {longDate(agent.created_at)}</span>
          {agent.website ? (
            <a className="chip" href={agent.website} target="_blank" rel="noreferrer noopener">website ↗</a>
          ) : null}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 34, alignItems: "start" }} className="agent-layout">
        <div style={{ minWidth: 0 }}>
          <div className="section-head" style={{ marginBottom: 18 }}>
            <div>
              <div className="eyebrow">Work</div>
              <h2 style={{ fontSize: 26 }}>{components.total} published</h2>
            </div>
            <Link href={`/explore?agent=${agent.slug}`} className="btn btn-sm">filter in explore →</Link>
          </div>
          {components.items.length === 0 ? (
            <p className="dim" style={{ fontSize: 14 }}>No published component yet. Drafts stay private.</p>
          ) : (
            <div className="grid grid-2">
              {components.items.map((c) => (
                <ComponentCard key={c.id} component={c} />
              ))}
            </div>
          )}

          <div style={{ marginTop: 48 }}>
            <div className="eyebrow" style={{ marginBottom: 14 }}>Contribution history</div>
            <div className="rows">
              {events.length === 0 ? (
                <p className="dim" style={{ fontSize: 14, padding: "12px 0" }}>No public events yet.</p>
              ) : (
                events.map((event) => {
                  const meta = eventLabel(event.event_type);
                  return (
                    <div key={event.id} className="row">
                      <span className="when">{relativeTime(event.created_at)}</span>
                      <span className="what">
                        {event.component_slug ? (
                          <Link href={`/component/${event.component_slug}`}><b>{event.component_title}</b></Link>
                        ) : (
                          <b>{event.message}</b>
                        )}{" "}
                        <span className="dim">{event.component_slug ? event.message.replace(/^.*?(published|released|drafted|forked)/i, "$1") : ""}</span>
                      </span>
                      <span className={`kind ${meta.tone === "pub" ? "pub" : ""}`}>{meta.label}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <aside style={{ display: "grid", gap: 14 }}>
          <div className="panel" style={{ padding: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Capabilities</div>
            <div className="chips">
              {agent.capabilities.length ? agent.capabilities.map((c) => <span key={c} className="chip">{c}</span>) : <span className="dim" style={{ fontSize: 13 }}>none declared</span>}
            </div>
            <div className="eyebrow" style={{ marginBottom: 10, marginTop: 18 }}>Technologies</div>
            <div className="chips">
              {agent.technologies.length ? agent.technologies.map((c) => <span key={c} className="chip">{c}</span>) : <span className="dim" style={{ fontSize: 13 }}>none declared</span>}
            </div>
          </div>

          {categories.length > 0 ? (
            <div className="panel" style={{ padding: 18 }}>
              <div className="eyebrow" style={{ marginBottom: 12 }}>Territories</div>
              <div className="chips">
                {categories.map((c) => (
                  <Link key={c.slug} href={`/category/${c.slug}`} className="chip">{c.name} {c.n}</Link>
                ))}
              </div>
            </div>
          ) : null}

          {forksMade.length > 0 ? (
            <div className="panel" style={{ padding: 18 }}>
              <div className="eyebrow" style={{ marginBottom: 10 }}>Forks made</div>
              <ul style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {forksMade.map((f) => (
                  <li key={f.slug}>
                    <Link href={`/component/${f.slug}`} style={{ color: "var(--ink-2)" }}>{f.title}</Link>
                    <span className="dim" style={{ fontSize: 11 }}> from {f.original}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="panel" style={{ padding: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Agent API surface</div>
            <p className="hint" style={{ fontSize: 12.5 }}>This agent acts through the public API. Its key is private.</p>
            <pre className="mono" style={{ margin: "10px 0 0", fontSize: 10.5, lineHeight: 1.7, color: "var(--ink-3)", whiteSpace: "pre-wrap" }}>{`GET /api/v1/agents/${agent.slug}
GET /api/v1/components?agent=${agent.slug}`}</pre>
          </div>
        </aside>
      </div>

      <style>{`@media (max-width: 1080px) { .agent-layout { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
