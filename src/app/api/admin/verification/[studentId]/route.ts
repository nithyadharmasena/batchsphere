import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/audit";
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
    return NextResponse.json({ error: "Invalid verification decision payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing, error: readError } = await admin
    .from("students")
    .select("id, verification_status")
    .eq("id", studentId)
    .maybeSingle();

  if (readError) {
    console.error("[admin/verification] Failed to load student:", readError.message);
    return NextResponse.json({ error: "Failed to load student record." }, { status: 500 });
  }

  if (!existing) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  if (existing.verification_status !== "pending" && existing.verification_status !== "unverified") {
    return NextResponse.json(
      { error: "Student verification request has already been processed." },
      { status: 409 }
    );
  }

  const isApprove = parsed.data.decision === "approve";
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
        rejection_reason: parsed.data.rejectionReason ?? null,
      };

  const { data: updated, error: updateError } = await admin
    .from("students")
    .update(updatePayload)
    .eq("id", studentId)
    .in("verification_status", ["pending", "unverified"])
    .select("id, verification_status, status, verified_by, verified_at, rejection_reason")
    .maybeSingle();

  if (updateError) {
    console.error("[admin/verification] Failed to update student:", updateError.message);
    return NextResponse.json({ error: "Failed to update verification status." }, { status: 500 });
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Student verification request was already processed." },
      { status: 409 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: isApprove ? "STUDENT_VERIFIED" : "STUDENT_REJECTED",
    entityType: "student",
    entityId: studentId,
    oldValues: { verification_status: existing.verification_status },
    newValues: updatePayload,
  });

  return NextResponse.json({ ok: true, student: updated });
}
