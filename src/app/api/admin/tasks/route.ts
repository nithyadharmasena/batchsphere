import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { taskPatchSchema, taskSchema } from "@/lib/validations/schemas";
import type { ContentVisibilityStatus } from "@/types/database";

const taskDeleteSchema = z
  .object({
    id: z.string().uuid("Valid task ID is required"),
  })
  .strict();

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

  const scope = enforceDepartmentScope(ctx, parsed.data.target_department_id);
  if (!scope.ok) {
    return NextResponse.json({ error: scope.error }, { status: scope.status });
  }

  const supabase = await createClient();
  const normalizedModuleId = parsed.data.module_id || null;
  if (normalizedModuleId && ctx.isDepartmentScoped) {
    const { data: mod, error: modErr } = await supabase
      .from("modules")
      .select("id, department_id")
      .eq("id", normalizedModuleId)
      .maybeSingle();

    if (modErr) {
      console.error("[admin/tasks] Failed to verify module scope:", modErr.message);
      return NextResponse.json({ error: "Failed to verify module." }, { status: 500 });
    }
    if (!mod) {
      return NextResponse.json({ error: "Selected module does not exist." }, { status: 400 });
    }
    if (mod.department_id !== ctx.assignedDepartmentId) {
      return NextResponse.json(
        { error: "Department Representatives can only assign tasks to modules in their department." },
        { status: 403 }
      );
    }
  }

  const payload = {
    title: parsed.data.title,
    description: parsed.data.description.trim(),
    module_id: normalizedModuleId,
    due_date: parsed.data.due_date ? new Date(parsed.data.due_date).toISOString() : null,
    priority: parsed.data.priority,
    max_score: parsed.data.max_score ?? null,
    allow_submissions: parsed.data.allow_submissions,
    visibility_status: parsed.data.visibility_status ?? ("published" as ContentVisibilityStatus),
    target_department_id: scope.departmentId,
    created_by: ctx.userId,
  };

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
    .select("id, visibility_status, target_department_id, module:modules(department_id)")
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

  const moduleObj = existing.module as unknown as { department_id?: string | null } | null;
  const effectiveDeptId = existing.target_department_id ?? moduleObj?.department_id ?? null;
  if (!canAccessDepartmentResource(ctx, effectiveDeptId)) {
    return NextResponse.json(
      { error: "Department Representatives can only modify tasks in their assigned department." },
      { status: 403 }
    );
  }

  const updateFields: {
    visibility_status?: ContentVisibilityStatus;
    target_department_id?: string | null;
  } = {};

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

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "tasks.manage")) {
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

  const parsed = taskDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("tasks")
    .select("id, title, target_department_id, module:modules(department_id)")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/tasks] Failed to read task for delete:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load task." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const moduleObj = existing.module as unknown as { department_id?: string | null } | null;
  const effectiveDeptId = existing.target_department_id ?? moduleObj?.department_id ?? null;
  if (!canAccessDepartmentResource(ctx, effectiveDeptId)) {
    return NextResponse.json(
      { error: "Department Representatives can only delete tasks in their assigned department." },
      { status: 403 }
    );
  }

  const { data: deleted, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, title")
    .maybeSingle();

  if (error) {
    console.error("[admin/tasks] Failed to delete task:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to delete task." }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_TASK",
    category: "tasks",
    entityType: "task",
    entityId: deleted.id,
    oldValues: { title: deleted.title, target_department_id: effectiveDeptId },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
