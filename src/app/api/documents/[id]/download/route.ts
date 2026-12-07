import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { getPortalModuleState, isDepartmentTargetMatch } from "@/lib/auth/portal-auth";
import { getStudentSession } from "@/lib/auth/student-session";
import { getPortalPolicy } from "@/lib/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const uuidSchema = z.string().uuid();

type DocumentAccessParams = {
  visibility: string;
  isAdminOrRep: boolean;
  canManageDocuments: boolean;
  isVerifiedStudent: boolean;
  allowUnverifiedDocumentAccess: boolean;
};

function canAccessDocument({
  visibility,
  isAdminOrRep,
  canManageDocuments,
  isVerifiedStudent,
  allowUnverifiedDocumentAccess,
}: DocumentAccessParams): boolean {
  if (canManageDocuments || isAdminOrRep) {
    return true;
  }

  if (visibility === "reps_only") {
    return false;
  }

  if (visibility === "verified_only") {
    return isVerifiedStudent;
  }

  if (visibility === "all_batch" || visibility === "all") {
    return isVerifiedStudent || allowUnverifiedDocumentAccess;
  }

  return false;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthContext();
  const studentSession = ctx ? null : await getStudentSession();

  if (!ctx && !studentSession) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? null;
  const actorRateKey = ctx ? ctx.userId : studentSession!.studentId;

  const rateLimit = checkRateLimit(`documents-download:${actorRateKey}:${ip}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(
      rateLimit,
      "Too many download requests. Please try again shortly."
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const portalPolicy = await getPortalPolicy();
  const hasAdminAccess = hasPermission(ctx, "admin.access");
  if (portalPolicy.portal_maintenance_mode && !hasAdminAccess) {
    return NextResponse.json(
      { error: "Student portal is currently under maintenance." },
      { status: 503 }
    );
  }

  const docModuleState = getPortalModuleState(portalPolicy, "documents");
  if (!hasAdminAccess) {
    if (docModuleState.isMaintenance) {
      return NextResponse.json(
        { error: "Documents section is currently under maintenance." },
        { status: 503 }
      );
    }
    if (docModuleState.isHidden) {
      return NextResponse.json(
        { error: "Documents section is currently unavailable." },
        { status: 403 }
      );
    }
  }

  const admin = createAdminClient();
  const { data: doc, error: docError } = await admin
    .from("documents")
    .select("id, file_path, file_name, visibility, department_id")
    .eq("id", id)
    .maybeSingle();

  if (docError) {
    console.error("[documents/download] Failed to load document:", docError.message);
    return NextResponse.json({ error: "Failed to load document." }, { status: 500 });
  }

  if (!doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const canManageDocuments = hasPermission(ctx, "documents.manage");
  const isAdminOrRep = ctx?.isAdminOrRep ?? false;
  let isVerifiedStudent = false;
  let studentDeptId: string | null = studentSession?.departmentId ?? null;
  let resolvedStudentId: string | null = studentSession?.studentId ?? ctx?.studentId ?? null;

  if (studentSession) {
    isVerifiedStudent = studentSession.verificationStatus === "verified";
  } else if (ctx && !canManageDocuments && !ctx.isAdminOrRep) {
    const supabase = await createClient();
    const { data: student, error: studentError } = await supabase
      .from("students")
      .select("id, verification_status, department_id")
      .eq("profile_id", ctx.userId)
      .maybeSingle();

    if (studentError) {
      console.error("[documents/download] Failed to verify student status:", studentError.message);
      return NextResponse.json({ error: "Failed to verify document access." }, { status: 500 });
    }

    isVerifiedStudent = student?.verification_status === "verified";
    studentDeptId = student?.department_id ?? null;
    resolvedStudentId = student?.id ?? resolvedStudentId;
  }

  const deptMatches = isDepartmentTargetMatch(
    doc.department_id,
    studentDeptId,
    canManageDocuments || isAdminOrRep
  );

  const allowed =
    deptMatches &&
    canAccessDocument({
      visibility: doc.visibility,
      isAdminOrRep,
      canManageDocuments,
      isVerifiedStudent,
      allowUnverifiedDocumentAccess: portalPolicy.allow_unverified_document_access,
    });

  if (!allowed) {
    return NextResponse.json(
      { error: "You do not have permission to access this document." },
      { status: 403 }
    );
  }

  const { data: signedData, error: signedError } = await admin.storage
    .from("documents")
    .createSignedUrl(doc.file_path, 60);

  if (signedError || !signedData?.signedUrl) {
    console.error(
      "[documents/download] Failed to create signed URL:",
      signedError?.message ?? "No URL returned"
    );
    return NextResponse.json(
      { error: "Could not generate download link." },
      { status: 500 }
    );
  }

  await recordAuditLog({
    actorId: ctx ? ctx.userId : null,
    actorType: studentSession ? "student" : "admin",
    studentActorId: resolvedStudentId,
    action: "DOCUMENT_DOWNLOAD",
    category: "documents",
    status: "success",
    entityType: "document",
    entityId: doc.id,
    metadata: {
      file_name: doc.file_name,
    },
    ipAddress: ip,
    userAgent,
  });

  return NextResponse.json(
    {
      signedUrl: signedData.signedUrl,
      fileName: doc.file_name,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
