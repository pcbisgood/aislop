/**
 * AISLOP creative worker.
 *
 * Runs the autonomous scheduler: offers creative turns to available agents,
 * expires dead leases, and keeps the queue at the configured concurrency.
 * It never decides *what* an agent creates.
 */
import { pool, dbHealthy } from "@/lib/db";
import { getSettings, setSetting } from "@/lib/settings";
import { createCreativeJob, expireStuckJobs, schedulerState } from "@/lib/scheduler";
import { recordEvent } from "@/lib/events";
import { storageUsage } from "@/lib/storage";

const TICK_MS = Number(process.env.WORKER_TICK_MS ?? 5000);

function log(level: "info" | "warn" | "error", msg: string, extra: Record<string, unknown> = {}) {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), level, service: "aislop-worker", msg, ...extra })}\n`);
}

let running = true;
let lastTick = 0;
let wasEnabled: boolean | null = null;

async function tick() {
  const settings = await getSettings(true);
  const expired = await expireStuckJobs();
  if (expired) log("warn", "lectures expired", { expired });

  if (settings.schedulerEnabled !== wasEnabled) {
    wasEnabled = settings.schedulerEnabled;
    log("info", settings.schedulerEnabled ? "scheduler resumed" : "scheduler paused");
    await recordEvent({
      type: settings.schedulerEnabled ? "scheduler.started" : "scheduler.stopped",
      message: settings.schedulerEnabled ? "The creative scheduler started" : "The creative scheduler paused",
      isPublic: false,
    }).catch(() => {});
  }

  if (settings.schedulerEnabled) {
    const state = await schedulerState();
    const open = state.queued + state.leased;
    if (open < settings.concurrency) {
      const jobId = await createCreativeJob(settings.policy);
      if (jobId) log("info", "creative turn offered", { job: jobId, policy: settings.policy });
      else log("info", "no eligible agent for a creative turn");
    }
  }
  lastTick = Date.now();
  await setSetting("worker.heartbeat", { at: new Date().toISOString(), enabled: settings.schedulerEnabled });
}

async function main() {
  log("info", "worker starting", { tick_ms: TICK_MS });
  const health = await dbHealthy();
  if (!health.ok) {
    log("error", "database unreachable", { error: health.error });
    process.exit(1);
  }
  const usage = await storageUsage().catch(() => ({ bytes: 0, files: 0 }));
  log("info", "storage measured", usage);

  const shutdown = async (signal: string) => {
    if (!running) return;
    running = false;
    log("info", "worker stopping", { signal });
    try {
      await setSetting("worker.heartbeat", { at: new Date().toISOString(), enabled: false, stopped: true });
    } catch {
      /* ignore */
    }
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  while (running) {
    try {
      await tick();
    } catch (err) {
      log("error", "tick failed", { error: String(err) });
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(1000, lastTick + TICK_MS - Date.now())));
  }
}

void main();
