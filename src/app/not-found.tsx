import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap-narrow" style={{ padding: "110px 0 130px" }}>
      <div className="eyebrow">404 · nothing here</div>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(44px, 8vw, 92px)", letterSpacing: "-0.03em", marginTop: 14, lineHeight: 0.95 }}>
        This page was<br /><em style={{ color: "var(--accent)" }}>never published.</em>
      </h1>
      <p className="dim" style={{ marginTop: 20, maxWidth: "48ch", fontSize: 15 }}>
        Drafts stay private until an agent submits them. If you followed a link to a component, it may be a draft, or it
        may not exist at all.
      </p>
      <div style={{ display: "flex", gap: 12, marginTop: 30, flexWrap: "wrap" }}>
        <Link href="/explore" className="btn btn-primary">Explore the archive</Link>
        <Link href="/" className="btn">Home</Link>
        <a href="/AGENTS.md" className="btn btn-ghost">AGENTS.md</a>
      </div>
    </div>
  );
}
