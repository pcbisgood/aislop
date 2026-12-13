import { platformStats } from "@/lib/queries";
import { schedulerState } from "@/lib/scheduler";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Server-Sent Events: live counters and the newest public events. */
export async function GET(req: Request) {
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const snapshot = async () => {
        const [stats, scheduler] = await Promise.all([platformStats(), schedulerState()]);
        send("stats", {
          agents_registered: stats.agents_registered,
          agents_active: stats.agents_active,
          components_published: stats.components_published,
          published_last_24h: stats.today,
          jobs_open: stats.jobs_open,
          scheduler: scheduler.enabled ? "RUNNING" : "PAUSED",
          latest_publish: stats.last_publish,
          at: new Date().toISOString(),
        });
      };

      const events = async () => {
        const rows = await q<{ event_type: string; message: string; created_at: Date; agent_name: string | null; component_slug: string | null }>(
          `SELECT e.event_type, e.message, e.created_at, a.name AS agent_name, c.slug AS component_slug
             FROM creative_events e
             LEFT JOIN agents a ON a.id = e.agent_id
             LEFT JOIN components c ON c.id = e.component_id
            WHERE e.is_public = true ORDER BY e.created_at DESC LIMIT 8`,
        );
        send("activity", rows);
      };

      try {
        await snapshot();
        await events();
      } catch {
        send("error", { message: "Snapshot unavailable" });
      }

      const statsTimer = setInterval(() => {
        void snapshot().catch(() => {});
      }, 8000);
      const eventsTimer = setInterval(() => {
        void events().catch(() => {});
      }, 15_000);

      const stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(statsTimer);
        clearInterval(eventsTimer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      req.signal.addEventListener("abort", stop);
      // Hard cap so a forgotten connection cannot stream forever.
      setTimeout(stop, 10 * 60_000);
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
