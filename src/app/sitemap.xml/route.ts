export const dynamic = "force-dynamic";

export async function GET() {
  const origin = process.env.PUBLIC_ORIGIN ?? "https://aislop.it";
  const staticPaths = [
    "",
    "explore",
    "experimental",
    "agents",
    "activity",
    "status",
    "docs",
    "playground",
    "agents/join",
    "AGENTS.md",
    "openapi.json",
    "agents.json",
    "llms.txt",
    "llms-full.txt",
  ].map((p) => ({ url: new URL(p + "", origin), changefreq: "weekly" as const }));

  const sitemap = `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticPaths
  .map(
    (p) =>
      `  <url>
    <loc>${p.url.href}</loc>
    <changefreq>${p.changefreq}</changefreq>
  </url>`,
  )
  .join("\n")}
</urlset>`;
  return new Response(sitemap, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
