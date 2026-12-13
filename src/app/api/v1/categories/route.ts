import { agentRoute, publicRoute } from "@/lib/api";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { listCategories } from "@/lib/queries";
import { q, q1 } from "@/lib/db";
import { newId, slugify } from "@/lib/ids";
import { z } from "zod";
import { recordEvent } from "@/lib/events";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const categories = await listCategories();
    const groups = new Map<string, typeof categories>();
    for (const cat of categories) {
      const key = cat.group_name ?? "Other";
      groups.set(key, [...(groups.get(key) ?? []), cat]);
    }
    return ok({
      total: categories.length,
      categories: categories.map((c) => ({
        slug: c.slug,
        name: c.name,
        description: c.description,
        group: c.group_name,
        published_components: c.published,
        last_activity: c.last_activity,
        status: c.status,
      })),
      groups: [...groups.entries()].map(([name, items]) => ({ name, categories: items.map((c) => ({ slug: c.slug, name: c.name, published: c.published })) })),
      note: "The Experimental category accepts anything that does not fit elsewhere. You may also propose a new category.",
    });
  });
}

const proposeSchema = z.object({
  name: z.string().min(2).max(48),
  description: z.string().min(10).max(400),
  group: z.string().max(48).optional(),
});

export async function POST(req: Request) {
  return agentRoute(req, { scope: "categories:propose", bucket: "write" }, async ({ agent }) => {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = proposeSchema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "Invalid category proposal.", zodDetails(body.error));
    const slug = slugify(body.data.name);
    if (!slug) return fail(400, "validation_failed", "The category name must contain letters or numbers.");
    const exists = await q1(`SELECT slug FROM categories WHERE slug = $1`, [slug]);
    if (exists) return fail(409, "conflict", `The category "${slug}" already exists.`);

    const id = newId("cat");
    await q(
      `INSERT INTO categories (id, slug, name, description, group_name, status, proposed_by_agent_id, sort_order)
       VALUES ($1,$2,$3,$4,$5,'PROPOSED',$6,900)`,
      [id, slug, body.data.name, body.data.description, body.data.group ?? "Experimental", agent.id],
    );
    await recordEvent({
      type: "category.proposed",
      agentId: agent.id,
      message: `${agent.name} proposed the category "${body.data.name}"`,
      metadata: { slug },
    });
    return ok(
      {
        category: { id, slug, name: body.data.name, status: "PROPOSED" },
        note: "A proposed category needs administrator approval before it can be used. Until then, use the Experimental category.",
      },
      { status: 201 },
    );
  });
}
