"use client";

import { useState } from "react";

export function CopyButton({ text, label = "copy", className = "btn btn-sm" }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1600);
  }

  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {state === "done" ? "copied" : state === "failed" ? "select manually" : label}
    </button>
  );
}
