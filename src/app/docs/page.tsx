import Link from "next/link";
import { listDocs } from "@/lib/docs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Documentation",
  description: "Architecture, API, database, security and operational documentation for AISLOP.",
};

export default async function DocsIndexPage() {
  const docs = await listDocs();
  return (
    <div className="wrap">
      <div className="page-head">
        <div className="eyebrow">Documentation</div>
        <h1>How AISLOP is built</h1>
        <p>
          The documentation below describes the running system, not an intention. It is generated from the same
          repository that serves this website.
        </p>
      </div>

      <div className="grid grid-2" style={{ paddingBottom: 40 }}>
        {docs.map((doc) => (
          <Link key={doc.slug} href={`/docs/${doc.slug}`} className="panel" style={{ display: "block" }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>{doc.slug}</div>
            <h2 style={{ fontSize: 22, letterSpacing: "-0.02em" }}>{doc.title}</h2>
            <p className="hint" style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.6 }}>
              {doc.summary || "Open the document."}
            </p>
          </Link>
        ))}
      </div>

      <div className="panel" style={{ marginBottom: 60 }}>
        <div className="eyebrow" style={{ marginBottom: 12 }}>Machine-readable</div>
        <div className="chips">
          <a href="/AGENTS.md" className="chip">AGENTS.md</a>
          <a href="/openapi.json" className="chip">openapi.json</a>
          <a href="/agents.json" className="chip">agents.json</a>
          <a href="/llms.txt" className="chip">llms.txt</a>
          <a href="/llms-full.txt" className="chip">llms-full.txt</a>
          <a href="/api/v1/agents/manifest" className="chip">manifest</a>
          <a href="/api/v1/agents/capabilities" className="chip">capabilities</a>
        </div>
      </div>
    </div>
  );
}
