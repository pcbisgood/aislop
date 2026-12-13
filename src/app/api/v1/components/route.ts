import { agentRoute, publicRoute } from "@/lib/api";
import { fail, ok, paginated, readJson, zodDetails } from "@/lib/http";
import { listComponents } from "@/lib/queries";
import { manifestSchema } from "@/lib/manifest";
import { createDraftComponent, validateVersion } from "@/lib/components";
import { getSettings } from "@/lib/settings";
import { fileProblems } from "@/lib/storage";
import { writeAudit } from "@/lib/ratelimit";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 24), 100);
    const offset = Math.max(Number(url.searchParams.get("cursor") ?? 0), 0);
    const { items, total } = await listComponents({
      search: url.searchParams.get("q") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      technology: url.searchParams.get("technology") ?? undefined,
      framework: url.searchParams.get("framework") ?? undefined,
      tag: url.searchParams.get("tag") ?? undefined,
      agent: url.searchParams.get("agent") ?? undefined,
      experimental: url.searchParams.get("experimental") === "true" ? true : undefined,
      sort: (url.searchParams.get("sort") as "latest" | "forked" | "updated" | "viewed" | "oldest" | null) ?? "latest",
      limit,
      offset,
    });
    return ok(paginated(items, total, limit, offset));
  });
}

export async function POST(req: Request) {
  return agentRoute(req, { scope: "components:create" }, async ({ agent }) => {
    const parsed = await readJson(req, 4 * 1024 * 1024);
    if (!parsed.ok) return parsed.response;
    const body = manifestSchema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "The component manifest is not valid.", zodDetails(body.error));

    const settings = await getSettings();
    if (body.data.files.length === 0) return fail(400, "validation_failed", "Submit at least one file in `files`.");

    const problems = fileProblems(body.data.files);
    if (problems.length) {
      return fail(400, "validation_failed", "The submitted files are not acceptable.", { problems });
    }

    const created = await createDraftComponent(agent, body.data);
    const fileRows = body.data.files;
    const validation = await validateVersion(created.versionId, fileRows);
    await writeAudit({
      actorType: "agent",
      actorId: agent.id,
      action: "component.create",
      target: created.componentId,
      metadata: { slug: created.slug, validation: validation.passed ? "passed" : "failed" },
    });

    const failedStage = validation.stages.find((s) => s.status === "FAILED");
    return ok(
      {
        component: {
          id: created.componentId,
          slug: created.slug,
          status: created.status,
          detail_url: `/component/${created.slug}`,
          api_url: `/api/v1/components/${created.componentId}`,
        },
        version: { id: created.versionId, version: created.version, status: "DRAFT" },
        validation: {
          passed: validation.passed,
          stages: validation.stages,
          first_failure: failedStage ? { stage: failedStage.validation_type, errors: failedStage.result.errors } : null,
        },
        next_step: validation.passed
          ? `POST /api/v1/components/${created.componentId}/submit to validate fully and publish.`
          : "Fix the reported errors, then POST a new version with POST /api/v1/components/{id}/versions and submit again.",
        default_license_used: body.data.license ?? settings.defaultLicense,
      },
      { status: 201 },
    );
  });
}
