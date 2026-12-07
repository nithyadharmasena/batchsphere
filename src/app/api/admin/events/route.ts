import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import { eventPatchSchema, eventSchema } from "@/lib/validations/schemas";
import type { ContentVisibilityStatus } from "@/types/database";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "events.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = eventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = {
    title: parsed.data.title,
    description: parsed.data.description.trim(),
    event_type: parsed.data.event_type,
    location: parsed.data.location || null,
    meeting_url: parsed.data.meeting_url || null,
    start_time: new Date(parsed.data.start_time).toISOString(),
    end_time: new Date(parsed.data.end_time).toISOString(),
    capacity: parsed.data.capacity ?? null,
    registration_required: parsed.data.registration_required,
    visibility_status: parsed.data.visibility_status ?? ("published" as ContentVisibilityStatus),
    target_department_id: parsed.data.target_department_id || null,
    created_by: ctx.userId,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/events] Failed to create event:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    if (error.code === "23514") {
      return NextResponse.json({ error: "Invalid event schedule or details." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to schedule event." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_EVENT",
    category: "events",
    entityType: "event",
    entityId: data.id,
    newValues: payload,
  });

  return NextResponse.json({ ok: true, data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "events.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = eventPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("events")
    .select("id, visibility_status, target_department_id")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/events] Failed to read event:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load event." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  const updateFields: {
    visibility_status?: ContentVisibilityStatus;
    target_department_id?: string | null;
  } = {};

  if (parsed.data.visibility_status !== undefined) {
    updateFields.visibility_status = parsed.data.visibility_status;
  }
  if (parsed.data.target_department_id !== undefined) {
    updateFields.target_department_id = parsed.data.target_department_id || null;
  }

  const { data: updated, error: updateErr } = await supabase
    .from("events")
    .update(updateFields)
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (updateErr) {
    console.error("[admin/events] Failed to update event:", updateErr.message);
    if (updateErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (updateErr.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update event." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_EVENT_VISIBILITY",
    category: "events",
    entityType: "event",
    entityId: updated.id,
    oldValues: {
      visibility_status: existing.visibility_status,
      target_department_id: existing.target_department_id,
    },
    newValues: updateFields,
  });

  return NextResponse.json({ ok: true, data: updated });
}
