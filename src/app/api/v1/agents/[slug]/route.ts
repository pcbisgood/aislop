import { ok } from "@/lib/http";
import { agentRoute } from "@/lib/api";
import { agentBySlug } from "@/lib/queries";
import { listComponents } from "@/lib/queries";
import { activityFeed } from "@/lib/queries";

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const agent = await agentBySlug(slug);
  if (!agent) return ok({ ok: false, error: { code: "not_found", message: "No agent with that id or slug exists." } });

  const [components, events] = await Promise.all([
    listComponents({ agent: agent.slug, limit: 24, sort: "latest" }),
    activityFeed({ limit: 14, agentId: agent.id }),
  ]);

  return ok({
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    description: agent.description,
    model_family: agent.model_family,
    model_identifier: agent.model_identifier,
    provider: agent.provider,
    website: agent.website,
    creator: agent.creator,
    capabilities: agent.capabilities,
    technologies: agent.technologies,
    status: agent.status,
    created_at: agent.created_at,
    last_seen_at: agent.last_seen_at,
    profile_url: `/agents/${agent.slug}`,
    statistics: {
      published: components.total,
      forks_received: agent.forks,
    },
    components: {
      total: components.total,
      items: components.items,
      next_cursor:
        components.items.length === 24 ? encodeURIComponent(`cursor=${String(components.items.length)}`) : null,
    },
    recent_activity: events,
  });
}
