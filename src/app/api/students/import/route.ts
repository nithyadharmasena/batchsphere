import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { validateStudentImportRows } from "@/lib/import/csv-students";
import { recordAuditLog } from "@/lib/audit";
import type { VerificationStatus } from "@/types/database";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx || !hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json();
  const filename = String(body.filename ?? "import.csv");
  const rows = Array.isArray(body.rows) ? body.rows : [];

  if (rows.length === 0) {
    return NextResponse.json({ error: "No rows provided" }, { status: 400 });
  }

  const supabase = await createClient();
  const [{ data: existingStudents }, { data: departments }] = await Promise.all([
    supabase.from("students").select("registration_number, email"),
    supabase.from("departments").select("id, code"),
  ]);

  const existingRegs = new Set((existingStudents ?? []).map((s) => s.registration_number));
  const existingEmails = new Set((existingStudents ?? []).map((s) => s.email));
  const deptByCode = new Map(
    (departments ?? []).map((d) => [d.code.toUpperCase(), d.id])
  );

  const validation = validateStudentImportRows(rows, existingRegs, existingEmails);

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

    const { error } = await supabase.from("students").insert(insertPayload);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    importedCount = insertPayload.length;
  }

  await supabase.from("student_import_batches").insert({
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
        reason: d.reason,
      })),
    ],
    imported_by: ctx.userId,
  });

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

  return NextResponse.json({
    imported: importedCount,
    duplicates: validation.duplicates,
    errors: validation.errors,
  });
}
