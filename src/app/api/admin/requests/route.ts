import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { canAccessDepartmentResource } from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { adminRequestUpdateSchema } from "@/lib/validations/schemas";

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "requests.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminRequestUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { id, status, admin_notes } = parsed.data;

  const { data: existing, error: readError } = await supabase
    .from("student_requests")
    .select("id, status, admin_notes, student:students(department_id)")
    .eq("id", id)
    .maybeSingle();

  if (readError) {
    console.error("[admin/requests] Failed to load request:", readError.message);
    if (readError.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load student request." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Student request not found." }, { status: 404 });
  }

  const studentObj = existing.student as unknown as { department_id?: string | null } | null;
  if (!canAccessDepartmentResource(ctx, studentObj?.department_id ?? null)) {
    return NextResponse.json(
      { error: "Department Representatives can only manage requests from their assigned department." },
      { status: 403 }
    );
  }

  const updatePayload: {
    status: "in_review" | "approved" | "rejected";
    handled_by: string;
    handled_at: string;
    admin_notes?: string | null;
  } = {
    status,
    handled_by: ctx.userId,
    handled_at: new Date().toISOString(),
  };

  if (admin_notes !== undefined) {
    updatePayload.admin_notes = admin_notes?.trim() || null;
  }

  const { data: updated, error: updateError } = await supabase
    .from("student_requests")
    .update(updatePayload)
    .eq("id", id)
    .select("*")
    .single();

  if (updateError) {
    console.error("[admin/requests] Failed to update request:", updateError.message);
    if (updateError.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to update student request." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_STUDENT_REQUEST",
    entityType: "student_request",
    entityId: updated.id,
    oldValues: { status: existing.status, admin_notes: existing.admin_notes },
    newValues: { status: updated.status, admin_notes: updated.admin_notes },
  });

  return NextResponse.json({ ok: true, data: updated });
}
