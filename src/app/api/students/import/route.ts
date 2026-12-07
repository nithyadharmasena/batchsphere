import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  applyColumnMapping,
  isCanonicalStudentField,
  normalizeNicValue,
} from "@/lib/import/column-mapper";
import {
  type StudentImportRow,
  validateStudentImportRows,
} from "@/lib/import/csv-students";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { StudentCustomFieldDefinition, VerificationStatus } from "@/types/database";
import type { Database, Json } from "@/types/supabase";

const IN_CHUNK_SIZE = 200;

const importRowRecordSchema = z
  .record(z.unknown())
  .refine((row) => Object.keys(row).length <= 60, "Too many columns in import row");

const importRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255).refine(
    (name) => !/[\\/\u0000-\u001F\u007F]/.test(name) && /\.(csv|xlsx|xls)$/i.test(name),
    "Invalid import filename. Supported extensions: .csv, .xlsx, .xls"
  ).optional().default("import.csv"),
  rows: z
    .array(importRowRecordSchema)
    .min(1, "No rows provided")
    .max(2000, "Maximum 2000 rows per import batch"),
  mapping: z.record(z.string().max(80)).optional(),
  mappingName: z.string().trim().max(100).nullable().optional(),
  customFields: z.array(z.string().max(64)).max(50).optional(),
  confirmOverwrite: z.boolean().optional().default(false),
});

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

type StudentRowSnapshot = Database["public"]["Tables"]["students"]["Row"];

function buildInsertPayload(
  r: StudentImportRow,
  deptByCode: Map<string, string>
): Database["public"]["Tables"]["students"]["Insert"] {
  const verificationStatus: VerificationStatus =
    r.status === "active" ? "verified" : "pending";
  return {
    registration_number: r.registration_number,
    student_id: r.student_id ?? null,
    index_number: r.index_number ?? null,
    name_with_initials: r.name_with_initials ?? null,
    full_name: r.full_name,
    good_name: r.good_name ?? null,
    email: r.email ?? null,
    personal_email: r.personal_email ?? null,
    nic_normalized: r.nic_normalized ?? null,
    date_of_birth: r.date_of_birth ?? null,
    gender: r.gender ?? null,
    district: r.district ?? null,
    school: r.school ?? null,
    z_score: r.z_score ?? null,
    phone: r.phone ?? null,
    whatsapp: r.whatsapp ?? null,
    address: r.address ?? null,
    guardian_name: r.guardian_name ?? null,
    guardian_phone: r.guardian_phone ?? null,
    department_id: r.department_code ? deptByCode.get(r.department_code) ?? null : null,
    status: r.status,
    verification_status: verificationStatus,
    custom_fields: (r.custom_fields ?? {}) as Record<string, Json>,
  };
}

function buildUpdatePayload(
  r: StudentImportRow,
  existing: StudentRowSnapshot,
  deptByCode: Map<string, string>,
  mappedCanonicalFields: Set<string> | null
): Database["public"]["Tables"]["students"]["Update"] {
  const shouldSet = (field: string, value: unknown) =>
    mappedCanonicalFields ? mappedCanonicalFields.has(field) : value !== null && value !== undefined;

  const update: Database["public"]["Tables"]["students"]["Update"] = {};

  if (shouldSet("student_id", r.student_id)) update.student_id = r.student_id ?? null;
  if (shouldSet("index_number", r.index_number)) update.index_number = r.index_number ?? null;
  if (shouldSet("name_with_initials", r.name_with_initials)) {
    update.name_with_initials = r.name_with_initials ?? null;
  }
  if (r.full_name && shouldSet("full_name", r.full_name)) {
    update.full_name = r.full_name;
  }
  if (shouldSet("good_name", r.good_name)) update.good_name = r.good_name ?? null;
  if (shouldSet("nic", r.nic_normalized)) update.nic_normalized = r.nic_normalized ?? null;
  if (shouldSet("date_of_birth", r.date_of_birth)) {
    update.date_of_birth = r.date_of_birth ?? null;
  }
  if (shouldSet("gender", r.gender)) update.gender = r.gender ?? null;
  if (shouldSet("department_code", r.department_code)) {
    update.department_id = r.department_code
      ? deptByCode.get(r.department_code) ?? null
      : null;
  }
  if (shouldSet("district", r.district)) update.district = r.district ?? null;
  if (shouldSet("school", r.school)) update.school = r.school ?? null;
  if (shouldSet("z_score", r.z_score)) update.z_score = r.z_score ?? null;
  if (shouldSet("phone", r.phone)) update.phone = r.phone ?? null;
  if (shouldSet("whatsapp", r.whatsapp)) update.whatsapp = r.whatsapp ?? null;
  if (shouldSet("email", r.email) && r.email !== null) update.email = r.email;
  if (shouldSet("personal_email", r.personal_email)) {
    update.personal_email = r.personal_email ?? null;
  }
  if (shouldSet("address", r.address)) update.address = r.address ?? null;
  if (shouldSet("guardian_name", r.guardian_name)) {
    update.guardian_name = r.guardian_name ?? null;
  }
  if (shouldSet("guardian_phone", r.guardian_phone)) {
    update.guardian_phone = r.guardian_phone ?? null;
  }
  if (mappedCanonicalFields?.has("status")) {
    update.status = r.status;
  }

  // Safely merge custom_fields without wiping unmapped custom keys
  const incomingCustom = r.custom_fields ?? {};
  if (Object.keys(incomingCustom).length > 0) {
    update.custom_fields = {
      ...(existing.custom_fields ?? {}),
      ...(incomingCustom as Record<string, Json>),
    };
  }

  return update;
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
    return createRateLimitResponse(
      rateLimit,
      "Too many import requests. Please wait before retrying."
    );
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

  const {
    filename,
    rows: rawRows,
    mapping,
    mappingName,
    customFields: requestedCustomFields,
    confirmOverwrite,
  } = parsedPayload.data;

  const supabase = await createClient();
  const [{ data: departments, error: deptError }, { data: customDefs, error: cfError }] =
    await Promise.all([
      supabase.from("departments").select("id, code"),
      supabase
        .from("student_custom_field_definitions")
        .select("*")
        .order("sort_order", { ascending: true }),
    ]);

  if (deptError) {
    console.error("[students/import] Failed to load departments:", deptError.message);
    return NextResponse.json({ error: "Failed to load departments" }, { status: 500 });
  }
  if (cfError) {
    console.error("[students/import] Failed to load custom fields:", cfError.message);
    return NextResponse.json({ error: "Failed to load custom fields" }, { status: 500 });
  }

  const customFieldDefinitions = (customDefs ?? []) as StudentCustomFieldDefinition[];
  const allowedCustomKeys =
    requestedCustomFields && requestedCustomFields.length > 0
      ? requestedCustomFields
      : customFieldDefinitions.map((d) => d.key);

  let rows: Array<Record<string, unknown>> = rawRows;
  const rowWarningsMap = new Map<number, string[]>();
  let mappedCanonicalFields: Set<string> | null = null;

  if (mapping) {
    const mapped = applyColumnMapping(rawRows, mapping, allowedCustomKeys);
    rows = mapped.rows.map((r) => r.record as unknown as Record<string, unknown>);
    for (const r of mapped.rows) {
      if (r.warnings.length > 0) {
        rowWarningsMap.set(r.rowNumber, r.warnings);
      }
    }
    mappedCanonicalFields = new Set<string>();
    for (const target of Object.values(mapping)) {
      if (target === "nic_normalized") {
        mappedCanonicalFields.add("nic");
      } else if (isCanonicalStudentField(target)) {
        mappedCanonicalFields.add(target);
      }
    }
  }

  const regCandidates = new Set<string>();
  const studentIdCandidates = new Set<string>();
  const nicCandidates = new Set<string>();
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

    const stuId = raw.student_id != null ? String(raw.student_id).trim() : "";
    if (stuId) {
      studentIdCandidates.add(stuId);
      studentIdCandidates.add(stuId.toUpperCase());
      studentIdCandidates.add(stuId.toLowerCase());
    }

    const nic = normalizeNicValue(raw.nic_normalized ?? raw.nic);
    if (nic) {
      nicCandidates.add(nic);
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

  const existingRegs = new Set<string>();
  const existingStudentIds = new Set<string>();
  const existingNics = new Set<string>();
  const existingEmails = new Set<string>();
  const existingIndexes = new Set<string>();

  const byReg = new Map<string, StudentRowSnapshot>();
  const byStudentId = new Map<string, StudentRowSnapshot>();
  const byNic = new Map<string, StudentRowSnapshot>();
  const byEmail = new Map<string, StudentRowSnapshot>();
  const byIndex = new Map<string, StudentRowSnapshot>();

  const regChunks = chunkArray(Array.from(regCandidates), IN_CHUNK_SIZE);
  const studentIdChunks = chunkArray(Array.from(studentIdCandidates), IN_CHUNK_SIZE);
  const nicChunks = chunkArray(Array.from(nicCandidates), IN_CHUNK_SIZE);
  const emailChunks = chunkArray(Array.from(emailCandidates), IN_CHUNK_SIZE);
  const indexChunks = chunkArray(Array.from(indexCandidates), IN_CHUNK_SIZE);

  const selectCols = confirmOverwrite ? "*" : "id, registration_number, student_id, nic_normalized, email, index_number";

  const lookupResults = await Promise.all([
    ...regChunks.map((chunk) =>
      supabase
        .from("students")
        .select(selectCols)
        .in("registration_number", chunk)
    ),
    ...studentIdChunks.map((chunk) =>
      supabase.from("students").select(selectCols).in("student_id", chunk)
    ),
    ...nicChunks.map((chunk) =>
      supabase.from("students").select(selectCols).in("nic_normalized", chunk)
    ),
    ...emailChunks.map((chunk) =>
      supabase.from("students").select(selectCols).in("email", chunk)
    ),
    ...indexChunks.map((chunk) =>
      supabase.from("students").select(selectCols).in("index_number", chunk)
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
    for (const row of (res.data ?? []) as unknown as StudentRowSnapshot[]) {
      if (row.registration_number) {
        const key = row.registration_number.trim().toUpperCase();
        existingRegs.add(key);
        byReg.set(key, row);
      }
      if (row.student_id) {
        const key = row.student_id.trim().toUpperCase();
        existingStudentIds.add(key);
        byStudentId.set(key, row);
      }
      if (row.nic_normalized) {
        const key = normalizeNicValue(row.nic_normalized);
        if (key) {
          existingNics.add(key);
          byNic.set(key, row);
        }
      }
      if (row.email) {
        const key = row.email.trim().toLowerCase();
        existingEmails.add(key);
        byEmail.set(key, row);
      }
      if (row.index_number) {
        const key = row.index_number.trim().toLowerCase();
        existingIndexes.add(key);
        byIndex.set(key, row);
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
    validDeptCodes,
    {
      existingStudentIds,
      existingNics,
      allowOverwriteExisting: confirmOverwrite,
      customFieldDefinitions,
      rowWarnings: rowWarningsMap,
    }
  );

  // Verify no cross-record conflicts on confirmed overwrites
  const updateTasks: Array<{
    rowNumber: number;
    existing: StudentRowSnapshot;
    updatePayload: Database["public"]["Tables"]["students"]["Update"];
  }> = [];

  for (const upd of validation.updates) {
    const r = upd.row;
    const matched = new Map<string, StudentRowSnapshot>();
    const regMatch = byReg.get(r.registration_number.toUpperCase());
    if (regMatch) matched.set(regMatch.id, regMatch);
    if (r.student_id) {
      const m = byStudentId.get(r.student_id.toUpperCase());
      if (m) matched.set(m.id, m);
    }
    if (r.nic_normalized) {
      const m = byNic.get(r.nic_normalized);
      if (m) matched.set(m.id, m);
    }
    if (r.email) {
      const m = byEmail.get(r.email.toLowerCase());
      if (m) matched.set(m.id, m);
    }
    if (r.index_number) {
      const m = byIndex.get(r.index_number.toLowerCase());
      if (m) matched.set(m.id, m);
    }

    if (matched.size !== 1) {
      validation.errors.push({
        rowNumber: upd.rowNumber,
        message: "Identifier conflict: columns match multiple different existing student records.",
      });
      continue;
    }

    const existing = Array.from(matched.values())[0];
    const updatePayload = buildUpdatePayload(
      r,
      existing,
      deptByCode,
      mappedCanonicalFields
    );
    if (Object.keys(updatePayload).length > 0) {
      updateTasks.push({ rowNumber: upd.rowNumber, existing, updatePayload });
    }
  }

  let importedCount = 0;
  let updatedCount = 0;
  const insertedIds: string[] = [];
  const updatedSnapshots: StudentRowSnapshot[] = [];

  const admin = createAdminClient();

  async function rollbackBatchChanges(): Promise<void> {
    for (const idChunk of chunkArray(insertedIds, IN_CHUNK_SIZE)) {
      const { error: delErr } = await admin
        .from("students")
        .delete()
        .in("id", idChunk);
      if (delErr) {
        console.error("[students/import] Rollback delete failed:", delErr.message);
      }
    }

    for (const snap of updatedSnapshots.reverse()) {
      const { error: restoreErr } = await admin
        .from("students")
        .update({
          student_id: snap.student_id,
          index_number: snap.index_number,
          name_with_initials: snap.name_with_initials,
          full_name: snap.full_name,
          good_name: snap.good_name,
          email: snap.email,
          personal_email: snap.personal_email,
          nic_normalized: snap.nic_normalized,
          date_of_birth: snap.date_of_birth,
          gender: snap.gender,
          district: snap.district,
          school: snap.school,
          z_score: snap.z_score,
          phone: snap.phone,
          whatsapp: snap.whatsapp,
          address: snap.address,
          guardian_name: snap.guardian_name,
          guardian_phone: snap.guardian_phone,
          department_id: snap.department_id,
          status: snap.status,
          custom_fields: snap.custom_fields,
        })
        .eq("id", snap.id);
      if (restoreErr) {
        console.error("[students/import] Rollback restore failed:", restoreErr.message);
      }
    }
  }

  async function handleWriteFailure(
    writeError: { code?: string; message: string },
    contextLabel: string
  ) {
    console.error(`[students/import] ${contextLabel}:`, writeError.message);
    const hadPartialWrites = insertedIds.length > 0 || updatedSnapshots.length > 0;
    if (hadPartialWrites) {
      await rollbackBatchChanges();
    }

    const batchStatus = hadPartialWrites ? "rolled_back" : "failed";

    await supabase.from("student_import_batches").insert({
      filename,
      total_rows: rawRows.length,
      imported_rows: 0,
      updated_rows: 0,
      duplicate_rows: validation.duplicates.length,
      error_rows: validation.errors.length,
      status: batchStatus,
      mapping_name: mappingName ?? null,
      errors_json: [
        ...validation.errors.map((e) => ({ rowNumber: e.rowNumber, message: e.message })),
        { rowNumber: 0, message: `${contextLabel} (${batchStatus})` },
      ] as Json,
      imported_by: ctx!.userId,
    });

    await recordAuditLog({
      actorId: ctx!.userId,
      action: hadPartialWrites
        ? "BULK_IMPORT_STUDENTS_ROLLED_BACK"
        : "BULK_IMPORT_STUDENTS_FAILED",
      category: "students",
      status: "failure",
      entityType: "student",
      newValues: {
        filename,
        mapping_name: mappingName ?? null,
        rolled_back_inserts: insertedIds.length,
        rolled_back_updates: updatedSnapshots.length,
      },
    });

    const status =
      writeError.code === "23505"
        ? 409
        : writeError.code === "42501"
          ? 403
          : writeError.code === "23503"
            ? 400
            : 500;
    const clientMessage =
      status === 409
        ? "One or more student records already exist."
        : status === 403
          ? "Forbidden"
          : status === 400
            ? "Invalid student or department data in import."
            : "Failed to import student records. Any partial changes were rolled back.";

    return NextResponse.json({ error: clientMessage }, { status });
  }

  // 1. Insert new student records in chunks with rollback tracking
  if (validation.validRows.length > 0) {
    const insertPayload = validation.validRows.map((r) =>
      buildInsertPayload(r, deptByCode)
    );

    for (const chunk of chunkArray(insertPayload, IN_CHUNK_SIZE)) {
      const { data: insertedRows, error: insertError } = await supabase
        .from("students")
        .insert(chunk)
        .select("id");

      if (insertError) {
        return handleWriteFailure(insertError, "Student insert failed");
      }

      for (const row of insertedRows ?? []) {
        if (row.id) insertedIds.push(row.id);
      }
      importedCount += chunk.length;
    }
  }

  // 2. Apply confirmed updates to existing students (with snapshot rollback on error)
  if (confirmOverwrite && updateTasks.length > 0) {
    for (const task of updateTasks) {
      const { error: updateError } = await admin
        .from("students")
        .update(task.updatePayload)
        .eq("id", task.existing.id);

      if (updateError) {
        return handleWriteFailure(updateError, `Student update failed at row ${task.rowNumber}`);
      }

      updatedSnapshots.push(task.existing);
      updatedCount += 1;
    }
  }

  const skippedExisting = confirmOverwrite
    ? 0
    : validation.duplicates.filter((d) => !d.inFile).length;

  await recordAuditLog({
    actorId: ctx.userId,
    action: "BULK_IMPORT_STUDENTS",
    category: "students",
    entityType: "student",
    newValues: {
      filename,
      mapping_name: mappingName ?? null,
      confirm_overwrite: confirmOverwrite,
      imported: importedCount,
      updated: updatedCount,
      duplicates: validation.duplicates.length,
      errors: validation.errors.length,
    },
  });

  const { error: batchError } = await supabase.from("student_import_batches").insert({
    filename,
    total_rows: rawRows.length,
    imported_rows: importedCount,
    updated_rows: updatedCount,
    duplicate_rows: validation.duplicates.length,
    error_rows: validation.errors.length,
    status: "completed",
    mapping_name: mappingName ?? null,
    errors_json: [
      ...validation.errors.map((e) => ({ rowNumber: e.rowNumber, message: e.message })),
      ...validation.duplicates.map((d) => ({
        rowNumber: d.rowNumber,
        registration_number: d.registration_number,
        email: d.email,
        index_number: d.index_number ?? null,
        reason: d.reason,
      })),
    ] as Json,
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
    updated: updatedCount,
    skippedExisting,
    duplicates: validation.duplicates,
    errors: validation.errors,
    warnings: validation.warnings,
    status: "completed",
  });
}
