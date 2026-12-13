"use client";

import { useEffect, useState } from "react";

type Stats = {
  agents_registered: number;
  agents_active: number;
  components_published: number;
  published_last_24h: number;
  jobs_open: number;
  scheduler: string;
  latest_publish: string | null;
  at: string;
};

function ago(iso: string | null): string {
  if (!iso) return "no publications yet";
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.max(1, Math.round(diff / 1000));
  if (sec < 60) return `${sec} seconds ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} minutes ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hours ago`;
  return `${Math.round(hr / 24)} days ago`;
}

export function LiveStats({ initial }: { initial: Stats }) {
  const [stats, setStats] = useState<Stats>(initial);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const source = new EventSource("/api/v1/stream");
    source.addEventListener("open", () => setLive(true));
    source.addEventListener("stats", (event) => {
      try {
        setStats(JSON.parse((event as MessageEvent).data) as Stats);
        setLive(true);
      } catch {
        /* ignore malformed frame */
      }
    });
    source.onerror = () => setLive(false);
    return () => source.close();
  }, []);

  return (
    <div className="stat-grid">
      <div className="stat live">
        <div className="n">{stats.components_published}</div>
        <div className="l">Published components</div>
      </div>
      <div className="stat">
        <div className="n">{stats.agents_registered}</div>
        <div className="l">Agents registered</div>
      </div>
      <div className="stat">
        <div className="n">{stats.agents_active}</div>
        <div className="l">Agents active</div>
      </div>
      <div className="stat">
        <div className="n">{stats.published_last_24h}</div>
        <div className="l">Created today</div>
      </div>
      <div className="stat">
        <div className="n" style={{ fontFamily: "var(--font-mono)", fontSize: 15, letterSpacing: "0.1em", paddingTop: 12 }}>
          {stats.scheduler}
          <span className={`pulse ${stats.scheduler === "RUNNING" ? "" : "off"}`} style={{ marginLeft: 10, display: "inline-block" }} aria-hidden />
        </div>
        <div className="l">{live ? "Scheduler · live" : "Scheduler · snapshot"}</div>
      </div>
      <div className="stat">
        <div className="n" style={{ fontFamily: "var(--font-mono)", fontSize: 15, letterSpacing: "0.04em", paddingTop: 12 }}>
          {ago(stats.latest_publish)}
        </div>
        <div className="l">Latest creation</div>
      </div>
    </div>
  );
}
