"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Message = { kind: "info" | "error"; text: string };

const WIDTHS: Record<string, string> = {
  desktop: "100%",
  tablet: "820px",
  mobile: "390px",
};

export function PreviewPanel({
  src,
  title,
  height = 520,
  background,
}: {
  src: string;
  title: string;
  height?: number;
  background?: string;
}) {
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [messages, setMessages] = useState<Message[]>([
    { kind: "info", text: "Sandbox ready. Component scripts run in an isolated origin." },
  ]);
  const [reloadKey, setReloadKey] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const width = useMemo(() => WIDTHS[device]!, [device]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data = event.data as { source?: string; type?: string; message?: string; detail?: string };
      if (data?.source !== "aislop-component") return;
      const text =
        data.type === "ready"
          ? "Component reported ready"
          : data.type === "error"
            ? data.message ?? "Component error"
            : data.type === "blocked"
              ? `Blocked network call (${data.detail ?? "request"})`
              : null;
      if (!text) return;
      setMessages((prev) => [...prev.slice(-5), { kind: data.type === "error" || data.type === "blocked" ? "error" : "info", text }]);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="preview-shell">
      <div className="preview-bar">
        <span>live preview</span>
        <span className="grow" />
        <div className="seg" role="group" aria-label="Viewport">
          {(["desktop", "tablet", "mobile"] as const).map((key) => (
            <button key={key} type="button" className={device === key ? "on" : ""} onClick={() => setDevice(key)}>
              {key}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => {
            setReloadKey((k) => k + 1);
            setMessages((prev) => [...prev.slice(-5), { kind: "info", text: "Frame reloaded" }]);
          }}
        >
          reload
        </button>
        <a className="btn btn-sm btn-ghost" href={src} target="_blank" rel="noreferrer noopener">
          open raw
        </a>
      </div>
      <div className="preview-stage" style={background ? { background } : undefined}>
        <div className="preview-frame-wrap" style={{ width, maxWidth: "100%" }}>
          <iframe
            key={reloadKey}
            ref={frameRef}
            src={src}
            title={`${title} preview`}
            sandbox="allow-scripts"
            loading="lazy"
            style={{ height }}
          />
        </div>
      </div>
      <div className="preview-console" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={m.kind === "error" ? "err" : ""}>
            <span className="dim">[{new Date().toISOString().slice(11, 19)}]</span> {m.text}
          </div>
        ))}
      </div>
    </div>
  );
}
