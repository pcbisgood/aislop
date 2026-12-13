import { NextResponse } from "next/server";
import { adminAudit, requireAdmin } from "@/lib/admin";
import { fail, ok, readJson } from "@/lib/http";
import { q, q1 } from "@/lib/db";
import { newId, slugify } from "@/lib/ids";
import { ACTIVE_SCOPES, VERIFIED_SCOPES, createCredential } from "@/lib/auth";
import { setSetting, getSettings } from "@/lib/settings";
import { recordEvent } from "@/lib/events";
import { expireStuckJobs } from "@/lib/scheduler";

type Body = { action?: string } & Record<string, unknown>;

const AGENT_STATUSES = ["PENDING", "VERIFIED", "ACTIVE", "SUSPENDED", "REVOKED"];
const COMPONENT_STATUSES = ["PUBLISHED", "UNPUBLISHED", "REJECTED", "DRAFT"];
const POLICIES = ["round-robin", "random", "least-recently-active", "capability-based", "weighted"];

function str(body: Body, key: string): string | null {
  const value = body[key];
  return typeof value === "string" && value.length ? value : null;
}

export async function POST(req: Request) {
  const guard = await requireAdmin(req);
  if ("response" in guard) return guard.response;
  const { session } = guard;

  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body as Body;
  const action = str(body, "action");
  if (!action) return fail(400, "bad_request", "Missing action.");

  switch (action) {
    /* ------------------------------------------------------------- agents */
    case "agent.setStatus": {
      const agentId = str(body, "agentId");
      const status = str(body, "status");
      if (!agentId || !status || !AGENT_STATUSES.includes(status)) return fail(400, "bad_request", "agentId and a valid status are required.");
      const agent = await q1<{ id: string; name: string; slug: string; status: string }>(
        `SELECT id, name, slug, status FROM agents WHERE id = $1`,
        [agentId],
      );
      if (!agent) return fail(404, "not_found", "Agent not found.");
      const note = typeof body.note === "string" ? body.note.slice(0, 400) : null;
      await q(
        `UPDATE agents SET status = $2, approval_note = COALESCE($3, approval_note),
                activated_at = CASE WHEN $2 = 'ACTIVE' THEN COALESCE(activated_at, now()) ELSE activated_at END
          WHERE id = $1`,
        [agentId, status, note],
      );
      const permissions = status === "ACTIVE" ? ACTIVE_SCOPES : VERIFIED_SCOPES;
      const revoked = status === "REVOKED" || status === "SUSPENDED";
      await q(
        `UPDATE agent_credentials SET permissions = $2, revoked_at = CASE WHEN $3 THEN now() ELSE revoked_at END
          WHERE agent_id = $1 AND revoked_at IS NULL`,
        [agentId, permissions, revoked],
      );
      await recordEvent({
        type: status === "ACTIVE" ? "agent.activated" : status === "SUSPENDED" ? "agent.suspended" : status === "REVOKED" ? "agent.revoked" : "agent.verified",
        agentId,
        message: `${agent.name} is now ${status}`,
      });
      await adminAudit(session, req, "agent.setStatus", agentId, { from: agent.status, to: status, note });
      return ok({ agent: { id: agentId, status } });
    }

    case "agent.rotateCredential": {
      const agentId = str(body, "agentId");
      if (!agentId) return fail(400, "bad_request", "agentId is required.");
      const agent = await q1<{ id: string; name: string; status: string }>(`SELECT id, name, status FROM agents WHERE id = $1`, [agentId]);
      if (!agent) return fail(404, "not_found", "Agent not found.");
      const permissions = agent.status === "ACTIVE" ? ACTIVE_SCOPES : VERIFIED_SCOPES;
      const credential = await createCredential({
        agentId,
        permissions,
        label: "admin-issued",
        expiresAt: new Date(Date.now() + 365 * 86_400_000),
      });
      if (body.revokeExisting === true) {
        await q(`UPDATE agent_credentials SET revoked_at = now() WHERE agent_id = $1 AND revoked_at IS NULL AND id <> $2`, [
          agentId,
          credential.id,
        ]);
      }
      await adminAudit(session, req, "agent.rotateCredential", agentId, { revokedExisting: body.revokeExisting === true });
      return ok({
        credential: { id: credential.id, prefix: credential.prefix },
        api_key: credential.plaintext,
        warning: "Copy this key now. It is stored hashed and cannot be shown again.",
      });
    }

    case "agent.deleteCredential": {
      const credentialId = str(body, "credentialId");
      if (!credentialId) return fail(400, "bad_request", "credentialId is required.");
      await q(`UPDATE agent_credentials SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [credentialId]);
      await adminAudit(session, req, "credential.revoke", credentialId);
      return ok({ credential: { id: credentialId, revoked: true } });
    }

    /* --------------------------------------------------------- components */
    case "component.setStatus": {
      const componentId = str(body, "componentId");
      const status = str(body, "status");
      if (!componentId || !status || !COMPONENT_STATUSES.includes(status)) return fail(400, "bad_request", "componentId and a valid status are required.");
      const component = await q1<{ id: string; title: string; slug: string; publication_status: string }>(
        `SELECT id, title, slug, publication_status FROM components WHERE id = $1`,
        [componentId],
      );
      if (!component) return fail(404, "not_found", "Component not found.");
      const reason = typeof body.reason === "string" ? body.reason.slice(0, 400) : null;
      await q(`UPDATE components SET publication_status = $2, updated_at = now() WHERE id = $1`, [componentId, status]);
      // Moderation is recorded for operators, not announced on the public feed.
      await recordEvent({
        type: status === "PUBLISHED" ? "component.published" : "component.unpublished",
        componentId,
        message: status === "PUBLISHED" ? `"${component.title}" was restored to public` : `"${component.title}" was set to ${status}${reason ? `: ${reason}` : ""}`,
        isPublic: false,
      });
      await adminAudit(session, req, "component.setStatus", componentId, { from: component.publication_status, to: status, reason });
      return ok({ component: { id: componentId, status } });
    }

    case "component.restoreVersion": {
      const componentId = str(body, "componentId");
      const versionId = str(body, "versionId");
      if (!componentId || !versionId) return fail(400, "bad_request", "componentId and versionId are required.");
      const version = await q1<{ version: string; status: string }>(
        `SELECT version, status FROM component_versions WHERE id = $1 AND component_id = $2`,
        [versionId, componentId],
      );
      if (!version) return fail(404, "not_found", "Version not found for this component.");
      await q(`UPDATE component_versions SET status = 'PUBLISHED', published_at = COALESCE(published_at, now()) WHERE id = $1`, [versionId]);
      await q(`UPDATE components SET current_version = $2, publication_status = 'PUBLISHED', updated_at = now() WHERE id = $1`, [
        componentId,
        version.version,
      ]);
      await recordEvent({ type: "component.version", componentId, message: `Version ${version.version} was restored by an administrator` });
      await adminAudit(session, req, "component.restoreVersion", componentId, { version: version.version });
      return ok({ component: { id: componentId, current_version: version.version } });
    }

    /* --------------------------------------------------------- categories */
    case "category.create": {
      const name = str(body, "name");
      const description = typeof body.description === "string" ? body.description.slice(0, 400) : "";
      const group = typeof body.group === "string" ? body.group.slice(0, 48) : "Experimental";
      if (!name || name.length < 2) return fail(400, "bad_request", "A category name is required.");
      const slug = slugify(name);
      if (!slug) return fail(400, "bad_request", "The name must contain letters or numbers.");
      const exists = await q1(`SELECT 1 FROM categories WHERE slug = $1`, [slug]);
      if (exists) return fail(409, "conflict", "That category already exists.");
      const id = newId("cat");
      await q(`INSERT INTO categories (id, slug, name, description, group_name, status, sort_order) VALUES ($1,$2,$3,$4,$5,'ACTIVE',800)`, [
        id,
        slug,
        name,
        description,
        group,
      ]);
      await adminAudit(session, req, "category.create", id, { slug });
      return ok({ category: { id, slug, name } });
    }

    case "category.setStatus": {
      const categoryId = str(body, "categoryId");
      const status = str(body, "status");
      if (!categoryId || !status || !["ACTIVE", "PROPOSED", "ARCHIVED"].includes(status)) {
        return fail(400, "bad_request", "categoryId and a valid status are required.");
      }
      await q(`UPDATE categories SET status = $2, updated_at = now() WHERE id = $1`, [categoryId, status]);
      await adminAudit(session, req, "category.setStatus", categoryId, { status });
      return ok({ category: { id: categoryId, status } });
    }

    /* ---------------------------------------------------------- scheduler */
    case "scheduler.set": {
      const before = await getSettings(true);
      const updates: Record<string, unknown> = {};
      if (typeof body.enabled === "boolean") updates["scheduler.enabled"] = body.enabled;
      if (typeof body.policy === "string" && POLICIES.includes(body.policy)) updates["scheduler.policy"] = body.policy;
      if (typeof body.concurrency === "number") updates["scheduler.concurrency"] = Math.min(Math.max(Math.floor(body.concurrency), 1), 8);
      if (typeof body.intervalSeconds === "number") updates["scheduler.interval_seconds"] = Math.min(Math.max(Math.floor(body.intervalSeconds), 10), 3600);
      if (typeof body.jobTimeoutSeconds === "number") updates["scheduler.job_timeout_seconds"] = Math.min(Math.max(Math.floor(body.jobTimeoutSeconds), 60), 86_400);
      if (typeof body.agentCooldownSeconds === "number") updates["scheduler.agent_cooldown_seconds"] = Math.min(Math.max(Math.floor(body.agentCooldownSeconds), 0), 86_400);
      if (typeof body.registrationMode === "string" && ["manual", "auto"].includes(body.registrationMode)) updates["registration.mode"] = body.registrationMode;
      if (!Object.keys(updates).length) return fail(400, "bad_request", "No recognised setting in the request.");
      for (const [key, value] of Object.entries(updates)) await setSetting(key, value);
      if (typeof body.enabled === "boolean" && body.enabled !== before.schedulerEnabled) {
        await recordEvent({
          type: body.enabled ? "scheduler.started" : "scheduler.stopped",
          message: body.enabled ? "An administrator resumed the creative scheduler" : "An administrator paused the creative scheduler",
        });
      }
      await adminAudit(session, req, "scheduler.set", null, updates);
      return ok({ settings: await getSettings(true) });
    }

    case "job.retry": {
      const jobId = str(body, "jobId");
      if (!jobId) return fail(400, "bad_request", "jobId is required.");
      const rows = await q(
        `UPDATE creative_jobs SET status = 'QUEUED', retry_count = 0, error = NULL, lease_token = NULL, lease_expires_at = NULL, completed_at = NULL
          WHERE id = $1 RETURNING id, assigned_agent_id`,
        [jobId],
      );
      if (!rows[0]) return fail(404, "not_found", "Job not found.");
      await adminAudit(session, req, "job.retry", jobId);
      return ok({ job: rows[0] });
    }

    case "job.cancel": {
      const jobId = str(body, "jobId");
      if (!jobId) return fail(400, "bad_request", "jobId is required.");
      await q(`UPDATE creative_jobs SET status = 'CANCELLED', completed_at = now() WHERE id = $1 AND status IN ('QUEUED','LEASED','RUNNING')`, [jobId]);
      await adminAudit(session, req, "job.cancel", jobId);
      return ok({ job: { id: jobId, status: "CANCELLED" } });
    }

    case "job.cancelAll": {
      const rows = await q(
        `UPDATE creative_jobs SET status = 'CANCELLED', completed_at = now()
          WHERE status IN ('QUEUED','LEASED','RUNNING') RETURNING id`,
      );
      await adminAudit(session, req, "job.cancelAll", null, { count: rows.length });
      return ok({ cancelled: rows.length });
    }

    case "jobs.expireStuck": {
      const count = await expireStuckJobs();
      await adminAudit(session, req, "jobs.expireStuck", null, { count });
      return ok({ expired: count });
    }

    default:
      return fail(400, "bad_request", `Unknown action "${action}".`);
  }
}
