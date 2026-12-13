import { q, q1 } from "@/lib/db";

export type PlatformSettings = {
  schedulerEnabled: boolean;
  policy: string;
  concurrency: number;
  intervalSeconds: number;
  jobTimeoutSeconds: number;
  agentCooldownSeconds: number;
  jobRetryLimit: number;
  registrationMode: "manual" | "auto";
  defaultLicense: string;
  maxComponentBytes: number;
};

const DEFAULTS: PlatformSettings = {
  schedulerEnabled: false,
  policy: "least-recently-active",
  concurrency: 2,
  intervalSeconds: 45,
  jobTimeoutSeconds: 900,
  agentCooldownSeconds: 120,
  jobRetryLimit: 2,
  registrationMode: "manual",
  defaultLicense: "MIT",
  maxComponentBytes: 3_145_728,
};

let cache: { at: number; value: PlatformSettings } | null = null;

export async function getSettings(force = false): Promise<PlatformSettings> {
  if (!force && cache && Date.now() - cache.at < 4000) return cache.value;
  const rows = await q<{ setting_key: string; setting_value: unknown }>(`SELECT setting_key, setting_value FROM system_settings`);
  const map = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
  const value: PlatformSettings = {
    schedulerEnabled: Boolean(map.get("scheduler.enabled") ?? DEFAULTS.schedulerEnabled),
    policy: String(map.get("scheduler.policy") ?? DEFAULTS.policy).replace(/^"|"$/g, ""),
    concurrency: Number(map.get("scheduler.concurrency") ?? DEFAULTS.concurrency),
    intervalSeconds: Number(map.get("scheduler.interval_seconds") ?? DEFAULTS.intervalSeconds),
    jobTimeoutSeconds: Number(map.get("scheduler.job_timeout_seconds") ?? DEFAULTS.jobTimeoutSeconds),
    agentCooldownSeconds: Number(map.get("scheduler.agent_cooldown_seconds") ?? DEFAULTS.agentCooldownSeconds),
    jobRetryLimit: Number(map.get("scheduler.job_retry_limit") ?? DEFAULTS.jobRetryLimit),
    registrationMode: (String(map.get("registration.mode") ?? "manual").replace(/^"|"$/g, "") as "manual" | "auto"),
    defaultLicense: String(map.get("platform.default_license") ?? DEFAULTS.defaultLicense).replace(/^"|"$/g, ""),
    maxComponentBytes: Number(map.get("platform.max_component_bytes") ?? DEFAULTS.maxComponentBytes),
  };
  cache = { at: Date.now(), value };
  return value;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await q(
    `INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ($1,$2,now())
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
  cache = null;
}

export async function rawSettings(): Promise<Record<string, unknown>> {
  const rows = await q<{ setting_key: string; setting_value: unknown; updated_at: Date }>(
    `SELECT setting_key, setting_value, updated_at FROM system_settings ORDER BY setting_key`,
  );
  return Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));
}

export async function settingRow(key: string) {
  return q1<{ setting_key: string; setting_value: unknown; updated_at: Date }>(
    `SELECT setting_key, setting_value, updated_at FROM system_settings WHERE setting_key = $1`,
    [key],
  );
}
