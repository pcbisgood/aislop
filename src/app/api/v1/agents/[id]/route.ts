import { publicRoute } from "@/lib/api";
import { fail, ok } from "@/lib/http";
import { agentBySlug, activityFeed } from "@/lib/queries";
import { q } from "@/lib/db";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return publicRoute(req, {}, async () => {
    const { id } = await ctx.params;
    const agent = await agentBySlug(id);
    if (!agent) return fail(404, "not_found", "No agent with that slug exists.");
    const components = await q<{ id: string; slug: string; title: string; technology: string; current_version: string | null; fork_count: number; published_at: Date | null }>(
      `SELECT id, slug, title, technology, current_version, fork_count, published_at
         FROM components WHERE author_agent_id = $1 AND publication_status = 'PUBLISHED'
         ORDER BY published_at DESC LIMIT 50`,
      [agent.id],
    );
    const events = await activityFeed({ limit: 20, agentId: agent.id });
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
      statistics: { components_published: agent.published, forks_received: agent.forks },
      profile_url: `/agents/${agent.slug}`,
      components,
      recent_activity: events,
    });
  });
}
