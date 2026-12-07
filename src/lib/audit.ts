import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AuditActorType, AuditStatus } from "@/types/database";
import type { Json } from "@/types/supabase";

const REDACTED_VALUE = "[REDACTED]";
const SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:nic|nic_normalized|dob|date_of_birth|password|token|secret|cookie|authorization)(?:$|_)/;

function isSensitiveKey(key: string): boolean {
  const normalized = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
  return SENSITIVE_KEY_PATTERN.test(normalized);
}

function sanitizeJsonValue(value: unknown, seen: WeakSet<object>): Json | undefined {
  if (value === undefined) return undefined;
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return REDACTED_VALUE;
    seen.add(value);
    const items: Json[] = [];
    for (const item of value) {
      const sanitized = sanitizeJsonValue(item, seen);
      items.push(sanitized === undefined ? null : sanitized);
    }
    return items;
  }

  if (typeof value === "object") {
    if (seen.has(value)) return REDACTED_VALUE;
    seen.add(value);
    const result: Record<string, Json | undefined> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (entryValue === undefined) continue;
      if (isSensitiveKey(key)) {
        result[key] = REDACTED_VALUE;
      } else {
        const sanitized = sanitizeJsonValue(entryValue, seen);
        if (sanitized !== undefined) {
          result[key] = sanitized;
        }
      }
    }
    return result;
  }

  return String(value);
}

export function redactSensitiveAuditValues(
  input: Record<string, Json | undefined> | null | undefined
): Record<string, Json> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }

  const seen = new WeakSet<object>();
  seen.add(input);
  const redacted: Record<string, Json> = {};

  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (isSensitiveKey(key)) {
      redacted[key] = REDACTED_VALUE;
    } else {
      const sanitized = sanitizeJsonValue(value, seen);
      if (sanitized !== undefined) {
        redacted[key] = sanitized;
      }
    }
  }

  return redacted;
}

export interface RecordAuditLogParams {
  actorId?: string | null;
  actorType?: AuditActorType;
  studentActorId?: string | null;
  action: string;
  category?: string;
  status?: AuditStatus;
  entityType: string;
  entityId?: string | null;
  oldValues?: Record<string, Json | undefined> | null;
  newValues?: Record<string, Json | undefined> | null;
  metadata?: Record<string, Json | undefined> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function recordAuditLog(
  params: RecordAuditLogParams
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const admin = createAdminClient();
    const resolvedActorType: AuditActorType =
      params.actorType ??
      (params.studentActorId && !params.actorId ? "student" : "admin");

    const { error } = await admin.from("audit_logs").insert({
      actor_id: params.actorId ?? null,
      actor_type: resolvedActorType,
      student_actor_id: params.studentActorId ?? null,
      action: params.action,
      category: params.category ?? "general",
      status: params.status ?? "success",
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      old_values: redactSensitiveAuditValues(params.oldValues),
      new_values: redactSensitiveAuditValues(params.newValues),
      metadata: redactSensitiveAuditValues(params.metadata) ?? {},
      ip_address: params.ipAddress ?? null,
      user_agent: params.userAgent ?? null,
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
