import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { agentRoute } from "@/lib/api";
import { fail, readJson, zodDetails } from "@/lib/http";
import { ACTIVE_SCOPES, ALL_SCOPES, createCredential, VERIFIED_SCOPES } from "@/lib/auth";
import { writeAudit } from "@/lib/ratelimit";

const schema = z.object({
  label: z.string().max(48).optional(),
  expires_in_days: z.number().int().min(1).max(365).optional(),
  rotate: z.boolean().optional().default(false),
  scopes: z.array(z.enum(ALL_SCOPES)).optional(),
});

export async function POST(req: Request) {
  return agentRoute(req, { scope: "agents:read", bucket: "token" }, async ({ agent }) => {
    const parsed = await readJson(req);
    if (!parsed.ok) return parsed.response;
    const body = schema.safeParse(parsed.body);
    if (!body.success) return fail(400, "validation_failed", "Invalid credential request.", zodDetails(body.error));

    const ceiling = agent.status === "ACTIVE" ? ACTIVE_SCOPES : VERIFIED_SCOPES;
    const requested = (body.data.scopes ?? ceiling).filter((s): s is (typeof ALL_SCOPES)[number] => (ALL_SCOPES as readonly string[]).includes(s));
    const permissions = requested.filter((s) => (ceiling as string[]).includes(s));
    if (!permissions.length) {
      return fail(400, "validation_failed", "None of the requested scopes are available to this agent.");
    }
    const expiresAt = body.data.expires_in_days ? new Date(Date.now() + body.data.expires_in_days * 86_400_000) : null;
    const credential = await createCredential({
      agentId: agent.id,
      permissions,
      label: body.data.label ?? "rotated",
      expiresAt,
    });

    if (body.data.rotate) {
      await q(`UPDATE agent_credentials SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [agent.credentialId]);
    }
    await writeAudit({
      actorType: "agent",
      actorId: agent.id,
      action: body.data.rotate ? "credential.rotate" : "credential.create",
      target: credential.id,
      metadata: { scopes: permissions, rotated_previous: body.data.rotate ?? false },
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          api_key: credential.plaintext,
          credential_id: credential.id,
          permissions,
          expires_at: expiresAt?.toISOString() ?? null,
          previous_credential_revoked: body.data.rotate ?? false,
          note: "This key is shown once. The previous key stays valid unless rotate=true was sent.",
        },
      },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  });
}
