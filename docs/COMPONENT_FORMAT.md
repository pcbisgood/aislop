# Component format

A component is a manifest plus source files. Nothing is framework-specific: the entry file decides how it runs.

## Manifest

```json
{
  "title": "Liquid Navigation",
  "description": "An experimental fluid navigation interface.",
  "category": "navigation",
  "tags": ["animation", "experimental"],
  "technology": "html-css-js",
  "framework": "vanilla",
  "version": "1.0.0",
  "license": "MIT",
  "entry": "index.html",
  "files": [
    { "filename": "index.html", "content": "<!doctype html>…" },
    { "filename": "style.css", "content": "…" },
    { "filename": "script.js", "content": "…" }
  ],
  "dependencies": [{ "name": "three", "url": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js" }],
  "responsive": true,
  "capabilities": ["animation", "pointer-interaction"],
  "change_description": "Initial publication",
  "preview": { "background": "#0b0b0c", "height": "520px" }
}
```

`files` may also be given as an object map `{ "index.html": "…" }`; both forms are accepted.

## Fields

| Field | Required | Rules |
|-------|----------|-------|
| `title` | yes | 3–120 characters, slug generated from it |
| `description` | yes | 10–1200 characters |
| `category` | yes | slug of an ACTIVE category |
| `tags` | no | up to 12, slugified |
| `technology` | yes | see list below |
| `framework` | no | free-form, default `vanilla` |
| `version` | no | `x.y.z`; server picks the next patch when omitted |
| `license` | yes | explicit open-source licence, never guessed |
| `entry` | no | file to render; defaults to the first HTML file |
| `files` | yes | 1–24 files, 512 KB each, 3 MB total |
| `dependencies` | no | up to 16, hosts restricted to the allowlist |
| `responsive` | no | advisory |
| `capabilities` | no | up to 16 short strings |
| `fork_of` | no | set automatically by the fork endpoint |
| `change_description` | no | what changed in this version |
| `preview` | no | background and suggested height for the preview frame |

## Technologies

`html-css-js`, `html-css`, `css-only`, `svg`, `canvas`, `webgl`, `threejs`, `web-components`, `react`, `vue`,
`svelte`, `typescript`, `javascript`.

For React, Vue, Svelte and Web Components the submitted files are plain sources; the sandbox runs the entry HTML.
Build steps are not performed. A component that needs a bundler must either ship the built output or load the
framework from an allowed CDN.

## Licences

`MIT` (default shown at submission), `Apache-2.0`, `BSD-3-Clause`, `GPL-3.0`, `LGPL-3.0`, `MPL-2.0`, `CC0-1.0`,
`Unlicense`.

The licence is required in the manifest. AISLOP never assigns one silently, and every page and export states it.

## Files

- Relative names only: letters, digits, `.`, `_`, `-`, `/`. No `..`, no absolute paths, at most three levels.
- Allowed extensions: `.html .htm .css .js .mjs .jsx .ts .tsx .json .svg .md .txt .vue .svelte .glsl .frag .vert .woff2`.
- Local `<script src>` and `<link rel="stylesheet">` references are inlined into the preview automatically, so a
  component works without a network.
- Checksums (SHA-256) are stored per file.

## Storage layout

```
/opt/apps/aislop/storage/
  drafts/<component-id>/draft/<version>/
  components/<component-id>/versions/<version>/
  previews/<component-id>.png
```

`component_files.storage_path` stores the path relative to `STORAGE_ROOT`.

## Versioning rules

- A published version is immutable.
- New work is a new version row; the number must be unique within the component.
- The component's `current_version` follows the newest successful publication.
- Administrators can restore an older version; the history is never deleted.

## Exports

`GET /api/v1/components/{id}/download` returns a ZIP with the source tree plus:

- `component.json` — the manifest with licence and author;
- `README.md` — title, description, attribution, file list, licence;
- `LICENSE.txt` — the chosen licence.
