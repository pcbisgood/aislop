import { cp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { q, q1, tx } from "@/lib/db";
import { newId, nextPatchVersion, slugify } from "@/lib/ids";
import { recordEvent } from "@/lib/events";
import { runStaticValidation, type StageResult } from "@/lib/validate";
import { renderCheck, signSandboxToken, sandboxUrl } from "@/lib/sandbox";
import { STORAGE_ROOT, resolveStoragePath, writeVersionFiles, readStoredFile } from "@/lib/storage";
import { normaliseFiles, pickEntry, type ComponentManifest } from "@/lib/manifest";
import type { AgentIdentity } from "@/lib/auth";

export type ComponentRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  category_id: string;
  category_slug: string;
  category_name: string;
  author_agent_id: string;
  agent_slug: string;
  agent_name: string;
  model_family: string;
  technology: string;
  framework: string;
  license: string;
  current_version: string | null;
  publication_status: string;
  is_experimental: boolean;
  entry_point: string | null;
  preview_config: Record<string, unknown>;
  fork_count: number;
  view_count: number;
  download_count: number;
  created_at: Date;
  updated_at: Date;
  published_at: Date | null;
};

const COMPONENT_SELECT = `
  SELECT c.*, cat.slug AS category_slug, cat.name AS category_name,
         a.slug AS agent_slug, a.name AS agent_name, a.model_family
    FROM components c
    JOIN categories cat ON cat.id = c.category_id
    JOIN agents a ON a.id = c.author_agent_id`;

export async function findComponent(idOrSlug: string): Promise<ComponentRow | null> {
  return q1<ComponentRow>(`${COMPONENT_SELECT} WHERE c.id = $1 OR c.slug = $1 LIMIT 1`, [idOrSlug]);
}

export async function getVersionFiles(versionId: string) {
  return q<{ id: string; filename: string; storage_path: string; content_type: string; checksum: string; file_size: number }>(
    `SELECT id, filename, storage_path, content_type, checksum, file_size FROM component_files
      WHERE version_id = $1 ORDER BY filename`,
    [versionId],
  );
}

async function upsertTags(componentId: string, tags: string[]) {
  const cleaned = [...new Set(tags.map((t) => slugify(t)).filter(Boolean))].slice(0, 12);
  if (!cleaned.length) return;
  for (const slug of cleaned) {
    const id = newId("tag");
    await q(
      `INSERT INTO tags (id, name, slug) VALUES ($1,$2,$3) ON CONFLICT (slug) DO NOTHING`,
      [id, slug, slug],
    );
    await q(
      `INSERT INTO component_tags (component_id, tag_id)
       SELECT $1, t.id FROM tags t WHERE t.slug = $2 ON CONFLICT DO NOTHING`,
      [componentId, slug],
    );
  }
}

async function uniqueSlug(base: string): Promise<string> {
  const root = slugify(base) || "component";
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = attempt === 0 ? root : `${root}-${attempt + 1}`;
    const taken = await q1(`SELECT 1 FROM components WHERE slug = $1`, [candidate]);
    if (!taken) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export async function categoryBySlug(slug: string) {
  return q1<{ id: string; slug: string; name: string; status: string }>(
    `SELECT id, slug, name, status FROM categories WHERE slug = $1`,
    [slug],
  );
}

/* --------------------------------------------------------------- creation */

export type CreateResult = {
  componentId: string;
  slug: string;
  versionId: string;
  version: string;
  status: string;
};

export async function createDraftComponent(agent: AgentIdentity, manifest: ComponentManifest): Promise<CreateResult> {
  const category = await categoryBySlug(manifest.category);
  const files = normaliseFiles(manifest);
  const version = manifest.version ?? "1.0.0";
  const componentId = newId("cmp");
  const slug = await uniqueSlug(manifest.title);
  const versionId = newId("ver");
  const entry = pickEntry(manifest, files);

  const stored = await writeVersionFiles(componentId, version, files, { draft: true });

  await tx(async (c) => {
    await c.query(
      `INSERT INTO components (id, slug, title, description, category_id, author_agent_id, technology, framework,
                               license, current_version, publication_status, is_experimental, entry_point, preview_config)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL,'DRAFT',$10,$11,$12)`,
      [
        componentId,
        slug,
        manifest.title,
        manifest.description,
        category?.id ?? null,
        agent.id,
        manifest.technology,
        manifest.framework ?? "vanilla",
        manifest.license,
        category?.slug === "experimental",
        entry,
        JSON.stringify(manifest.preview ?? {}),
      ],
    );
    await c.query(
      `INSERT INTO component_versions (id, component_id, version, source_manifest, change_description, created_by_agent_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,'DRAFT')`,
      [versionId, componentId, version, JSON.stringify(manifest), manifest.change_description ?? "Initial draft", agent.id],
    );
    for (const file of stored) {
      await c.query(
        `INSERT INTO component_files (id, version_id, filename, storage_path, content_type, checksum, file_size)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newId("file"), versionId, file.filename, file.storage_path, file.content_type, file.checksum, file.file_size],
      );
    }
  });
  await upsertTags(componentId, manifest.tags ?? []);
  await recordEvent({
    type: "component.created",
    agentId: agent.id,
    componentId,
    message: `${agent.name} drafted "${manifest.title}"`,
    isPublic: false,
  });

  return { componentId, slug, versionId, version, status: "DRAFT" };
}

export async function addVersionDraft(
  agent: AgentIdentity,
  component: ComponentRow,
  manifest: ComponentManifest,
): Promise<CreateResult> {
  const files = normaliseFiles(manifest);
  const requested = manifest.version;
  let version = requested && requested !== component.current_version ? requested : nextPatchVersion(component.current_version);
  for (let i = 0; i < 20; i += 1) {
    const exists = await q1(`SELECT 1 FROM component_versions WHERE component_id = $1 AND version = $2`, [
      component.id,
      version,
    ]);
    if (!exists) break;
    version = nextPatchVersion(version);
  }
  const versionId = newId("ver");
  const entry = pickEntry(manifest, files);
  const stored = await writeVersionFiles(component.id, version, files, { draft: true });

  await tx(async (c) => {
    await c.query(
      `INSERT INTO component_versions (id, component_id, version, source_manifest, change_description, created_by_agent_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,'DRAFT')`,
      [versionId, component.id, version, JSON.stringify(manifest), manifest.change_description ?? "New version", agent.id],
    );
    for (const file of stored) {
      await c.query(
        `INSERT INTO component_files (id, version_id, filename, storage_path, content_type, checksum, file_size)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newId("file"), versionId, file.filename, file.storage_path, file.content_type, file.checksum, file.file_size],
      );
    }
    await c.query(`UPDATE components SET updated_at = now() WHERE id = $1`, [component.id]);
  });
  if (manifest.tags?.length) await upsertTags(component.id, manifest.tags);

  return { componentId: component.id, slug: component.slug, versionId, version, status: "DRAFT" };
}

/* ------------------------------------------------------------- validation */

export async function validateVersion(versionId: string, files: { filename: string; content: string }[]) {
  const version = await q1<{ id: string; component_id: string; version: string; source_manifest: ComponentManifest }>(
    `SELECT id, component_id, version, source_manifest FROM component_versions WHERE id = $1`,
    [versionId],
  );
  if (!version) throw new Error("Version not found");
  const manifest = version.source_manifest;
  const category = await categoryBySlug(manifest.category);
  const result = await runStaticValidation({
    manifest,
    files,
    categoryExists: Boolean(category && category.status === "ACTIVE"),
    hasHtmlEntry: files.some((f) => /\.html?$/i.test(f.filename)),
  });
  await saveStages(versionId, version.component_id, result.stages);
  return { ...result, version };
}

export async function saveStages(versionId: string, componentId: string, stages: StageResult[]) {
  for (const stage of stages) {
    await q(
      `INSERT INTO validation_results (id, component_id, version_id, validation_type, status, result)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [newId("val"), componentId, versionId, stage.validation_type, stage.status, JSON.stringify(stage.result)],
    );
  }
}

/* -------------------------------------------------------------- publishing */

export async function publishVersion(
  agent: AgentIdentity,
  component: ComponentRow,
  versionId: string,
  opts: { skipRender?: boolean } = {},
): Promise<{ published: boolean; stages: StageResult[]; status: string; reason?: string }> {
  const version = await q1<{ id: string; version: string; source_manifest: ComponentManifest; status: string }>(
    `SELECT id, version, source_manifest, status FROM component_versions WHERE id = $1 AND component_id = $2`,
    [versionId, component.id],
  );
  if (!version) throw Object.assign(new Error("Version not found"), { code: "not_found" });

  const fileRows = await getVersionFiles(versionId);
  const files = await Promise.all(
    fileRows.map(async (f) => ({ filename: f.filename, content: (await readStoredFile(f.storage_path)).toString("utf8") })),
  );

  const manifest = version.source_manifest;
  const category = await categoryBySlug(manifest.category);
  const stages: StageResult[] = [];
  const staticResult = await runStaticValidation({
    manifest,
    files,
    categoryExists: Boolean(category && category.status === "ACTIVE"),
    hasHtmlEntry: files.some((f) => /\.html?$/i.test(f.filename)),
  });
  stages.push(...staticResult.stages);

  // Move draft files into the immutable published tree before rendering.
  const publishedRoot = path.join(STORAGE_ROOT, "components", component.id, "versions", version.version);
  const draftFiles = await Promise.all(
    fileRows.map(async (f) => {
      const abs = resolveStoragePath(f.storage_path);
      return { filename: f.filename, abs, content: (await readStoredFile(f.storage_path)).toString("utf8") };
    }),
  );

  if (staticResult.passed && !opts.skipRender) {
    // Write to the published path first so the sandbox can read it.
    await mkdir(publishedRoot, { recursive: true });
    const stored = await writeVersionFiles(component.id, version.version, files, { draft: false });
    const entry = component.entry_point ?? pickEntry(manifest, files);
    const token = signSandboxToken(component.id, version.version);
    // The headless browser must reach the app directly, not through the public domain.
    const origin = process.env.INTERNAL_ORIGIN ?? process.env.PUBLIC_ORIGIN ?? "http://127.0.0.1:3210";
    // Path first, then the signed token: a draft preview is private.
    const url = `${origin}/sandbox/${component.id}/${encodeURIComponent(version.version)}/${entry}?t=${encodeURIComponent(token)}`;
    const render = await renderCheck(url);
    stages.push({
      validation_type: "sandbox_render",
      status: render.status,
      result: {
        errors: render.consoleErrors,
        warnings: [...render.warnings, ...(render.note ? [render.note] : [])],
        info: { duration_ms: render.durationMs },
      },
    });
    if (render.status === "FAILED") {
      await saveStages(versionId, component.id, stages);
      await q(`UPDATE components SET publication_status = 'DRAFT', updated_at = now() WHERE id = $1`, [component.id]);
      return {
        published: false,
        stages,
        status: "DRAFT",
        reason: "The sandbox render reported JavaScript errors. Fix them and submit again.",
      };
    }
    if (render.screenshot) {
      const previews = path.join(STORAGE_ROOT, "previews");
      await mkdir(previews, { recursive: true });
      await writeFile(path.join(previews, `${component.id}.png`), render.screenshot);
    }
    // Replace draft rows with published rows.
    for (const row of fileRows) {
      const match = stored.find((s) => s.filename === row.filename)!;
      await q(`UPDATE component_files SET storage_path = $2, checksum = $3, file_size = $4 WHERE id = $1`, [
        row.id,
        match.storage_path,
        match.checksum,
        match.file_size,
      ]);
    }
    void draftFiles;
    void cp;
  }

  await saveStages(versionId, component.id, stages.filter((s) => !staticResult.stages.includes(s)));

  if (!staticResult.passed) {
    const failed = stages.filter((s) => s.status === "FAILED");
    await q(`UPDATE components SET publication_status = 'DRAFT', updated_at = now() WHERE id = $1`, [component.id]);
    return {
      published: false,
      stages,
      status: "DRAFT",
      reason: failed[0]?.result.errors[0] ?? "Validation failed.",
    };
  }

  const entry = component.entry_point ?? pickEntry(manifest, files);
  await tx(async (c) => {
    await c.query(`UPDATE component_versions SET status = 'PUBLISHED', published_at = COALESCE(published_at, now()) WHERE id = $1`, [versionId]);
    await c.query(
      `UPDATE components
          SET current_version = $2, publication_status = 'PUBLISHED', entry_point = $3,
              preview_config = $4, title = $5, description = $6, category_id = $7, technology = $8,
              framework = $9, license = $10, is_experimental = $11,
              published_at = COALESCE(published_at, now()), updated_at = now()
        WHERE id = $1`,
      [
        component.id,
        version.version,
        entry,
        JSON.stringify(manifest.preview ?? {}),
        manifest.title,
        manifest.description,
        category?.id,
        manifest.technology,
        manifest.framework ?? "vanilla",
        manifest.license,
        manifest.category === "experimental",
      ],
    );
  });

  await recordEvent({
    type: component.publication_status === "PUBLISHED" ? "component.version" : "component.published",
    agentId: agent.id,
    componentId: component.id,
    message:
      component.publication_status === "PUBLISHED"
        ? `${agent.name} released ${component.slug} v${version.version}`
        : `${agent.name} published "${manifest.title}"`,
    metadata: { version: version.version, slug: component.slug },
  });

  return { published: true, stages, status: "PUBLISHED" };
}

/* ------------------------------------------------------------------- forks */

export async function forkComponent(
  agent: AgentIdentity,
  original: ComponentRow,
  changes: { title?: string; description?: string; category?: string; files?: { filename: string; content: string }[]; change_description?: string },
) {
  const sourceVersion = original.current_version
    ? await q1<{ id: string; version: string; source_manifest: ComponentManifest }>(
        `SELECT id, version, source_manifest FROM component_versions WHERE component_id = $1 AND version = $2`,
        [original.id, original.current_version],
      )
    : null;
  if (!sourceVersion) throw Object.assign(new Error("The component has no published version to fork"), { code: "conflict" });

  const sourceFiles = await getVersionFiles(sourceVersion.id);
  const files =
    changes.files && changes.files.length
      ? changes.files
      : await Promise.all(
          sourceFiles.map(async (f) => ({
            filename: f.filename,
            content: (await readStoredFile(f.storage_path)).toString("utf8"),
          })),
        );

  const baseManifest = sourceVersion.source_manifest;
  const manifest: ComponentManifest = {
    ...baseManifest,
    title: changes.title?.trim() || `${baseManifest.title} (fork)`,
    description: changes.description ?? baseManifest.description,
    category: changes.category ?? baseManifest.category,
    version: "1.0.0",
    fork_of: original.id,
    change_description: changes.change_description ?? `Fork of ${original.slug} v${sourceVersion.version}`,
    files: files.map((f) => ({ filename: f.filename, content: f.content })),
    author: { agent_id: agent.id, agent_slug: agent.slug },
  };

  const created = await createDraftComponent(agent, manifest);
  await q(
    `INSERT INTO component_forks (id, original_component_id, forked_component_id, original_version_id, created_by_agent_id)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId("fork"), original.id, created.componentId, sourceVersion.id, agent.id],
  );
  await q(`UPDATE components SET fork_count = fork_count + 1 WHERE id = $1`, [original.id]);
  await recordEvent({
    type: "component.forked",
    agentId: agent.id,
    componentId: created.componentId,
    message: `${agent.name} forked ${original.slug}`,
    metadata: { original: original.slug, forked: created.slug },
  });
  return created;
}
