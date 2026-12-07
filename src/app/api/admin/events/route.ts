import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { eventPatchSchema, eventSchema } from "@/lib/validations/schemas";
import type { ContentVisibilityStatus } from "@/types/database";
import type { Database, Json } from "@/types/supabase";

const eventDeleteSchema = z
  .object({
    id: z.string().uuid("Valid event ID is required"),
  })
  .strict();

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

  const scope = enforceDepartmentScope(ctx, parsed.data.target_department_id);
  if (!scope.ok) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }

  const payload = {
    title: parsed.data.title,
    description: parsed.data.description.trim(),
    event_type: parsed.data.event_type,
    status: parsed.data.status ?? "upcoming",
    location: parsed.data.location || null,
    meeting_url: parsed.data.meeting_url || null,
    start_time: new Date(parsed.data.start_time).toISOString(),
    end_time: new Date(parsed.data.end_time).toISOString(),
    all_day: parsed.data.all_day ?? false,
    capacity: parsed.data.capacity ?? null,
    registration_required: parsed.data.registration_required,
    visibility_status: parsed.data.visibility_status ?? ("published" as ContentVisibilityStatus),
    target_department_id: scope.departmentId,
    responsible_rep_id: parsed.data.responsible_rep_id || null,
    attachment_document_id: parsed.data.attachment_document_id || null,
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
    .select(
      "id, title, description, event_type, status, location, meeting_url, start_time, end_time, all_day, capacity, registration_required, visibility_status, target_department_id, responsible_rep_id, attachment_document_id"
    )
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

  if (!canAccessDepartmentResource(ctx, existing.target_department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only modify events in their assigned department." },
      { status: 403 }
    );
  }

  const updateFields: Database["public"]["Tables"]["events"]["Update"] = {};
  let hasFullEditFields = false;

  if (parsed.data.title !== undefined) {
    updateFields.title = parsed.data.title;
    hasFullEditFields = true;
  }
  if (parsed.data.description !== undefined) {
    updateFields.description = parsed.data.description.trim();
    hasFullEditFields = true;
  }
  if (parsed.data.event_type !== undefined) {
    updateFields.event_type = parsed.data.event_type;
    hasFullEditFields = true;
  }
  if (parsed.data.status !== undefined) {
    updateFields.status = parsed.data.status;
    hasFullEditFields = true;
  }
  if (parsed.data.location !== undefined) {
    updateFields.location = parsed.data.location || null;
    hasFullEditFields = true;
  }
  if (parsed.data.meeting_url !== undefined) {
    updateFields.meeting_url = parsed.data.meeting_url || null;
    hasFullEditFields = true;
  }
  if (parsed.data.start_time !== undefined) {
    updateFields.start_time = new Date(parsed.data.start_time).toISOString();
    hasFullEditFields = true;
  }
  if (parsed.data.end_time !== undefined) {
    updateFields.end_time = new Date(parsed.data.end_time).toISOString();
    hasFullEditFields = true;
  }
  if (parsed.data.all_day !== undefined) {
    updateFields.all_day = parsed.data.all_day;
    hasFullEditFields = true;
  }
  if (parsed.data.capacity !== undefined) {
    updateFields.capacity = parsed.data.capacity ?? null;
    hasFullEditFields = true;
  }
  if (parsed.data.registration_required !== undefined) {
    updateFields.registration_required = parsed.data.registration_required;
    hasFullEditFields = true;
  }
  if (parsed.data.responsible_rep_id !== undefined) {
    updateFields.responsible_rep_id = parsed.data.responsible_rep_id || null;
    hasFullEditFields = true;
  }
  if (parsed.data.attachment_document_id !== undefined) {
    updateFields.attachment_document_id = parsed.data.attachment_document_id || null;
    hasFullEditFields = true;
  }
  if (parsed.data.visibility_status !== undefined) {
    updateFields.visibility_status = parsed.data.visibility_status;
  }
  if (parsed.data.target_department_id !== undefined) {
    const scope = enforceDepartmentScope(ctx, parsed.data.target_department_id);
    if (!scope.ok) {
      return NextResponse.json({ error: scope.error }, { status: scope.status });
    }
    updateFields.target_department_id = scope.departmentId;
  }

  const nextStart =
    typeof updateFields.start_time === "string" ? updateFields.start_time : existing.start_time;
  const nextEnd =
    typeof updateFields.end_time === "string" ? updateFields.end_time : existing.end_time;
  if (Date.parse(nextEnd) < Date.parse(nextStart)) {
    return NextResponse.json(
      { error: "End time must be on or after start time." },
      { status: 400 }
    );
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
      return NextResponse.json({ error: "Invalid target department or reference." }, { status: 400 });
    }
    if (updateErr.code === "23514") {
      return NextResponse.json({ error: "Invalid event schedule or details." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update event." }, { status: 500 });
  }

  const oldValues: Record<string, Json | undefined> = {};
  for (const key of Object.keys(updateFields)) {
    const val = existing[key as keyof typeof existing];
    oldValues[key] = (val === undefined ? null : val) as Json;
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: hasFullEditFields ? "UPDATE_EVENT" : "UPDATE_EVENT_VISIBILITY",
    category: "events",
    entityType: "event",
    entityId: updated.id,
    oldValues,
    newValues: updateFields as Record<string, Json | undefined>,
  });

  return NextResponse.json({ ok: true, data: updated });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "events.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  let rawBody: unknown = { id: url.searchParams.get("id") ?? "" };
  const contentLength = request.headers.get("content-length");
  if ((contentLength && Number(contentLength) > 0) || !url.searchParams.get("id")) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  }

  const parsed = eventDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("events")
    .select("id, title, target_department_id")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/events] Failed to read event for delete:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load event." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  if (!canAccessDepartmentResource(ctx, existing.target_department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only delete events in their assigned department." },
      { status: 403 }
    );
  }

  const { data: deleted, error } = await supabase
    .from("events")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, title")
    .maybeSingle();

  if (error) {
    console.error("[admin/events] Failed to delete event:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to delete event." }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_EVENT",
    category: "events",
    entityType: "event",
    entityId: deleted.id,
    oldValues: { title: deleted.title, target_department_id: existing.target_department_id },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
