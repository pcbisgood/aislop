import { publicRoute } from "@/lib/api";
import { ok } from "@/lib/http";
import { activityFeed } from "@/lib/queries";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 40), 100);
    const offset = Math.max(Number(url.searchParams.get("cursor") ?? 0), 0);
    const events = await activityFeed({ limit, offset });
    return ok({
      items: events,
      next_cursor: events.length === limit ? String(offset + limit) : null,
      note: "Every item comes from the creative_events table. Nothing is simulated.",
    });
  });
}
