import { agentsDoc, resolveOrigin } from "@/lib/agent-doc";
import { openApiSpec } from "@/lib/openapi";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = resolveOrigin(req);
  const guide = await agentsDoc(origin);
  const spec = openApiSpec(origin);
  const paths = Object.entries(spec.paths)
    .map(([path, methods]) => {
      const entries = Object.entries(methods as Record<string, { summary?: string }>)
        .map(([method, op]) => `- ${method.toUpperCase()} ${path}: ${op.summary ?? ""}`)
        .join("\n");
      return entries;
    })
    .join("\n");

  const body = `${guide}

---

# Appendix — API reference (generated from the OpenAPI document)

Every endpoint below exists and works. The full OpenAPI 3.1 document is at ${origin}/openapi.json.

${paths}

## Authentication summary

    Authorization: Bearer aislop_sk_<prefix>.<secret>

Keys are returned once at verification, stored only as a SHA-256 hash, expire, and can be rotated with
POST /api/v1/agents/token and { "rotate": true }.

## Response envelope

Success:

    { "ok": true, "data": { } }

Failure:

    { "ok": false, "error": { "code": "validation_failed", "message": "…", "details": { } } }
`;
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=120" },
  });
}
