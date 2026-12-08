import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  getDepartmentScope,
} from "@/lib/auth/department-scope";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import { verificationDecisionSchema } from "@/lib/validations/schemas";

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.verify")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const scope = getDepartmentScope(ctx);
  if (scope.scoped && scope.missingAssignment) {
    return NextResponse.json(
      {
        error:
          "No department is assigned to your Department Representative account. Contact a Super Admin.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rl = checkRateLimit(
    `admin-verification:single:${ctx.userId}:${getClientIp(request)}`,
    { limit: 90, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const { studentId } = await context.params;
  if (!uuidSchema.safeParse(studentId).success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = verificationDecisionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid verification decision payload" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  let { data: existing, error: readError } = await supabase
    .from("students")
    .select("id, verification_status, department_id")
    .eq("id", studentId)
    .maybeSingle();

  // Fallback for custom roles holding students.verify without students.view once 028 grants apply
  if ((readError?.code === "42501" || !existing) && !scope.scoped) {
    const admin = createAdminClient();
    const fallbackRead = await admin
      .from("students")
      .select("id, verification_status, department_id")
      .eq("id", studentId)
      .maybeSingle();
    if (!fallbackRead.error && fallbackRead.data) {
      existing = fallbackRead.data;
      readError = null;
    }
  }

  if (readError) {
    console.error("[admin/verification] Failed to load student:", readError.message);
    if (readError.code === "42501") {
      return NextResponse.json(
        {
          error:
            "You do not have permission to verify this student record (check role or department scope).",
        },
        { status: 403 }
      );
    }
    return NextResponse.json({ error: "Failed to load student record." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  if (!canAccessDepartmentResource(ctx, existing.department_id)) {
    return NextResponse.json(
      {
        error:
          "Department Representatives can only verify or reject students in their assigned department.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const isApprove = parsed.data.decision === "approve";
  const targetStatus = isApprove ? "verified" : "rejected";

  if (existing.verification_status === targetStatus) {
    return NextResponse.json(
      { error: "Student verification request has already been processed." },
      { status: 409 }
    );
  }

  const trimmedReason = parsed.data.rejectionReason?.trim() || null;
  const updatePayload = isApprove
    ? {
        verification_status: "verified" as const,
        status: "active" as const,
        verified_by: ctx.userId,
        verified_at: new Date().toISOString(),
        rejection_reason: null,
      }
    : {
        verification_status: "rejected" as const,
        status: "pending_verification" as const,
        verified_by: ctx.userId,
        verified_at: null,
        rejection_reason: trimmedReason,
      };

  const isActionableQueueState =
    existing.verification_status === "pending" ||
    existing.verification_status === "unverified";

  const baseUpdate = supabase.from("students").update(updatePayload).eq("id", studentId);
  const guardedUpdate = isActionableQueueState
    ? baseUpdate.in("verification_status", ["pending", "unverified"])
    : baseUpdate.eq("verification_status", existing.verification_status);

  let { data: updated, error: updateError } = await guardedUpdate
    .select("id, verification_status, status, verified_by, verified_at, rejection_reason")
    .maybeSingle();

  if (updateError?.code === "42501" && !scope.scoped) {
    const admin = createAdminClient();
    const adminBase = admin.from("students").update(updatePayload).eq("id", studentId);
    const adminGuarded = isActionableQueueState
      ? adminBase.in("verification_status", ["pending", "unverified"])
      : adminBase.eq("verification_status", existing.verification_status);
    const fallbackUpdate = await adminGuarded
      .select("id, verification_status, status, verified_by, verified_at, rejection_reason")
      .maybeSingle();
    if (!fallbackUpdate.error) {
      updated = fallbackUpdate.data;
      updateError = null;
    }
  }

  if (updateError) {
    console.error("[admin/verification] Failed to update student:", updateError.message);
    if (updateError.code === "42501") {
      return NextResponse.json(
        {
          error:
            "You do not have permission to verify this student record (check role or department scope).",
        },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: "Failed to update verification status." },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Student verification request was already processed." },
      { status: 409 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: isApprove ? "STUDENT_VERIFIED" : "STUDENT_REJECTED",
    category: "students",
    status: "success",
    entityType: "student",
    entityId: studentId,
    oldValues: { verification_status: existing.verification_status },
    newValues: updatePayload,
  });

  return NextResponse.json(
    { ok: true, student: updated },
    { headers: { "Cache-Control": "no-store" } }
  );
}
