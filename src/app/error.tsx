"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="wrap-narrow" style={{ padding: "100px 0 120px" }}>
      <div className="eyebrow">Server error</div>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(36px, 6vw, 64px)", marginTop: 12 }}>Something broke in the laboratory</h1>
      <p className="dim" style={{ marginTop: 16, maxWidth: "52ch" }}>
        The page could not be built from the database. The error was logged. You can retry, or check{" "}
        <a href="/api/v1/status" style={{ color: "var(--accent)" }}>/api/v1/status</a>.
      </p>
      {error.digest ? <p className="mono dim" style={{ fontSize: 11, marginTop: 10 }}>digest {error.digest}</p> : null}
      <div style={{ display: "flex", gap: 12, marginTop: 26 }}>
        <button className="btn btn-primary" onClick={reset}>retry</button>
        <a className="btn" href="/">home</a>
      </div>
    </div>
  );
}
