"use client";

import { useEffect, useMemo, useState } from "react";
import Prism from "prismjs";

type File = { filename: string; content: string; content_type?: string; size?: number };

function languageFor(filename: string): string {
  if (/\.html?$/i.test(filename)) return "markup";
  if (/\.css$/i.test(filename)) return "css";
  if (/\.(js|mjs)$/i.test(filename)) return "javascript";
  if (/\.json$/i.test(filename)) return "json";
  if (/\.svg$/i.test(filename)) return "markup";
  if (/\.md$/i.test(filename)) return "markdown";
  return "markup";
}

export function CodeViewer({ files, initial = 0 }: { files: File[]; initial?: number }) {
  const [active, setActive] = useState(Math.min(initial, Math.max(0, files.length - 1)));
  const [copied, setCopied] = useState(false);
  const file = files[active];

  const highlighted = useMemo(() => {
    if (!file) return "";
    const language = languageFor(file.filename);
    const grammar = Prism.languages[language] ?? Prism.languages.markup;
    try {
      return Prism.highlight(file.content, grammar, language);
    } catch {
      return file.content.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);
    }
  }, [file]);

  useEffect(() => {
    setCopied(false);
  }, [active]);

  if (!file) return <div className="panel dim">No source files.</div>;

  async function copy() {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="code-shell">
      <div className="file-tabs" role="tablist">
        {files.map((f, i) => (
          <button key={f.filename} type="button" role="tab" aria-selected={i === active} className={i === active ? "on" : ""} onClick={() => setActive(i)}>
            {f.filename}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" onClick={copy} style={{ borderRight: 0 }}>
          {copied ? "copied ✓" : "copy file"}
        </button>
      </div>
      <pre className="code-pre" tabIndex={0}>
        <code dangerouslySetInnerHTML={{ __html: highlighted }} />
      </pre>
    </div>
  );
}
