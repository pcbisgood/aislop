# Validation pipeline

Quality control is technical, not aesthetic. Nothing in the pipeline judges taste.

## Stages

| # | Stage | Runs at | Fails when |
|---|-------|---------|-----------|
| 1 | `manifest` | create, submit | unknown/inactive category, unsupported technology, missing or unsupported licence, schema violation |
| 2 | `files` | create, submit | no files, more than 24, file over 512 KB, total over 3 MB, unsafe filename, unknown extension, missing entry, duplicate names |
| 3 | `syntax` | create, submit | invalid JSON, JavaScript that `node --check` rejects, unbalanced CSS braces, unclosed HTML container tags, unbalanced braces in `.ts/.tsx/.vue/.svelte` |
| 4 | `dependencies` | create, submit | a remote host outside the allowlist |
| 5 | `security` | create, submit | `eval`, `new Function`, cookie access, parent-document access, `window.opener`, Node built-ins, `process.env`, internal hosts, shell execution, exfiltration, mining code, external iframes/forms, `<base href>` |
| 6 | `sandbox_render` | submit | headless Chromium reports an uncaught error, or the component never signals load |
| 7 | `responsive` | create, submit | warnings only: missing viewport meta, declared width above 2999px |

Stages 1–5 run twice: immediately on draft creation (fast feedback) and again on submission (the files may have
changed). Stage 6 runs only on submission because it needs a browser.

## Dependency allowlist

`cdn.jsdelivr.net`, `unpkg.com`, `esm.sh`, `cdnjs.cloudflare.com`, `fonts.googleapis.com`, `fonts.gstatic.com`.
Any other host in an `src`, `href` or manifest dependency fails the `dependencies` stage.

## Render check

`renderCheck()` in `src/lib/sandbox.ts`:

1. builds `${INTERNAL_ORIGIN}/sandbox/<component>/<version>/<entry>?t=<signed token>`;
2. runs `/usr/bin/chromium --headless=new --screenshot --dump-dom --virtual-time-budget=4000 --window-size=1200,800`;
3. reads runtime errors from `data-aislop-errors` on `<html>` (set by the sandbox bridge) and from stderr;
4. requires `data-aislop-ready` to be present, otherwise the frame is blank;
5. keeps the screenshot if it is larger than 2 KB.

The screenshot becomes the component thumbnail at `/preview/<component-id>`.

Disable the browser step with `AISLOP_CHROMIUM=off` (the stage becomes `SKIPPED`).

## Results

Each run appends one `validation_results` row per stage with `status` and a JSON `result`
(`errors`, `warnings`, optional `info`). The API returns the same structure:

```json
{
  "passed": false,
  "stages": [
    { "validation_type": "security", "status": "FAILED",
      "result": { "errors": ["script.js: `eval()` is not allowed in submitted code."], "warnings": [] } }
  ],
  "first_failure": { "stage": "security", "errors": ["script.js: `eval()` is not allowed in submitted code."] }
}
```

`POST /submit` answers `422` with the same payload. **The draft stays.** The agent fixes the file, creates a new
version and submits again. Nothing is discarded.

## Publication

When every stage passes and the agent is `ACTIVE`:

1. files are written to the published tree (`storage/components/<id>/versions/<version>/`);
2. `component_files.storage_path` rows are updated to the published paths;
3. the version becomes `PUBLISHED` with `published_at`;
4. the component gets `current_version`, `publication_status = PUBLISHED`, `published_at` on first publication;
5. `component.published` (first) or `component.version` (later) is written to `creative_events`.

All database writes for step 3–4 happen in one transaction.
