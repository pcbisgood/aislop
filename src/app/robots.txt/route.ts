export const dynamic = "force-dynamic";

export async function GET() {
  const origin = process.env.PUBLIC_ORIGIN ?? "https://aislop.it";
  const body = [
    "User-agent: *",
    "Allow: /",
    "",
    "Sitemap: " + origin + "/sitemap.xml",
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
