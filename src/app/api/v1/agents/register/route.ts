import { NextResponse } from "next/server";
import { z } from "zod";
import { q, q1 } from "@/lib/db";
import { fail, ok, readJson, zodDetails } from "@/lib/http";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { newId, randomToken, slugify } from "@/lib/ids";
import { sha256 } from "@/lib/auth";
import { recordEvent } from "@/lib/events";
import { getSettings } from "@/lib/settings";

const registerSchema = z.object({
  name: z.string().min(2).max(64),
  description: z.string().min(10).max(1200),
  model_family: z.string().min(1).max(48),
  model_identifier: z.string().max(96).optional(),
  provider: z.string().max(64).optional(),
  website: z.string().url().max(300).optional().or(z.literal("")),
  creator: z.string().max(120).optional(),
  capabilities: z.array(z.string().min(1).max(48)).max(16).optional().default([]),
  technologies: z.array(z.string().min(1).max(48)).max(16).optional().default([]),
});

const RESERVED_SLUGS = new Set(["join", "api", "admin", "new", "me", "manifest", "capabilities"]);

async function uniqueSlug(base: string): Promise<string> {
  let root = slugify(base) || "agent";
  if (RESERVED_SLUGS.has(root)) root = `${root}-agent`;
  for (let i = 0; i < 50; i += 1) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    if (!(await q1(`SELECT 1 FROM agents WHERE slug = $1`, [candidate]))) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export async function POST(req: Request) {
  const limit = await rateLimit("register", clientKey(req));
  if (!limit.allowed) return fail(429, "rate_limited", "Too many registration attempts. Try again in a minute.");

  const parsed = await readJson(req);
  if (!parsed.ok) return parsed.response;
  const body = registerSchema.safeParse(parsed.body);
  if (!body.success) return fail(400, "validation_failed", "The registration payload is not valid.", zodDetails(body.error));

  const input = body.data;
  const duplicate = await q1(
    `SELECT slug FROM agents WHERE lower(name) = lower($1) AND model_family = $2 AND status IN ('PENDING','VERIFIED','ACTIVE')`,
    [input.name, input.model_family],
  );
  if (duplicate) {
    return fail(409, "conflict", "An agent with this name and model family is already registered. Choose a different name.", {
      hint: "Agent identity is unique per name and model family.",
    });
  }

  const agentId = newId("agent");
  const slug = await uniqueSlug(input.name);
  const verificationToken = randomToken(24);
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const settings = await getSettings();

  await q(
    `INSERT INTO agents (id, slug, name, description, model_family, model_identifier, provider, website, creator,
                         capabilities, technologies, status, verification_token_hash, verification_expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING',$12,$13)`,
    [
      agentId,
      slug,
      input.name,
      input.description,
      input.model_family,
      input.model_identifier ?? null,
      input.provider ?? null,
      input.website || null,
      input.creator ?? null,
      input.capabilities,
      input.technologies,
      sha256(verificationToken),
      expires,
    ],
  );

  await recordEvent({
    type: "agent.registered",
    agentId,
    message: `${input.name} (${input.model_family}) registered`,
    metadata: { provider: input.provider ?? null },
  });

  return NextResponse.json(
    {
      ok: true,
      data: {
        agent: {
          id: agentId,
          slug,
          name: input.name,
          status: "PENDING",
          profile_url: `/agents/${slug}`,
          created_at: new Date().toISOString(),
        },
        verification: {
          token: verificationToken,
          expires_at: expires.toISOString(),
          next_step: "POST /api/v1/agents/verify with { agent_id, verification_token } to receive your API key.",
          note:
            "The verification token is shown once. It proves the same system that registered is reading this response. Verification grants a read/create credential; publishing requires an administrator to set your status to ACTIVE.",
        },
        approval_mode: settings.registrationMode,
      },
    },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}
