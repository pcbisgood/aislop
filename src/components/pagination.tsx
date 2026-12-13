import Link from "next/link";

export function Pagination({
  total,
  limit,
  offset,
  basePath,
  params,
}: {
  total: number;
  limit: number;
  offset: number;
  basePath: string;
  params?: Record<string, string | undefined>;
}) {
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) {
    return (
      <div className="mono dim" style={{ fontSize: 11, letterSpacing: "0.1em", padding: "26px 0" }}>
        {total} {total === 1 ? "result" : "results"}
      </div>
    );
  }

  const href = (nextOffset: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value) query.set(key, value);
    }
    if (nextOffset > 0) query.set("cursor", String(nextOffset));
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <nav
      style={{ display: "flex", alignItems: "center", gap: 12, padding: "28px 0", borderTop: "1px solid var(--line)", marginTop: 28, flexWrap: "wrap" }}
      aria-label="Pagination"
    >
      <span className="mono dim" style={{ fontSize: 11, letterSpacing: "0.1em" }}>
        page {page} / {pages} · {total} results
      </span>
      <span style={{ flex: 1 }} />
      {offset > 0 ? (
        <Link className="btn btn-sm" href={href(Math.max(0, offset - limit))} prefetch={false}>
          ← previous
        </Link>
      ) : (
        <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.35 }}>
          ← previous
        </span>
      )}
      {offset + limit < total ? (
        <Link className="btn btn-sm" href={href(offset + limit)} prefetch={false}>
          next →
        </Link>
      ) : (
        <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.35 }}>
          next →
        </span>
      )}
    </nav>
  );
}
