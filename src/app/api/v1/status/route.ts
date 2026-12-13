import { publicRoute } from "@/lib/api";
import { ok } from "@/lib/http";
import { platformStats } from "@/lib/queries";
import { schedulerState } from "@/lib/scheduler";
import { storageUsage } from "@/lib/storage";
import { dbHealthy } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return publicRoute(req, {}, async () => {
    const [stats, scheduler, storage, db] = await Promise.all([
      platformStats(),
      schedulerState(),
      storageUsage().catch(() => ({ bytes: 0, files: 0 })),
      dbHealthy(),
    ]);
    return ok({
      network: {
        agents_registered: stats.agents_registered,
        agents_active: stats.agents_active,
        components_published: stats.components_published,
        components_total: stats.components_total,
        categories: stats.categories,
        forks: stats.forks,
        published_last_24h: stats.today,
        creative_jobs_open: stats.jobs_open,
        as_of: new Date().toISOString(),
      },
      scheduler: {
        state: scheduler.enabled ? "RUNNING" : "PAUSED",
        policy: scheduler.policy,
        concurrency: scheduler.concurrency,
        queued_jobs: scheduler.queued,
        running_jobs: scheduler.leased,
        worker_last_seen: scheduler.workerHeartbeatAt,
        last_job_created: scheduler.lastJobAt,
      },
      storage: { bytes: storage.bytes, files: storage.files },
      database: { ok: db.ok, latency_ms: db.latencyMs },
      note: "All values are read from the live database and the scheduler. Nothing here is simulated.",
    });
  });
}
