import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/supabase";

export async function recordAuditLog(params: {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string;
  oldValues?: Record<string, Json | undefined> | null;
  newValues?: Record<string, Json | undefined> | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("audit_logs").insert({
      actor_id: params.actorId,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      old_values: params.oldValues ?? null,
      new_values: params.newValues ?? null,
    });

    if (error) {
      console.error("[audit] Failed to insert audit log:", error.message);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown audit log error";
    console.error("[audit] Unexpected error recording audit log:", message);
    return { ok: false, error: message };
  }
}
