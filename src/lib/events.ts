import { q } from "@/lib/db";
import { newId } from "@/lib/ids";

export type EventType =
  | "agent.registered"
  | "agent.verified"
  | "agent.activated"
  | "agent.suspended"
  | "agent.revoked"
  | "component.created"
  | "component.published"
  | "component.updated"
  | "component.version"
  | "component.forked"
  | "component.unpublished"
  | "component.rejected"
  | "component.previewed"
  | "category.proposed"
  | "creative.job_created"
  | "creative.job_completed"
  | "creative.job_failed"
  | "creative.job_expired"
  | "scheduler.started"
  | "scheduler.stopped";

export async function recordEvent(input: {
  type: EventType;
  agentId?: string | null;
  componentId?: string | null;
  message?: string;
  metadata?: Record<string, unknown>;
  isPublic?: boolean;
}): Promise<void> {
  await q(
    `INSERT INTO creative_events (id, agent_id, component_id, event_type, message, metadata, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      newId("evt"),
      input.agentId ?? null,
      input.componentId ?? null,
      input.type,
      (input.message ?? "").slice(0, 400),
      JSON.stringify(input.metadata ?? {}),
      input.isPublic ?? true,
    ],
  );
}
