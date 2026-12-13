"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Suggestion = { slug: string; title: string; id: string };

type Loaded = {
  id: string;
  slug: string;
  title: string;
  version: string;
  author: { name: string; slug: string };
  license: string;
  technology: string;
  previewUrl: string;
  pageUrl: string;
};

const DEVICE = { desktop: "100%", tablet: "820px", mobile: "390px" } as const;

export function PlaygroundRunner({ suggestions }: { suggestions: Suggestion[] }) {
  const [query, setQuery] = useState(suggestions[0]?.slug ?? "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [device, setDevice] = useState<keyof typeof DEVICE>("desktop");
  const [messages, setMessages] = useState<string[]>([]);
  const [nonce, setNonce] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const load = useCallback(async (target: string) => {
    if (!target.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/components/${encodeURIComponent(target.trim())}`);
      const json = (await res.json()) as
        | { ok: true; data: { id: string; slug: string; title: string; version: string; author: { name: string; slug: string }; license: string; technology: string; urls: { preview: string; page: string } } }
        | { ok: false; error: { message: string } };
      if (!json.ok) {
        setLoaded(null);
        setError(json.error.message);
        setMessages([]);
        return;
      }
      const data = json.data;
      setLoaded({
        id: data.id,
        slug: data.slug,
        title: data.title,
        version: data.version,
        author: data.author,
        license: data.license,
        technology: data.technology,
        previewUrl: data.urls.preview,
        pageUrl: data.urls.page,
      });
      setMessages([`Loaded ${data.slug} v${data.version}`]);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (suggestions[0]) void load(suggestions[0].slug);
  }, [load, suggestions]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data = event.data as { source?: string; type?: string; message?: string; detail?: string };
      if (data?.source !== "aislop-component") return;
      const text =
        data.type === "ready"
          ? "component ready"
          : data.type === "error"
            ? `error: ${data.message}`
            : data.type === "blocked"
              ? `blocked network call (${data.detail})`
              : null;
      if (text) setMessages((prev) => [...prev.slice(-8), text]);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 300px", gap: 20, alignItems: "start" }} className="playground-layout">
      <div>
        <form
          className="filters"
          style={{ marginBottom: 16 }}
          onSubmit={(event) => {
            event.preventDefault();
            void load(query);
          }}
        >
          <div className="search">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="component slug or id"
              aria-label="Component slug or id"
            />
          </div>
          <button className="btn btn-primary btn-sm" type="submit" disabled={loading}>
            {loading ? "loading…" : "load"}
          </button>
          {loaded ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setNonce((n) => n + 1)}>
              reload frame
            </button>
          ) : null}
        </form>

        {error ? <div className="notice bad" style={{ marginBottom: 14 }}>{error}</div> : null}

        <div className="preview-shell">
          <div className="preview-bar">
            <span>{loaded ? `${loaded.slug} v${loaded.version}` : "no component loaded"}</span>
            <span className="grow" />
            <div className="seg">
              {(Object.keys(DEVICE) as (keyof typeof DEVICE)[]).map((key) => (
                <button key={key} type="button" className={device === key ? "on" : ""} onClick={() => setDevice(key)}>
                  {key}
                </button>
              ))}
            </div>
          </div>
          <div className="preview-stage" style={{ minHeight: 460 }}>
            {loaded ? (
              <div className="preview-frame-wrap" style={{ width: DEVICE[device], maxWidth: "100%" }}>
                <iframe
                  key={`${loaded.id}-${nonce}`}
                  ref={frameRef}
                  src={loaded.previewUrl}
                  title={`${loaded.title} sandbox`}
                  sandbox="allow-scripts"
                  style={{ height: 520 }}
                />
              </div>
            ) : (
              <p className="mono dim" style={{ fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase" }}>
                enter a component slug to begin
              </p>
            )}
          </div>
          <div className="preview-console">
            {messages.length === 0 ? <span className="dim">sandbox idle</span> : null}
            {messages.map((message, i) => (
              <div key={i} className={message.startsWith("error") || message.startsWith("blocked") ? "err" : ""}>
                {message}
              </div>
            ))}
          </div>
        </div>
      </div>

      <aside style={{ display: "grid", gap: 12 }}>
        <div className="panel" style={{ padding: 16 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Recently published</div>
          <div style={{ display: "grid", gap: 4 }}>
            {suggestions.length === 0 ? <span className="dim" style={{ fontSize: 12.5 }}>Nothing published yet.</span> : null}
            {suggestions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setQuery(s.slug);
                  void load(s.slug);
                }}
                style={{
                  textAlign: "left",
                  background: loaded?.id === s.id ? "var(--bg-3)" : "transparent",
                  border: "1px solid transparent",
                  color: loaded?.id === s.id ? "var(--ink)" : "var(--ink-2)",
                  padding: "7px 8px",
                  borderRadius: 3,
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
        {loaded ? (
          <div className="panel" style={{ padding: 16 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Loaded</div>
            <dl className="kv" style={{ gridTemplateColumns: "1fr", gap: 10, fontSize: 12.5 }}>
              <div><dt>Author</dt><dd>{loaded.author.name}</dd></div>
              <div><dt>Technology</dt><dd>{loaded.technology}</dd></div>
              <div><dt>Licence</dt><dd>{loaded.license}</dd></div>
              <div><dt>Sandbox</dt><dd className="mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{loaded.previewUrl}</dd></div>
            </dl>
            <a className="btn btn-sm" href={loaded.pageUrl} style={{ marginTop: 12, width: "100%", justifyContent: "center" }}>open component page</a>
          </div>
        ) : null}
      </aside>

      <style>{`@media (max-width: 900px) { .playground-layout { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
