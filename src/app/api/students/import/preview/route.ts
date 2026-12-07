import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import {
  applyColumnMapping,
  normalizeNicValue,
} from "@/lib/import/column-mapper";
import { validateStudentImportRows } from "@/lib/import/csv-students";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { StudentCustomFieldDefinition } from "@/types/database";

const IN_CHUNK_SIZE = 200;

const previewRowRecordSchema = z
  .record(z.unknown())
  .refine((row) => Object.keys(row).length <= 60, "Too many columns in import row");

const previewRequestSchema = z.object({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine(
      (name) => !/[\\/\u0000-\u001F\u007F]/.test(name) && /\.(csv|xlsx|xls)$/i.test(name),
      "Invalid import filename. Supported extensions: .csv, .xlsx, .xls"
    )
    .optional()
    .default("import.csv"),
  rows: z
    .array(previewRowRecordSchema)
    .min(1, "No rows provided")
    .max(2000, "Maximum 2000 rows per import preview"),
  mapping: z.record(z.string().max(80)).optional(),
  customFields: z.array(z.string().max(64)).max(50).optional(),
});

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

interface ExistingStudentSummary {
  id: string;
  registration_number: string;
  full_name: string;
  student_id: string | null;
  nic_normalized: string | null;
  email: string | null;
  index_number: string | null;
  department_id?: string | null;
}

function addLookupMatch(
  map: Map<string, ExistingStudentSummary[]>,
  key: string,
  row: ExistingStudentSummary
) {
  const list = map.get(key) ?? [];
  if (!list.some((item) => item.id === row.id)) {
    list.push(row);
    map.set(key, list);
  }
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (ctx.isDepartmentScoped && !ctx.assignedDepartmentId) {
    return NextResponse.json(
      {
        error:
          "No department is assigned to your Department Representative account. Contact a Super Admin.",
      },
      { status: 403 }
    );
  }

  const rateLimit = checkRateLimit(
    `students-import-preview:${ctx.userId}:${getClientIp(request)}`,
    { limit: 20, windowMs: 60_000 }
  );
  if (!rateLimit.allowed) {
    return createRateLimitResponse(
      rateLimit,
      "Too many import preview requests. Please wait before retrying."
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsedPayload = previewRequestSchema.safeParse(rawBody);
  if (!parsedPayload.success) {
    return NextResponse.json(
      {
        error:
          parsedPayload.error.errors[0]?.message ?? "Invalid import preview payload",
      },
      { status: 400 }
    );
  }

  const { rows: rawRows, mapping, customFields: requestedCustomFields } = parsedPayload.data;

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
    console.error("[students/import/preview] Failed to load departments:", deptError.message);
    return NextResponse.json({ error: "Failed to load departments" }, { status: 500 });
  }
  if (cfError) {
    console.error("[students/import/preview] Failed to load custom fields:", cfError.message);
    return NextResponse.json({ error: "Failed to load custom fields" }, { status: 500 });
  }

  const customFieldDefinitions = (customDefs ?? []) as StudentCustomFieldDefinition[];
  const allowedCustomKeys =
    requestedCustomFields && requestedCustomFields.length > 0
      ? requestedCustomFields
      : customFieldDefinitions.map((d) => d.key);

  let workingRows: Array<Record<string, unknown>> = rawRows;
  let globalWarnings: string[] = [];
  let unmappedColumns: string[] = [];
  const rowWarningsMap = new Map<number, string[]>();

  if (mapping) {
    const mapped = applyColumnMapping(rawRows, mapping, allowedCustomKeys);
    workingRows = mapped.rows.map((r) => r.record as unknown as Record<string, unknown>);
    globalWarnings = mapped.warnings;
    unmappedColumns = mapped.unmappedColumns;
    for (const r of mapped.rows) {
      if (r.warnings.length > 0) {
        rowWarningsMap.set(r.rowNumber, r.warnings);
      }
    }
  }

  const regCandidates = new Set<string>();
  const studentIdCandidates = new Set<string>();
  const nicCandidates = new Set<string>();
  const emailCandidates = new Set<string>();
  const indexCandidates = new Set<string>();

  for (const raw of workingRows) {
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

  const selectCols =
    "id, registration_number, full_name, student_id, nic_normalized, email, index_number, department_id";

  const lookupResults = await Promise.all([
    ...chunkArray(Array.from(regCandidates), IN_CHUNK_SIZE).map((chunk) =>
      supabase.from("students").select(selectCols).in("registration_number", chunk)
    ),
    ...chunkArray(Array.from(studentIdCandidates), IN_CHUNK_SIZE).map((chunk) =>
      supabase.from("students").select(selectCols).in("student_id", chunk)
    ),
    ...chunkArray(Array.from(nicCandidates), IN_CHUNK_SIZE).map((chunk) =>
      supabase.from("students").select(selectCols).in("nic_normalized", chunk)
    ),
    ...chunkArray(Array.from(emailCandidates), IN_CHUNK_SIZE).map((chunk) =>
      supabase.from("students").select(selectCols).in("email", chunk)
    ),
    ...chunkArray(Array.from(indexCandidates), IN_CHUNK_SIZE).map((chunk) =>
      supabase.from("students").select(selectCols).in("index_number", chunk)
    ),
  ]);

  const existingRegs = new Set<string>();
  const existingStudentIds = new Set<string>();
  const existingNics = new Set<string>();
  const existingEmails = new Set<string>();
  const existingIndexes = new Set<string>();

  const byReg = new Map<string, ExistingStudentSummary[]>();
  const byStudentId = new Map<string, ExistingStudentSummary[]>();
  const byNic = new Map<string, ExistingStudentSummary[]>();
  const byEmail = new Map<string, ExistingStudentSummary[]>();
  const byIndex = new Map<string, ExistingStudentSummary[]>();

  for (const res of lookupResults) {
    if (res.error) {
      console.error("[students/import/preview] Scoped lookup failed:", res.error.message);
      return NextResponse.json(
        { error: "Failed to check existing student records" },
        { status: 500 }
      );
    }
    for (const row of (res.data ?? []) as ExistingStudentSummary[]) {
      if (row.registration_number) {
        const key = row.registration_number.trim().toUpperCase();
        existingRegs.add(key);
        addLookupMatch(byReg, key, row);
      }
      if (row.student_id) {
        const key = row.student_id.trim().toUpperCase();
        existingStudentIds.add(key);
        addLookupMatch(byStudentId, key, row);
      }
      if (row.nic_normalized) {
        const key = normalizeNicValue(row.nic_normalized);
        if (key) {
          existingNics.add(key);
          addLookupMatch(byNic, key, row);
        }
      }
      if (row.email) {
        const key = row.email.trim().toLowerCase();
        existingEmails.add(key);
        addLookupMatch(byEmail, key, row);
      }
      if (row.index_number) {
        const key = row.index_number.trim().toLowerCase();
        existingIndexes.add(key);
        addLookupMatch(byIndex, key, row);
      }
    }
  }

  const deptByCode = new Map(
    (departments ?? []).map((d) => [d.code.toUpperCase(), d.id])
  );
  const deptCodeById = new Map(
    (departments ?? []).map((d) => [d.id, d.code.toUpperCase()])
  );
  const assignedDeptCode =
    ctx.isDepartmentScoped && ctx.assignedDepartmentId
      ? deptCodeById.get(ctx.assignedDepartmentId) ?? null
      : null;
  const validDeptCodes = new Set(deptByCode.keys());

  const validation = validateStudentImportRows(
    workingRows,
    existingRegs,
    existingEmails,
    existingIndexes,
    validDeptCodes,
    {
      existingStudentIds,
      existingNics,
      allowOverwriteExisting: true,
      customFieldDefinitions,
      rowWarnings: rowWarningsMap,
    }
  );

  const warningsByRow = new Map<number, string[]>();
  for (const w of validation.warnings) {
    const list = warningsByRow.get(w.rowNumber) ?? [];
    list.push(w.message);
    warningsByRow.set(w.rowNumber, list);
  }

  interface PreviewRowItem {
    rowNumber: number;
    action: "insert" | "update" | "duplicate" | "error";
    registration_number: string | null;
    full_name: string | null;
    email: string | null;
    department_code: string | null;
    matchedBy?: string;
    existingStudent?: {
      id: string;
      registration_number: string;
      full_name: string;
    } | null;
    message?: string;
    warnings: string[];
  }

  const previewRows: PreviewRowItem[] = [];

  for (const row of validation.validRows) {
    const rowNumber =
      workingRows.findIndex(
        (wr) =>
          String(wr.registration_number ?? wr.reg_no ?? wr.RegistrationNumber ?? "")
            .trim()
            .toUpperCase() === row.registration_number
      ) + 2;
    previewRows.push({
      rowNumber: rowNumber >= 2 ? rowNumber : 2,
      action: "insert",
      registration_number: row.registration_number,
      full_name: row.full_name,
      email: row.email ?? null,
      department_code: row.department_code ?? null,
      warnings: [],
    });
  }

  // Recompute exact row numbers cleanly by mapping valid/update/dup/error items
  previewRows.length = 0;
  const regToRowNum = new Map<string, number>();
  workingRows.forEach((wr, idx) => {
    const reg = String(
      wr.registration_number ?? wr.reg_no ?? wr.RegistrationNumber ?? ""
    )
      .trim()
      .toUpperCase();
    if (reg && !regToRowNum.has(reg)) {
      regToRowNum.set(reg, idx + 2);
    }
  });

  let newInsertCount = 0;
  let errorDelta = 0;
  let updateCount = 0;

  for (const row of validation.validRows) {
    const rowNumber = regToRowNum.get(row.registration_number) ?? 2;
    const requestedDeptId = row.department_code
      ? deptByCode.get(row.department_code) ?? null
      : null;
    const scopeCheck = enforceDepartmentScope(ctx, requestedDeptId);
    if (!scopeCheck.ok) {
      errorDelta += 1;
      previewRows.push({
        rowNumber,
        action: "error",
        registration_number: row.registration_number,
        full_name: row.full_name,
        email: row.email ?? null,
        department_code: row.department_code ?? null,
        message: scopeCheck.error,
        warnings: warningsByRow.get(rowNumber) ?? [],
      });
      continue;
    }

    newInsertCount += 1;
    previewRows.push({
      rowNumber,
      action: "insert",
      registration_number: row.registration_number,
      full_name: row.full_name,
      email: row.email ?? null,
      department_code: row.department_code ?? assignedDeptCode ?? null,
      warnings: warningsByRow.get(rowNumber) ?? [],
    });
  }

  for (const upd of validation.updates) {
    const r = upd.row;
    const matchedRecords = new Map<string, ExistingStudentSummary>();
    const collect = (list: ExistingStudentSummary[] | undefined) => {
      for (const m of list ?? []) {
        matchedRecords.set(m.id, m);
      }
    };
    collect(byReg.get(r.registration_number.toUpperCase()));
    if (r.student_id) collect(byStudentId.get(r.student_id.toUpperCase()));
    if (r.nic_normalized) collect(byNic.get(r.nic_normalized));
    if (r.email) collect(byEmail.get(r.email.toLowerCase()));
    if (r.index_number) collect(byIndex.get(r.index_number.toLowerCase()));

    if (matchedRecords.size > 1) {
      errorDelta += 1;
      previewRows.push({
        rowNumber: upd.rowNumber,
        action: "error",
        registration_number: r.registration_number,
        full_name: r.full_name,
        email: r.email ?? null,
        department_code: r.department_code ?? null,
        message: "Identifier conflict: columns match multiple different existing student records.",
        warnings: warningsByRow.get(upd.rowNumber) ?? [],
      });
      continue;
    }

    const existingStudent = Array.from(matchedRecords.values())[0] ?? null;

    if (ctx.isDepartmentScoped) {
      const requestedDeptId = r.department_code
        ? deptByCode.get(r.department_code) ?? null
        : null;
      const scopeCheck = enforceDepartmentScope(ctx, requestedDeptId);
      if (!scopeCheck.ok) {
        errorDelta += 1;
        previewRows.push({
          rowNumber: upd.rowNumber,
          action: "error",
          registration_number: r.registration_number,
          full_name: r.full_name,
          email: r.email ?? null,
          department_code: r.department_code ?? null,
          message: scopeCheck.error,
          warnings: warningsByRow.get(upd.rowNumber) ?? [],
        });
        continue;
      }
      if (existingStudent && !canAccessDepartmentResource(ctx, existingStudent.department_id)) {
        errorDelta += 1;
        previewRows.push({
          rowNumber: upd.rowNumber,
          action: "error",
          registration_number: r.registration_number,
          full_name: r.full_name,
          email: r.email ?? null,
          department_code: r.department_code ?? null,
          message: "Department Representatives cannot update students outside their assigned department.",
          warnings: warningsByRow.get(upd.rowNumber) ?? [],
        });
        continue;
      }
    }

    updateCount += 1;
    previewRows.push({
      rowNumber: upd.rowNumber,
      action: "update",
      registration_number: r.registration_number,
      full_name: r.full_name,
      email: r.email ?? null,
      department_code: r.department_code ?? null,
      matchedBy: upd.matchedBy,
      existingStudent: existingStudent
        ? {
            id: existingStudent.id,
            registration_number: existingStudent.registration_number,
            full_name: existingStudent.full_name,
          }
        : null,
      message: `Matches existing student by ${upd.matchedBy.replace(/_/g, " ")}`,
      warnings: warningsByRow.get(upd.rowNumber) ?? [],
    });
  }

  for (const dup of validation.duplicates) {
    previewRows.push({
      rowNumber: dup.rowNumber,
      action: "duplicate",
      registration_number: dup.registration_number,
      full_name: null,
      email: dup.email ?? null,
      department_code: null,
      message: dup.reason,
      warnings: warningsByRow.get(dup.rowNumber) ?? [],
    });
  }

  for (const err of validation.errors) {
    const raw = workingRows[err.rowNumber - 2];
    previewRows.push({
      rowNumber: err.rowNumber,
      action: "error",
      registration_number: raw?.registration_number
        ? String(raw.registration_number)
        : null,
      full_name: raw?.full_name ? String(raw.full_name) : null,
      email: raw?.email ? String(raw.email) : null,
      department_code: raw?.department_code ? String(raw.department_code) : null,
      message: err.message,
      warnings: warningsByRow.get(err.rowNumber) ?? [],
    });
  }

  previewRows.sort((a, b) => a.rowNumber - b.rowNumber);

  return NextResponse.json(
    {
      summary: {
        totalRows: rawRows.length,
        newInserts: newInsertCount,
        existingMatches: updateCount,
        inFileDuplicates: validation.duplicates.length,
        errors: validation.errors.length + errorDelta,
        warnings: validation.warnings.length + globalWarnings.length,
      },
      globalWarnings,
      unmappedColumns,
      rows: previewRows,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
