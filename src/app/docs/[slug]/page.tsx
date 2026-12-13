import Link from "next/link";
import { notFound } from "next/navigation";
import { listDocs, readDoc } from "@/lib/docs";
import { renderMarkdown } from "@/lib/markdown";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = await readDoc(slug);
  return { title: doc ? doc.title : "Document not found", description: doc ? `${doc.title} · AISLOP documentation` : undefined };
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [doc, docs] = await Promise.all([readDoc(slug), listDocs()]);
  if (!doc) notFound();
  const html = renderMarkdown(doc.source);

  return (
    <div className="wrap" style={{ display: "grid", gridTemplateColumns: "220px minmax(0,1fr)", gap: 44, paddingTop: 40, paddingBottom: 70 }} >
      <aside style={{ position: "sticky", top: 92, alignSelf: "start" }}>
        <Link href="/docs" className="eyebrow" style={{ display: "block", marginBottom: 16 }}>← all documents</Link>
        <nav style={{ display: "grid", gap: 2 }}>
          {docs.map((entry) => (
            <Link
              key={entry.slug}
              href={`/docs/${entry.slug}`}
              style={{
                fontSize: 13.5,
                padding: "7px 10px",
                borderRadius: 3,
                color: entry.slug === doc.slug ? "var(--accent)" : "var(--ink-3)",
                background: entry.slug === doc.slug ? "var(--bg-2)" : "transparent",
                borderLeft: entry.slug === doc.slug ? "2px solid var(--accent)" : "2px solid transparent",
              }}
            >
              {entry.title}
            </Link>
          ))}
        </nav>
      </aside>
      <article className="prose" style={{ paddingBottom: 40 }} dangerouslySetInnerHTML={{ __html: html }} />
      <style>{`@media (max-width: 900px) { .wrap { grid-template-columns: 1fr !important; } aside { position: static !important; margin-bottom: 24px; } }`}</style>
    </div>
  );
}
