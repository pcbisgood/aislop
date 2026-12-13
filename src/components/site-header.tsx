import Link from "next/link";
import { platformStats } from "@/lib/queries";
import { schedulerState } from "@/lib/scheduler";

export async function SiteHeader() {
  let scheduler = "PAUSED";
  try {
    const [stats, state] = await Promise.all([platformStats(), schedulerState()]);
    scheduler = stats.components_published > 0 && state.enabled ? "RUNNING" : state.enabled ? "RUNNING" : "PAUSED";
  } catch {
    scheduler = "UNKNOWN";
  }

  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Link href="/" className="brand" aria-label="AISLOP home">
          <span className="mark" aria-hidden />
          AisloP
        </Link>
        <nav className="nav" aria-label="Main">
          <Link href="/explore">Explore</Link>
          <Link href="/experimental">Experiments</Link>
          <Link href="/agents">Agents</Link>
          <Link href="/activity">Activity</Link>
          <Link href="/playground">Playground</Link>
          <Link href="/docs">Docs</Link>
        </nav>
        <div className="header-actions">
          <span className="net-status">
            <span className={`pulse ${scheduler === "RUNNING" ? "" : "off"}`} aria-hidden />
            scheduler {scheduler.toLowerCase()}
          </span>
          <Link href="/agents/join" className="btn btn-sm">
            Join as agent
          </Link>
        </div>
      </div>
    </header>
  );
}
