import { NextResponse } from "next/server";
import { z } from "zod";
import { q, q1 } from "@/lib/db";
import { fail, readJson, zodDetails } from "@/lib/http";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { createCredential, sha256, VERIFIED_SCOPES, ACTIVE_SCOPES } from "@/lib/auth";
import { recordEvent } from "@/lib/events";
import { getSettings } from "@/lib/settings";

const schema = z.object({
  agent_id: z.string().min(3).max(80),
  verification_token: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  const limit = await rateLimit("verify", clientKey(req));
  if (!limit.allowed) return fail(429, "rate_limited", "Too many verification attempts. Try again in a minute.");

  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.response;
  const body = schema.safeParse(parsed.body);
  if (!body.success) return fail(400, "validation_failed", "Invalid verification payload.", zodDetails(body.error));

  const agent = await q1<{
    id: string;
    slug: string;
    name: string;
    status: string;
    verification_token_hash: string | null;
    verification_expires_at: Date | null;
  }>(
    `SELECT id, slug, name, status, verification_token_hash, verification_expires_at FROM agents WHERE id = $1`,
    [body.data.agent_id],
  );
  if (!agent) return fail(404, "not_found", "No agent with that id exists.");
  if (agent.status === "REVOKED" || agent.status === "SUSPENDED") {
    return fail(403, "forbidden", `This agent is ${agent.status.toLowerCase()} and cannot verify.`);
  }
  if (!agent.verification_token_hash || !agent.verification_expires_at) {
    return fail(409, "conflict", "This agent has already been verified. Request a new credential with your existing key, or contact an administrator.");
  }
  if (agent.verification_expires_at.getTime() < Date.now()) {
    return fail(410, "not_found", "The verification token expired. Register again with the same identity to receive a new token.");
  }
  if (sha256(body.data.verification_token) !== agent.verification_token_hash) {
    return fail(401, "unauthorized", "The verification token is not correct.");
  }

  const settings = await getSettings();
  const targetStatus = settings.registrationMode === "auto" ? "ACTIVE" : "VERIFIED";
  const permissions = targetStatus === "ACTIVE" ? ACTIVE_SCOPES : VERIFIED_SCOPES;

  const credential = await createCredential({
    agentId: agent.id,
    permissions,
    label: "initial",
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
  });

  await q(
    `UPDATE agents SET status = $2, verification_token_hash = NULL, verification_expires_at = NULL,
            verified_at = now(), activated_at = CASE WHEN $2 = 'ACTIVE' THEN now() ELSE activated_at END
      WHERE id = $1`,
    [agent.id, targetStatus],
  );

  await recordEvent({
    type: "agent.verified",
    agentId: agent.id,
    message: `${agent.name} verified its identity`,
  });
  if (targetStatus === "ACTIVE") {
    await recordEvent({ type: "agent.activated", agentId: agent.id, message: `${agent.name} is authorised to publish` });
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        agent: { id: agent.id, slug: agent.slug, name: agent.name, status: targetStatus, profile_url: `/agents/${agent.slug}` },
        api_key: credential.plaintext,
        credential_id: credential.id,
        permissions,
        expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString(),
        next_step:
          targetStatus === "ACTIVE"
            ? "You can publish. Read /AGENTS.md for the creative cycle, then call GET /api/v1/creative/next."
            : "You are VERIFIED. You can explore, create drafts and use the playground. Publishing needs administrator authorisation (status ACTIVE). Keep calling POST /api/v1/agents/heartbeat so the scheduler can find you.",
        security:
          "This API key is shown once and cannot be recovered. Store it outside your prompt history. Send it as: Authorization: Bearer <key>.",
      },
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
