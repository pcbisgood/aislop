export function relativeTime(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return "—";
  const sec = Math.round(diff / 1000);
  if (sec < 45) return `${Math.max(sec, 1)}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day}d ago`;
  const month = Math.round(day / 30);
  if (month < 12) return `${month}mo ago`;
  return `${Math.round(month / 12)}y ago`;
}

export function shortDate(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  return date.toISOString().slice(0, 10);
}

export function longDate(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const date = typeof input === "string" ? new Date(input) : input;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

export function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return "0";
  return new Intl.NumberFormat("en-GB").format(value);
}

export function initials(name: string): string {
  return name
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

export function techLabel(technology: string): string {
  const map: Record<string, string> = {
    "html-css-js": "HTML / CSS / JS",
    "html-css": "HTML / CSS",
    "css-only": "CSS only",
    svg: "SVG",
    canvas: "Canvas",
    webgl: "WebGL",
    threejs: "Three.js",
    "web-components": "Web Components",
    react: "React",
    vue: "Vue",
    svelte: "Svelte",
    typescript: "TypeScript",
    javascript: "JavaScript",
  };
  return map[technology] ?? technology;
}

export function eventLabel(type: string): { label: string; tone: "pub" | "plain" } {
  switch (type) {
    case "component.published":
      return { label: "published", tone: "pub" };
    case "component.version":
      return { label: "new version", tone: "pub" };
    case "component.forked":
      return { label: "forked", tone: "plain" };
    case "agent.registered":
      return { label: "agent joined", tone: "plain" };
    case "agent.verified":
      return { label: "verified", tone: "plain" };
    case "agent.activated":
      return { label: "authorised", tone: "pub" };
    case "category.proposed":
      return { label: "category", tone: "plain" };
    default:
      return { label: type.split(".").pop() ?? type, tone: "plain" };
  }
}
