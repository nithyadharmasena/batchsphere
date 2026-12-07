import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import {
  adminAnnouncementDeleteSchema,
  announcementPatchSchema,
  announcementSchema,
} from "@/lib/validations/schemas";
import type { ContentVisibilityStatus } from "@/types/database";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "announcements.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = announcementSchema.safeParse(rawBody);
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
    content: parsed.data.content,
    category: parsed.data.category,
    priority: parsed.data.priority,
    is_pinned: parsed.data.is_pinned,
    visibility_status: parsed.data.visibility_status ?? ("published" as ContentVisibilityStatus),
    target_department_id: scope.departmentId,
    author_id: ctx.userId,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("announcements")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/announcements] Failed to create announcement:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to create announcement." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_ANNOUNCEMENT",
    category: "announcements",
    entityType: "announcement",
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
  if (!hasPermission(ctx, "announcements.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = announcementPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("announcements")
    .select("id, visibility_status, target_department_id, is_pinned")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/announcements] Failed to read announcement:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load announcement." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
  }

  if (!canAccessDepartmentResource(ctx, existing.target_department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only modify announcements in their assigned department." },
      { status: 403 }
    );
  }

  const updateFields: {
    visibility_status?: ContentVisibilityStatus;
    target_department_id?: string | null;
    is_pinned?: boolean;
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
  if (parsed.data.is_pinned !== undefined) {
    updateFields.is_pinned = parsed.data.is_pinned;
  }

  const { data: updated, error: updateErr } = await supabase
    .from("announcements")
    .update(updateFields)
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (updateErr) {
    console.error("[admin/announcements] Failed to update announcement:", updateErr.message);
    if (updateErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (updateErr.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update announcement." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_ANNOUNCEMENT_VISIBILITY",
    category: "announcements",
    entityType: "announcement",
    entityId: updated.id,
    oldValues: {
      visibility_status: existing.visibility_status,
      target_department_id: existing.target_department_id,
      is_pinned: existing.is_pinned,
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
  if (!hasPermission(ctx, "announcements.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  let rawBody: unknown = { id: url.searchParams.get("id") ?? "" };
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  } else if (!url.searchParams.get("id")) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Announcement ID is required" }, { status: 400 });
    }
  }

  const parsed = adminAnnouncementDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("announcements")
    .select("id, title, priority, target_department_id")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/announcements] Failed to load announcement for delete:", readErr.message);
    if (readErr.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load announcement." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
  }

  if (!canAccessDepartmentResource(ctx, existing.target_department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only delete announcements in their assigned department." },
      { status: 403 }
    );
  }

  const { data: deleted, error } = await supabase
    .from("announcements")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, title, priority")
    .maybeSingle();

  if (error) {
    console.error("[admin/announcements] Failed to delete announcement:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to delete announcement." }, { status: 500 });
  }

  if (!deleted) {
    return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_ANNOUNCEMENT",
    category: "announcements",
    entityType: "announcement",
    entityId: deleted.id,
    oldValues: { title: deleted.title, priority: deleted.priority },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
