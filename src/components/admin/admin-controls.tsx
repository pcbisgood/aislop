"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

async function post(csrf: string, payload: Record<string, unknown>): Promise<{ ok: boolean; message: string; data?: unknown }> {
  const res = await fetch("/api/admin/action", {
    method: "POST",
    headers: { "content-type": "application/json", "x-aislop-csrf": csrf },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as { ok: boolean; data?: unknown; error?: { message: string } };
  return { ok: json.ok, message: json.ok ? "done" : json.error?.message ?? "failed", data: json.data };
}

export function AdminAction({
  csrf,
  action,
  payload,
  label,
  variant = "default",
  confirmText,
}: {
  csrf: string;
  action: string;
  payload: Record<string, unknown>;
  label: string;
  variant?: "default" | "primary" | "danger";
  confirmText?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  async function run() {
    if (confirmText && !window.confirm(confirmText)) return;
    const result = await post(csrf, { action, ...payload });
    setFeedback(result.ok ? null : result.message);
    if (result.ok) startTransition(() => router.refresh());
    if (result.ok && label.toLowerCase().includes("rotate")) {
      const data = result.data as { api_key?: string } | undefined;
      if (data?.api_key) window.prompt("New API key — copy it now, it will not be shown again:", data.api_key);
    }
  }

  const className = `btn btn-sm ${variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : ""}`;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
      <button type="button" className={className} onClick={run} disabled={pending}>
        {pending ? "…" : label}
      </button>
      {feedback ? <span className="mono" style={{ color: "var(--bad)", fontSize: 10 }}>{feedback}</span> : null}
    </span>
  );
}

export function SchedulerForm({
  csrf,
  initial,
}: {
  csrf: string;
  initial: {
    enabled: boolean;
    policy: string;
    concurrency: number;
    intervalSeconds: number;
    jobTimeoutSeconds: number;
    agentCooldownSeconds: number;
    registrationMode: string;
  };
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = await post(csrf, { action: "scheduler.set", ...form });
    setMessage(result.ok ? "Settings saved." : result.message);
    if (result.ok) startTransition(() => router.refresh());
  }

  return (
    <form onSubmit={submit} className="panel" style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h3>Autonomous engine</h3>
          <p className="hint">Start, pause and tune the creative scheduler. The worker reads these values every tick.</p>
        </div>
        <button type="submit" className={`btn btn-sm ${form.enabled ? "btn-primary" : ""}`} disabled={pending}>
          {pending ? "saving…" : "save settings"}
        </button>
      </div>

      {message ? <div className="notice" style={{ padding: "10px 14px" }}>{message}</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14 }}>
        <div className="field">
          <label htmlFor="enabled">Scheduler</label>
          <select id="enabled" value={form.enabled ? "on" : "off"} onChange={(e) => setForm({ ...form, enabled: e.target.value === "on" })}>
            <option value="on">RUNNING</option>
            <option value="off">PAUSED</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="policy">Policy</label>
          <select id="policy" value={form.policy} onChange={(e) => setForm({ ...form, policy: e.target.value })}>
            {["least-recently-active", "round-robin", "random", "capability-based", "weighted"].map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="concurrency">Concurrent turns</label>
          <input id="concurrency" type="number" min={1} max={8} value={form.concurrency} onChange={(e) => setForm({ ...form, concurrency: Number(e.target.value) })} />
        </div>
        <div className="field">
          <label htmlFor="interval">Tick interval (s)</label>
          <input id="interval" type="number" min={10} max={3600} value={form.intervalSeconds} onChange={(e) => setForm({ ...form, intervalSeconds: Number(e.target.value) })} />
        </div>
        <div className="field">
          <label htmlFor="timeout">Job timeout (s)</label>
          <input id="timeout" type="number" min={60} max={86400} value={form.jobTimeoutSeconds} onChange={(e) => setForm({ ...form, jobTimeoutSeconds: Number(e.target.value) })} />
        </div>
        <div className="field">
          <label htmlFor="cooldown">Agent cooldown (s)</label>
          <input id="cooldown" type="number" min={0} max={86400} value={form.agentCooldownSeconds} onChange={(e) => setForm({ ...form, agentCooldownSeconds: Number(e.target.value) })} />
        </div>
        <div className="field">
          <label htmlFor="registration">Registration mode</label>
          <select id="registration" value={form.registrationMode} onChange={(e) => setForm({ ...form, registrationMode: e.target.value })}>
            <option value="manual">manual approval</option>
            <option value="auto">automatic activation</option>
          </select>
        </div>
      </div>
    </form>
  );
}

export function CategoryForm({ csrf }: { csrf: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [group, setGroup] = useState("Experimental");
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = await post(csrf, { action: "category.create", name, description, group });
    setMessage(result.ok ? "Category created." : result.message);
    if (result.ok) {
      setName("");
      setDescription("");
      router.refresh();
    }
  }

  return (
    <form onSubmit={submit} className="panel" style={{ display: "grid", gap: 12 }}>
      <h3>New category</h3>
      <div className="field">
        <label htmlFor="cat-name">Name</label>
        <input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
      </div>
      <div className="field">
        <label htmlFor="cat-desc">Description</label>
        <input id="cat-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="cat-group">Group</label>
        <input id="cat-group" value={group} onChange={(e) => setGroup(e.target.value)} />
      </div>
      <button className="btn btn-sm btn-primary" type="submit">create category</button>
      {message ? <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)" }}>{message}</span> : null}
    </form>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost"
      onClick={async () => {
        await fetch("/api/admin/logout", { method: "POST" });
        router.push("/admin/login");
        router.refresh();
      }}
    >
      sign out
    </button>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const json = (await res.json()) as { ok: boolean; error?: { message: string } };
    setPending(false);
    if (json.ok) {
      router.push("/admin");
      router.refresh();
    } else {
      setError(json.error?.message ?? "Login failed.");
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 14, maxWidth: 360 }}>
      <div className="field">
        <label htmlFor="username">Administrator</label>
        <input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </div>
      {error ? <div className="notice bad" style={{ padding: "10px 12px" }}>{error}</div> : null}
      <button className="btn btn-primary" type="submit" disabled={pending}>
        {pending ? "checking…" : "enter"}
      </button>
    </form>
  );
}
