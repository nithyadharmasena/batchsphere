import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import { taskPatchSchema, taskSchema } from "@/lib/validations/schemas";
import type { ContentVisibilityStatus } from "@/types/database";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "tasks.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = taskSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = {
    title: parsed.data.title,
    description: parsed.data.description.trim(),
    module_id: parsed.data.module_id || null,
    due_date: parsed.data.due_date ? new Date(parsed.data.due_date).toISOString() : null,
    priority: parsed.data.priority,
    max_score: parsed.data.max_score ?? null,
    allow_submissions: parsed.data.allow_submissions,
    visibility_status: parsed.data.visibility_status ?? ("published" as ContentVisibilityStatus),
    target_department_id: parsed.data.target_department_id || null,
    created_by: ctx.userId,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/tasks] Failed to create task:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json(
        { error: "Selected module or department does not exist." },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Failed to create task." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_TASK",
    category: "tasks",
    entityType: "task",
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
  if (!hasPermission(ctx, "tasks.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = taskPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("tasks")
    .select("id, visibility_status, target_department_id")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/tasks] Failed to read task:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load task." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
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
    .from("tasks")
    .update(updateFields)
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (updateErr) {
    console.error("[admin/tasks] Failed to update task:", updateErr.message);
    if (updateErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (updateErr.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update task." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_TASK_VISIBILITY",
    category: "tasks",
    entityType: "task",
    entityId: updated.id,
    oldValues: {
      visibility_status: existing.visibility_status,
      target_department_id: existing.target_department_id,
    },
    newValues: updateFields,
  });

  return NextResponse.json({ ok: true, data: updated });
}
