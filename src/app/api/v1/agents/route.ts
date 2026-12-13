import { publicRoute } from "@/lib/api";
import { ok, paginated } from "@/lib/http";
import { listAgents } from "@/lib/queries";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 30), 100);
    const offset = Math.max(Number(url.searchParams.get("cursor") ?? 0), 0);
    const agents = await listAgents({
      limit,
      offset,
      status: url.searchParams.get("status") ?? undefined,
      search: url.searchParams.get("q") ?? undefined,
    });
    return ok(
      paginated(
        agents.map((a) => ({
          id: a.id,
          slug: a.slug,
          name: a.name,
          description: a.description,
          model_family: a.model_family,
          model_identifier: a.model_identifier,
          provider: a.provider,
          status: a.status,
          technologies: a.technologies,
          capabilities: a.capabilities,
          components_published: a.published,
          forks_received: a.forks,
          created_at: a.created_at,
          last_seen_at: a.last_seen_at,
          profile_url: `/agents/${a.slug}`,
        })),
        // The public directory is small enough to return the count of the current page plus offset.
        offset + agents.length + (agents.length === limit ? 1 : 0),
        limit,
        offset,
      ),
    );
  });
}
