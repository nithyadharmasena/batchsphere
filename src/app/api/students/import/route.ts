import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { validateStudentImportRows } from "@/lib/import/csv-students";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { VerificationStatus } from "@/types/database";

const IN_CHUNK_SIZE = 200;

const importRowRecordSchema = z
  .record(z.unknown())
  .refine((row) => Object.keys(row).length <= 30, "Too many columns in import row");

const importRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255).refine(
    (name) => !/[\\/\u0000-\u001F\u007F]/.test(name) && /\.(csv|xlsx|xls)$/i.test(name),
    "Invalid import filename. Supported extensions: .csv, .xlsx, .xls"
  ).optional().default("import.csv"),
  rows: z
    .array(importRowRecordSchema)
    .min(1, "No rows provided")
    .max(2000, "Maximum 2000 rows per import batch"),
});

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rateLimit = checkRateLimit(`students-import:${ctx.userId}:${getClientIp(request)}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many import requests. Please wait before retrying.");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsedPayload = importRequestSchema.safeParse(rawBody);
  if (!parsedPayload.success) {
    return NextResponse.json(
      {
        error:
          parsedPayload.error.errors[0]?.message ?? "Invalid student import payload",
      },
      { status: 400 }
    );
  }

  const { filename, rows } = parsedPayload.data;

  const regCandidates = new Set<string>();
  const emailCandidates = new Set<string>();
  const indexCandidates = new Set<string>();

  for (const raw of rows) {
    const reg = String(
      raw.registration_number ?? raw.reg_no ?? raw.RegistrationNumber ?? ""
    ).trim();
    if (reg) {
      regCandidates.add(reg.toUpperCase());
      regCandidates.add(reg.toLowerCase());
      regCandidates.add(reg);
    }

    const email = String(raw.email ?? raw.Email ?? "").trim();
    if (email) {
      emailCandidates.add(email.toLowerCase());
      emailCandidates.add(email);
    }

    const indexNo = raw.index_number != null ? String(raw.index_number).trim() : "";
    if (indexNo) {
      indexCandidates.add(indexNo);
      indexCandidates.add(indexNo.toUpperCase());
      indexCandidates.add(indexNo.toLowerCase());
    }
  }

  const supabase = await createClient();
  const { data: departments, error: deptError } = await supabase
    .from("departments")
    .select("id, code");

  if (deptError) {
    console.error("[students/import] Failed to load departments:", deptError.message);
    return NextResponse.json({ error: "Failed to load departments" }, { status: 500 });
  }

  const existingRegs = new Set<string>();
  const existingEmails = new Set<string>();
  const existingIndexes = new Set<string>();

  const regChunks = chunkArray(Array.from(regCandidates), IN_CHUNK_SIZE);
  const emailChunks = chunkArray(Array.from(emailCandidates), IN_CHUNK_SIZE);
  const indexChunks = chunkArray(Array.from(indexCandidates), IN_CHUNK_SIZE);

  const lookupResults = await Promise.all([
    ...regChunks.map((chunk) =>
      supabase
        .from("students")
        .select("registration_number")
        .in("registration_number", chunk)
    ),
    ...emailChunks.map((chunk) =>
      supabase.from("students").select("email").in("email", chunk)
    ),
    ...indexChunks.map((chunk) =>
      supabase.from("students").select("index_number").in("index_number", chunk)
    ),
  ]);

  for (const res of lookupResults) {
    if (res.error) {
      console.error("[students/import] Scoped duplicate lookup failed:", res.error.message);
      return NextResponse.json(
        { error: "Failed to validate existing student records" },
        { status: 500 }
      );
    }
    for (const row of res.data ?? []) {
      if ("registration_number" in row && row.registration_number) {
        existingRegs.add(row.registration_number);
      }
      if ("email" in row && row.email) {
        existingEmails.add(row.email);
      }
      if ("index_number" in row && row.index_number) {
        existingIndexes.add(row.index_number);
      }
    }
  }

  const deptByCode = new Map(
    (departments ?? []).map((d) => [d.code.toUpperCase(), d.id])
  );
  const validDeptCodes = new Set(deptByCode.keys());

  const validation = validateStudentImportRows(
    rows,
    existingRegs,
    existingEmails,
    existingIndexes,
    validDeptCodes
  );

  let importedCount = 0;
  if (validation.validRows.length > 0) {
    const insertPayload = validation.validRows.map((r) => {
      const verificationStatus: VerificationStatus =
        r.status === "active" ? "verified" : "pending";
      return {
        registration_number: r.registration_number,
        index_number: r.index_number ?? null,
        full_name: r.full_name,
        email: r.email,
        phone: r.phone ?? null,
        department_id: r.department_code ? deptByCode.get(r.department_code) ?? null : null,
        status: r.status,
        verification_status: verificationStatus,
      };
    });

    const { error: insertError } = await supabase.from("students").insert(insertPayload);
    if (insertError) {
      console.error("[students/import] Student insert failed:", insertError.message);
      const status =
        insertError.code === "23505"
          ? 409
          : insertError.code === "42501"
            ? 403
            : insertError.code === "23503"
              ? 400
              : 500;
      const clientMessage =
        status === 409
          ? "One or more student records already exist."
          : status === 403
            ? "Forbidden"
            : status === 400
              ? "Invalid student or department data in import."
              : "Failed to import student records.";
      return NextResponse.json({ error: clientMessage }, { status });
    }
    importedCount = insertPayload.length;
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "BULK_IMPORT_STUDENTS",
    entityType: "student",
    newValues: {
      filename,
      imported: importedCount,
      duplicates: validation.duplicates.length,
      errors: validation.errors.length,
    },
  });

  const { error: batchError } = await supabase.from("student_import_batches").insert({
    filename,
    total_rows: rows.length,
    imported_rows: importedCount,
    duplicate_rows: validation.duplicates.length,
    error_rows: validation.errors.length,
    errors_json: [
      ...validation.errors.map((e) => ({ rowNumber: e.rowNumber, message: e.message })),
      ...validation.duplicates.map((d) => ({
        rowNumber: d.rowNumber,
        registration_number: d.registration_number,
        email: d.email,
        index_number: d.index_number ?? null,
        reason: d.reason,
      })),
    ],
    imported_by: ctx.userId,
  });

  if (batchError) {
    console.error("[students/import] Failed to record import batch:", batchError.message);
    return NextResponse.json(
      { error: "Students imported, but failed to record import batch history." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    imported: importedCount,
    duplicates: validation.duplicates,
    errors: validation.errors,
  });
}
