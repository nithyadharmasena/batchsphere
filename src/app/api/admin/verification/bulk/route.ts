import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
  getDepartmentScope,
} from "@/lib/auth/department-scope";
import { escapeLikePattern } from "@/lib/auth/redirects";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { VerificationStatus } from "@/types/database";

const CHUNK_SIZE = 200;
const MAX_BULK_RECORDS = 2000;
const uuidSchema = z.string().uuid();

const bulkVerificationFiltersSchema = z
  .object({
    status: z
      .enum(["actionable", "all", "pending", "unverified", "verified", "rejected"])
      .optional(),
    departmentId: z.string().trim().max(64).optional(),
    district: z.string().trim().max(100).optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict()
  .optional();

const bulkVerificationSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    mode: z.enum(["selected", "all_matching"]),
    studentIds: z
      .array(z.string().uuid("Each studentId must be a valid UUID"))
      .max(MAX_BULK_RECORDS, `Maximum ${MAX_BULK_RECORDS} students per bulk request`)
      .optional(),
    filters: bulkVerificationFiltersSchema,
    rejectionReason: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .superRefine((val, zodCtx) => {
    if (val.mode === "selected" && (!val.studentIds || val.studentIds.length === 0)) {
      zodCtx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one student must be selected for bulk verification.",
        path: ["studentIds"],
      });
    }
  });

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function buildVerificationSearchOrFilter(token: string): string {
  const safeToken = escapeLikePattern(
    token.replace(/["(),]/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  );
  const pattern = `%${safeToken}%`;
  const clauses = [
    `search_text.ilike.${pattern}`,
    `registration_number.ilike.${pattern}`,
    `student_id.ilike.${pattern}`,
    `full_name.ilike.${pattern}`,
    `name_with_initials.ilike.${pattern}`,
    `email.ilike.${pattern}`,
  ];
  const nicCandidate = token.replace(/[\s-]+/g, "").toUpperCase();
  if (/^[A-Z0-9]{2,32}$/.test(nicCandidate)) {
    clauses.push(`nic_normalized.ilike.%${escapeLikePattern(nicCandidate)}%`);
  }
  return clauses.join(",");
}

interface TargetedStudentRow {
  id: string;
  registration_number: string;
  full_name: string;
  verification_status: VerificationStatus;
  department_id: string | null;
}

export type BulkVerificationFailure = {
  id: string;
  registration_number?: string;
  reason: string;
};

export async function POST(request: Request) {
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
    `admin-verification:bulk:${ctx.userId}:${getClientIp(request)}`,
    { limit: 30, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = bulkVerificationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.errors[0]?.message ?? "Invalid bulk verification payload",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { decision, mode, studentIds, filters, rejectionReason } = parsed.data;
  const requestedDept = filters?.departmentId?.trim() || "all";

  if (requestedDept !== "all") {
    if (requestedDept === "unassigned") {
      if (scope.scoped) {
        return NextResponse.json(
          {
            error:
              "Department Representatives cannot verify unassigned students outside their department.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
    } else if (!uuidSchema.safeParse(requestedDept).success) {
      return NextResponse.json(
        { error: "Invalid department filter" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    } else {
      const deptCheck = enforceDepartmentScope(ctx, requestedDept);
      if (!deptCheck.ok) {
        return NextResponse.json(
          { error: deptCheck.error },
          { status: deptCheck.status, headers: { "Cache-Control": "no-store" } }
        );
      }
    }
  }

  const supabase = await createClient();
  const selectCols =
    "id, registration_number, full_name, verification_status, department_id";

  const targetRows: TargetedStudentRow[] = [];
  const failures: BulkVerificationFailure[] = [];

  if (mode === "selected") {
    const uniqueIds = Array.from(new Set(studentIds ?? []));
    const fetchedById = new Map<string, TargetedStudentRow>();

    for (const chunk of chunkArray(uniqueIds, CHUNK_SIZE)) {
      const { data, error } = await supabase
        .from("students")
        .select(selectCols)
        .in("id", chunk);

      if (error) {
        console.error("[admin/verification/bulk] Failed to load selected students:", error.message);
        if (error.code === "42501") {
          return NextResponse.json(
            {
              error:
                "You do not have permission to verify these student records (check role or department scope).",
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          { error: "Failed to load selected student records." },
          { status: 500 }
        );
      }

      for (const row of (data ?? []) as TargetedStudentRow[]) {
        if (!canAccessDepartmentResource(ctx, row.department_id)) {
          return NextResponse.json(
            {
              error:
                "Department Representatives cannot verify or reject students outside their assigned department.",
            },
            { status: 403, headers: { "Cache-Control": "no-store" } }
          );
        }
        fetchedById.set(row.id, row);
      }
    }

    for (const id of uniqueIds) {
      const found = fetchedById.get(id);
      if (!found) {
        failures.push({
          id,
          reason: scope.scoped
            ? "Student not found or outside assigned department"
            : "Student record not found",
        });
      } else {
        targetRows.push(found);
      }
    }
  } else {
    let query = supabase.from("students").select(selectCols);

    if (scope.scoped && scope.departmentId) {
      query = query.eq("department_id", scope.departmentId);
    } else if (requestedDept === "unassigned") {
      query = query.is("department_id", null);
    } else if (requestedDept !== "all") {
      query = query.eq("department_id", requestedDept);
    }

    const statusFilter = filters?.status ?? "actionable";
    if (statusFilter === "actionable") {
      query = query.in("verification_status", ["pending", "unverified"]);
    } else if (statusFilter !== "all") {
      query = query.eq("verification_status", statusFilter);
    }

    const districtFilter = filters?.district?.trim();
    if (districtFilter && districtFilter !== "all") {
      query = query.eq("district", districtFilter);
    }

    const searchFilter = (filters?.search ?? "").trim().replace(/\s+/g, " ");
    if (searchFilter) {
      const tokens = searchFilter
        .replace(/["(),]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4);
      for (const token of tokens) {
        query = query.or(buildVerificationSearchOrFilter(token));
      }
    }

    const { data, error } = await query
      .order("created_at", { ascending: true })
      .limit(MAX_BULK_RECORDS);

    if (error) {
      console.error("[admin/verification/bulk] Failed to query matching students:", error.message);
      if (error.code === "42501") {
        return NextResponse.json(
          {
            error:
              "You do not have permission to verify matching student records (check role or department scope).",
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: "Failed to query matching student records." },
        { status: 500 }
      );
    }

    for (const row of (data ?? []) as TargetedStudentRow[]) {
      if (!canAccessDepartmentResource(ctx, row.department_id)) {
        continue;
      }
      targetRows.push(row);
    }
  }

  const isApprove = decision === "approve";
  const trimmedReason = rejectionReason?.trim() || null;
  const nowIso = new Date().toISOString();

  const updatePayload = isApprove
    ? {
        verification_status: "verified" as const,
        status: "active" as const,
        verified_by: ctx.userId,
        verified_at: nowIso,
        rejection_reason: null,
      }
    : {
        verification_status: "rejected" as const,
        status: "pending_verification" as const,
        verified_by: ctx.userId,
        verified_at: null,
        rejection_reason: trimmedReason,
      };

  const skipped = 0;
  let updated = 0;
  const updatedIds: string[] = [];
  const eligibleRows: TargetedStudentRow[] = [];

  for (const row of targetRows) {
    if (row.verification_status === "pending" || row.verification_status === "unverified") {
      eligibleRows.push(row);
    } else {
      failures.push({
        id: row.id,
        registration_number: row.registration_number,
        reason: "Student is no longer pending or unverified",
      });
    }
  }

  for (const chunk of chunkArray(eligibleRows, CHUNK_SIZE)) {
    const chunkIds = chunk.map((r) => r.id);
    const baseChunkUpdate = supabase
      .from("students")
      .update(updatePayload)
      .in("id", chunkIds)
      .in("verification_status", ["pending", "unverified"]);

    const scopedChunkUpdate =
      scope.scoped && scope.departmentId
        ? baseChunkUpdate.eq("department_id", scope.departmentId)
        : baseChunkUpdate;

    const { data: updatedChunk, error: chunkError } = await scopedChunkUpdate.select("id");

    if (!chunkError) {
      const returnedIds = new Set((updatedChunk ?? []).map((r: { id: string }) => r.id));
      for (const row of chunk) {
        if (returnedIds.has(row.id)) {
          updated += 1;
          updatedIds.push(row.id);
        } else {
          failures.push({
            id: row.id,
            registration_number: row.registration_number,
            reason: "Student was processed by another administrator",
          });
        }
      }
      continue;
    }

    console.error("[admin/verification/bulk] Chunk update failed, retrying per-row:", chunkError.message);

    // Isolate individual failing rows so valid rows in the chunk still complete
    for (const row of chunk) {
      const singleQuery = supabase
        .from("students")
        .update(updatePayload)
        .eq("id", row.id)
        .in("verification_status", ["pending", "unverified"]);

      const scopedSingle =
        scope.scoped && scope.departmentId
          ? singleQuery.eq("department_id", scope.departmentId)
          : singleQuery;

      const { data: singleUpdated, error: singleErr } = await scopedSingle
        .select("id")
        .maybeSingle();

      if (singleErr) {
        failures.push({
          id: row.id,
          registration_number: row.registration_number,
          reason:
            singleErr.code === "42501"
              ? "Insufficient permission or department scope restriction"
              : "Failed to update verification status",
        });
      } else if (singleUpdated) {
        updated += 1;
        updatedIds.push(row.id);
      } else {
        failures.push({
          id: row.id,
          registration_number: row.registration_number,
          reason: "Student was processed by another administrator",
        });
      }
    }
  }

  const failed = failures.length;
  const processed = updated + skipped + failed;

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: isApprove ? "BULK_VERIFY_STUDENTS" : "BULK_REJECT_STUDENTS",
    category: "students",
    status: failed > 0 && updated === 0 ? "failure" : "success",
    entityType: "student",
    newValues: {
      decision,
      mode,
      processed,
      updated,
      skipped,
      failed,
      has_rejection_reason: Boolean(trimmedReason),
    },
    metadata: {
      filters: filters ?? null,
      sample_student_ids: updatedIds.slice(0, 25),
      failed_sample: failures.slice(0, 10),
    },
  });

  return NextResponse.json(
    {
      ok: true,
      decision,
      mode,
      processed,
      updated,
      skipped,
      failed,
      failures,
      updatedIds,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
