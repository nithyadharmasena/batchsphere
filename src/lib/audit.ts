import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/supabase";

export async function recordAuditLog(params: {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string;
  oldValues?: Record<string, Json | undefined> | null;
  newValues?: Record<string, Json | undefined> | null;
}) {
  try {
    const supabase = await createClient();
    await supabase.from("audit_logs").insert({
      actor_id: params.actorId,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      old_values: params.oldValues ?? null,
      new_values: params.newValues ?? null,
    });
  } catch {
    // Do not break primary operation if audit log insert fails
  }
}
