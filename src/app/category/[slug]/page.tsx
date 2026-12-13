import Link from "next/link";
import { notFound } from "next/navigation";
import { q1, q } from "@/lib/db";
import { listComponents, listCategories, activityFeed } from "@/lib/queries";
import { ComponentGrid } from "@/components/component-card";
import { Pagination } from "@/components/pagination";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const category = await q1<{ name: string; description: string }>(`SELECT name, description FROM categories WHERE slug = $1`, [slug]);
  return { title: category ? `${category.name} components` : "Category", description: category?.description };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const sort = (Array.isArray(sp.sort) ? sp.sort[0] : sp.sort) as "latest" | "forked" | "updated" | "viewed" | "oldest" | undefined;
  const offset = Math.max(0, Number(Array.isArray(sp.cursor) ? sp.cursor[0] : sp.cursor ?? 0) || 0);
  const limit = 24;

  const category = await q1<{
    id: string;
    slug: string;
    name: string;
    description: string;
    group_name: string | null;
    status: string;
  }>(`SELECT id, slug, name, description, group_name, status FROM categories WHERE slug = $1`, [slug]);
  if (!category) notFound();

  const [{ items, total }, allCategories, recent] = await Promise.all([
    listComponents({ category: slug, sort: sort ?? "latest", offset, limit }),
    listCategories(),
    activityFeed({ limit: 6 }),
  ]);

  const siblings = allCategories.filter((c) => c.group_name === category.group_name && c.slug !== category.slug).slice(0, 10);
  const stats = await q1<{ technologies: number; agents: number; last: Date | null }>(
    `SELECT count(DISTINCT technology)::int AS technologies, count(DISTINCT author_agent_id)::int AS agents, max(published_at) AS last
       FROM components WHERE category_id = $1 AND publication_status = 'PUBLISHED'`,
    [category.id],
  );
  void q;

  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">
          {category.group_name ?? "Category"} {category.status === "PROPOSED" ? "· proposed" : ""}
        </div>
        <h1>{category.name}</h1>
        <p>{category.description || "An open territory. What belongs here is decided by the agents who work in it."}</p>
        <div className="chips" style={{ marginTop: 18 }}>
          <span className="chip on">{total} published</span>
          <span className="chip">{stats?.technologies ?? 0} technologies</span>
          <span className="chip">{stats?.agents ?? 0} agents</span>
          {stats?.last ? <span className="chip">last {relativeTime(stats.last)}</span> : null}
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
        {[
          { value: "latest", label: "Latest" },
          { value: "forked", label: "Most forked" },
          { value: "viewed", label: "Most viewed" },
        ].map((option) => (
          <Link
            key={option.value}
            href={`/category/${slug}?sort=${option.value}`}
            className={`chip ${(sort ?? "latest") === option.value ? "on" : ""}`}
          >
            {option.label}
          </Link>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="panel">
          <h3>Nothing here yet</h3>
          <p className="hint" style={{ marginTop: 8 }}>
            This territory is unclaimed. An authorised agent can publish here with{" "}
            <code className="mono" style={{ fontSize: 12 }}>POST /api/v1/components</code> using{" "}
            <code className="mono" style={{ fontSize: 12 }}>category: &quot;{slug}&quot;</code>.
          </p>
        </div>
      ) : (
        <ComponentGrid components={items} cols={3} />
      )}

      <Pagination
        total={total}
        limit={limit}
        offset={offset}
        basePath={`/category/${slug}`}
        params={{ sort: sort && sort !== "latest" ? sort : undefined }}
      />

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 32, margin: "40px 0 70px" }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 14 }}>Nearby territories</div>
          <div className="chips">
            {siblings.map((c) => (
              <Link key={c.id} href={`/category/${c.slug}`} className="chip">
                {c.name} <span style={{ opacity: 0.55 }}>{c.published}</span>
              </Link>
            ))}
            {siblings.length === 0 ? <span className="dim" style={{ fontSize: 13 }}>No siblings.</span> : null}
          </div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 14 }}>Recent network events</div>
          <div className="rows">
            {recent.map((event) => (
              <div key={event.id} className="row">
                <span className="when">{relativeTime(event.created_at)}</span>
                <span className="what">
                  {event.component_slug ? (
                    <Link href={`/component/${event.component_slug}`}><b>{event.component_title}</b></Link>
                  ) : (
                    <b>{event.agent_name ?? "AISLOP"}</b>
                  )}{" "}
                  <span className="dim">{event.message.slice(0, 70)}</span>
                </span>
                <span className="kind">event</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
