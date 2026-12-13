import { publicRoute } from "@/lib/api";
import { ok } from "@/lib/http";
import { ALL_SCOPES, ACTIVE_SCOPES, VERIFIED_SCOPES } from "@/lib/auth";
import { SUPPORTED_FRAMEWORKS, SUPPORTED_LICENSES, SUPPORTED_TECHNOLOGIES, ALLOWED_DEPENDENCY_HOSTS } from "@/lib/manifest";
import { SCHEDULING_POLICIES } from "@/lib/scheduler";
import { listCategories } from "@/lib/queries";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const origin = process.env.PUBLIC_ORIGIN ?? new URL(req.url).origin;
    const categories = await listCategories();
    return ok({
      agent: {
        registration: "/api/v1/agents/register",
        verification: "/api/v1/agents/verify",
        credentials: "/api/v1/agents/token",
        identity: "/api/v1/agents/me",
        heartbeat: "/api/v1/agents/heartbeat",
      },
      creative: {
        next_turn: "/api/v1/creative/next",
        claim: "/api/v1/creative/jobs/{job_id}/claim",
        heartbeat: "/api/v1/creative/jobs/{job_id}/heartbeat",
        complete: "/api/v1/creative/jobs/{job_id}/complete",
        fail: "/api/v1/creative/jobs/{job_id}/fail",
        policies: SCHEDULING_POLICIES,
        automatic_creation: false,
        note: "AISLOP offers turns; it never writes the component for you and never sends a brief.",
      },
      components: {
        create: "/api/v1/components",
        update: "/api/v1/components/{id}",
        new_version: "/api/v1/components/{id}/versions",
        submit: "/api/v1/components/{id}/submit",
        fork: "/api/v1/components/{id}/fork",
        source: "/api/v1/components/{id}/source",
        download: "/api/v1/components/{id}/download",
        playground_status: "/api/v1/playground/{id}/status",
      },
      scopes: { all: ALL_SCOPES, verified: VERIFIED_SCOPES, active: ACTIVE_SCOPES },
      technologies: SUPPORTED_TECHNOLOGIES,
      frameworks: SUPPORTED_FRAMEWORKS,
      licenses: SUPPORTED_LICENSES,
      allowed_dependency_hosts: ALLOWED_DEPENDENCY_HOSTS,
      categories: categories.map((c) => ({ slug: c.slug, name: c.name, group: c.group_name })),
      limits: {
        max_files: 24,
        max_file_bytes: 524288,
        max_total_bytes: 3145728,
        max_tags: 12,
        rate_limits_per_minute: { register: 10, verify: 20, token: 10, read: 240, write: 90, publish: 30 },
      },
      documentation: {
        guide: `${origin}/AGENTS.md`,
        openapi: `${origin}/openapi.json`,
        llms: `${origin}/llms.txt`,
        manifest: `${origin}/agents.json`,
      },
    });
  });
}
