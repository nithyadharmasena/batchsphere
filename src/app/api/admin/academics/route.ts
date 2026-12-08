import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { departmentSchema } from "@/lib/validations/schemas";
import {
  STANDARD_SEMESTERS,
  computeStandardSemesterDates,
  formatStandardSemesterName,
  isCommonFoundationSemester,
} from "@/lib/academics/semesters";
import type { Database, Json } from "@/types/supabase";
import type { GradeRule, ModuleType, SemesterStatus } from "@/types/database";

type TableInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
type TableUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const DEPT_REP_GLOBAL_DENIED_MSG =
  "Department Representatives cannot manage global departments, academic years, semesters, or grading scales.";

const semesterStatusSchema = z.enum(["planned", "active", "completed", "archived"]);
const moduleTypeSchema = z.enum(["core", "elective", "optional", "non_gpa"]);

const gradeRuleItemSchema = z
  .object({
    grade: z.string().trim().min(1, "Grade letter is required").max(8),
    min_marks: z.coerce.number().min(0).max(100),
    max_marks: z.coerce.number().min(0).max(100),
    grade_point: z.coerce.number().min(0).max(10),
  })
  .strict()
  .refine((r) => r.max_marks >= r.min_marks, {
    message: "Max marks must be greater than or equal to min marks",
    path: ["max_marks"],
  });

const gradeRulesArraySchema = z
  .array(gradeRuleItemSchema)
  .min(1, "At least one grade rule is required")
  .max(25, "At most 25 grade rules are allowed")
  .superRefine((rules, ctx) => {
    const seen = new Set<string>();
    rules.forEach((rule, index) => {
      const upper = rule.grade.trim().toUpperCase();
      if (seen.has(upper)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate grade letter '${rule.grade}'`,
          path: [index, "grade"],
        });
      }
      seen.add(upper);
    });
  });

const moduleCreateSchema = z.object({
  kind: z.literal("module"),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  title: z.string().trim().min(3).max(200),
  credits: z.coerce.number().positive().max(30),
  semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  semester_number: z.coerce.number().int().min(1).max(12).optional().nullable(),
  academic_year_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  is_common: z.boolean().optional(),
  is_core: z.boolean().optional(),
  module_type: moduleTypeSchema.optional(),
  counts_toward_gpa: z.boolean().optional(),
  is_archived: z.boolean().optional(),
  description: z.string().max(2000).default(""),
});

const semesterCreateSchema = z.object({
  kind: z.literal("semester"),
  academic_year_id: z.string().uuid("Valid academic year ID is required"),
  semester_number: z.coerce.number().int().min(1).max(12),
  name: z.string().trim().min(2).max(80).optional(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
  is_current: z.boolean().default(false),
  status: semesterStatusSchema.optional(),
});

const seedStandardSemestersSchema = z.object({
  kind: z.literal("seed_standard_semesters"),
  academic_year_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

const gradingScaleCreateSchema = z.object({
  kind: z.literal("grading_scale"),
  name: z.string().trim().min(2, "Grading scale name is required").max(80),
  is_default: z.boolean().default(false),
  scale_rules: gradeRulesArraySchema,
});

const adminAcademicsCreateSchema = z
  .discriminatedUnion("kind", [
    departmentSchema.extend({ kind: z.literal("department") }),
    moduleCreateSchema,
    z.object({
      kind: z.literal("academic_year"),
      name: z.string().trim().min(3, "Academic year name is required").max(60),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
      is_current: z.boolean().default(false),
    }),
    semesterCreateSchema,
    seedStandardSemestersSchema,
    gradingScaleCreateSchema,
  ])
  .superRefine((data, ctx) => {
    if (
      (data.kind === "academic_year" || data.kind === "semester") &&
      data.end_date < data.start_date
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

const departmentPatchSchema = z
  .object({
    kind: z.literal("department"),
    id: z.string().uuid("Valid department ID is required"),
    code: z.string().trim().min(2).max(16).toUpperCase().optional(),
    name: z.string().trim().min(3).max(120).optional(),
    capacity: z.coerce.number().int().min(0).max(100000).optional(),
    hod_name: z.string().trim().max(160).optional().nullable(),
    description: z.string().max(2000).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

const modulePatchSchema = z
  .object({
    kind: z.literal("module"),
    id: z.string().uuid("Valid module ID is required"),
    code: z.string().trim().min(2).max(20).toUpperCase().optional(),
    title: z.string().trim().min(3).max(200).optional(),
    credits: z.coerce.number().positive().max(30).optional(),
    semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    semester_number: z.coerce.number().int().min(1).max(12).optional().nullable(),
    academic_year_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    is_common: z.boolean().optional(),
    is_core: z.boolean().optional(),
    module_type: moduleTypeSchema.optional(),
    counts_toward_gpa: z.boolean().optional(),
    is_archived: z.boolean().optional(),
    description: z.string().max(2000).optional(),
  })
  .strict();

const academicYearPatchSchema = z
  .object({
    kind: z.literal("academic_year"),
    id: z.string().uuid("Valid academic year ID is required"),
    name: z.string().trim().min(3, "Academic year name is required").max(60).optional(),
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
      .optional(),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD")
      .optional(),
    is_current: z.boolean().optional(),
  })
  .strict();

const semesterPatchSchema = z
  .object({
    kind: z.literal("semester"),
    id: z.string().uuid("Valid semester ID is required"),
    academic_year_id: z.string().uuid("Valid academic year ID is required").optional(),
    semester_number: z.coerce.number().int().min(1).max(12).optional(),
    name: z.string().trim().min(2).max(80).optional(),
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
      .optional(),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD")
      .optional(),
    is_current: z.boolean().optional(),
    status: semesterStatusSchema.optional(),
  })
  .strict();

const gradingScalePatchSchema = z
  .object({
    kind: z.literal("grading_scale"),
    id: z.string().uuid("Valid grading scale ID is required"),
    name: z.string().trim().min(2).max(80).optional(),
    is_default: z.boolean().optional(),
    scale_rules: gradeRulesArraySchema.optional(),
  })
  .strict();

const adminAcademicsPatchSchema = z
  .discriminatedUnion("kind", [
    departmentPatchSchema,
    modulePatchSchema,
    academicYearPatchSchema,
    semesterPatchSchema,
    gradingScalePatchSchema,
  ])
  .superRefine((data, ctx) => {
    const hasChanges = Object.entries(data).some(
      ([key, value]) => key !== "kind" && key !== "id" && value !== undefined
    );
    if (!hasChanges) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one field to update must be provided",
      });
    }
    if (
      (data.kind === "academic_year" || data.kind === "semester") &&
      data.start_date &&
      data.end_date &&
      data.end_date < data.start_date
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

const adminAcademicsDeleteSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("department"),
      id: z.string().uuid("Valid department ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("module"),
      id: z.string().uuid("Valid module ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("academic_year"),
      id: z.string().uuid("Valid academic year ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("semester"),
      id: z.string().uuid("Valid semester ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("grading_scale"),
      id: z.string().uuid("Valid grading scale ID is required"),
    })
    .strict(),
]);

function jsonResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = error.message ?? "";
  return /column .* does not exist|Could not find the .* column/i.test(msg);
}

function mapAcademicsError(
  error: { code?: string; message?: string },
  entityLabel: string,
  verb: "save" | "update" | "delete" = "save"
): NextResponse {
  console.error(
    `[admin/academics] ${verb} ${entityLabel} error:`,
    error.code ?? "UNKNOWN",
    error.message ?? "Unknown error"
  );
  if (error.code === "23505") {
    return jsonResponse(
      { error: `A ${entityLabel} with that identifier already exists.` },
      409
    );
  }
  if (error.code === "42501") {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  if (error.code === "23503" && verb === "delete") {
    return jsonResponse(
      { error: `Cannot delete ${entityLabel} because other records reference it.` },
      409
    );
  }
  if (error.code === "23503" || error.code === "23514" || error.code === "22P02") {
    return jsonResponse(
      { error: `Invalid ${entityLabel} reference or constraint value.` },
      400
    );
  }
  if (error.code === "PGRST116") {
    return jsonResponse({ error: `${entityLabel} not found.` }, 404);
  }
  return jsonResponse({ error: `Failed to ${verb} ${entityLabel}.` }, 500);
}

type RefCheckPromise = PromiseLike<{
  data: { id: string }[] | null;
  error: { code?: string; message: string } | null;
}>;

async function hasAnyReference(
  check: RefCheckPromise,
  fallbackCheck?: () => RefCheckPromise
): Promise<{ ok: true; referenced: boolean } | { ok: false; message: string }> {
  const { data, error } = await check;
  if (error) {
    if (error.code === "42501" && fallbackCheck) {
      const fb = await fallbackCheck();
      if (fb.error) {
        return { ok: false, message: fb.error.message };
      }
      return { ok: true, referenced: (fb.data?.length ?? 0) > 0 };
    }
    return { ok: false, message: error.message };
  }
  return { ok: true, referenced: (data?.length ?? 0) > 0 };
}

function isGlobalOnlyKind(kind: string): boolean {
  return (
    kind === "department" ||
    kind === "academic_year" ||
    kind === "semester" ||
    kind === "seed_standard_semesters" ||
    kind === "grading_scale"
  );
}

interface SemesterLookupRow {
  id: string;
  semester_number: number;
  academic_year_id: string;
  name: string;
}

async function lookupSemesterMeta(
  supabase: Awaited<ReturnType<typeof createClient>>,
  semesterId: string | null | undefined
): Promise<SemesterLookupRow | null> {
  const normalized = typeof semesterId === "string" ? semesterId.trim() : "";
  if (!normalized) return null;

  const { data, error } = await supabase
    .from("semesters")
    .select("id, semester_number, academic_year_id, name")
    .eq("id", normalized)
    .maybeSingle();

  if (error || !data) return null;
  return data as SemesterLookupRow;
}

interface ModuleRowForDupCheck {
  id: string;
  code: string;
  semester_id?: string | null;
  department_id?: string | null;
  is_common?: boolean | null;
  is_archived?: boolean | null;
}

async function checkDuplicateActiveModuleCode(
  supabase: Awaited<ReturnType<typeof createClient>>,
  params: {
    excludeId?: string;
    code: string;
    semesterId: string | null;
    departmentId: string | null;
    isCommon: boolean;
  }
): Promise<string | null> {
  let { data, error } = await supabase
    .from("modules")
    .select("id, code, semester_id, department_id, is_common, is_archived")
    .eq("code", params.code)
    .limit(50);

  if (error && isMissingColumnError(error)) {
    const fallback = await supabase
      .from("modules")
      .select("id, code, semester_id, department_id")
      .eq("code", params.code)
      .limit(50);
    data = fallback.data as typeof data;
    error = fallback.error;
  }

  if (error || !Array.isArray(data)) return null;

  for (const raw of data as ModuleRowForDupCheck[]) {
    if (!raw || typeof raw.code !== "string") continue;
    if (params.excludeId && raw.id === params.excludeId) continue;
    if (raw.code.trim().toUpperCase() !== params.code) continue;
    if (raw.is_archived === true) continue;

    const sameSemester = (raw.semester_id ?? null) === params.semesterId;
    if (!sameSemester) continue;

    const rowIsCommon =
      typeof raw.is_common === "boolean" ? raw.is_common : raw.department_id === null;

    if (params.isCommon && rowIsCommon) {
      return `An active common module with code '${params.code}' already exists in this semester.`;
    }
    if (!params.isCommon && !rowIsCommon && (raw.department_id ?? null) === params.departmentId) {
      return `An active department module with code '${params.code}' already exists in this semester and department.`;
    }
  }

  return null;
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = adminAcademicsCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const input = parsed.data;

  if (ctx.isDepartmentScoped && isGlobalOnlyKind(input.kind)) {
    await recordAuditLog({
      actorId: ctx.userId,
      action: `CREATE_${input.kind.toUpperCase()}_DENIED`,
      category: "academics",
      status: "denied",
      entityType: input.kind,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();

  if (input.kind === "department") {
    const payload = {
      code: input.code,
      name: input.name,
      capacity: input.capacity,
      hod_name: input.hod_name?.trim() || null,
      description: input.description,
    };

    const { data, error } = await supabase
      .from("departments")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "department", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: data.id,
      newValues: payload,
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.kind === "semester") {
    const semName =
      input.name?.trim() || formatStandardSemesterName(input.semester_number);
    const semStatus: SemesterStatus =
      input.status ?? (input.is_current ? "active" : "planned");

    if (input.is_current) {
      const { error: clearErr } = await supabase
        .from("semesters")
        .update({ is_current: false })
        .eq("is_current", true);

      if (clearErr) {
        return mapAcademicsError(clearErr, "semester", "save");
      }
    }

    const fullPayload: TableInsert<"semesters"> = {
      academic_year_id: input.academic_year_id,
      semester_number: input.semester_number,
      name: semName,
      start_date: input.start_date,
      end_date: input.end_date,
      is_current: input.is_current,
      status: semStatus,
    };

    let { data, error } = await supabase
      .from("semesters")
      .insert(fullPayload)
      .select("*")
      .single();

    if (error && isMissingColumnError(error)) {
      const { status: _omittedStatus, ...legacyPayload } = fullPayload;
      void _omittedStatus;
      const retry = await supabase
        .from("semesters")
        .insert(legacyPayload as TableInsert<"semesters">)
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return mapAcademicsError(error ?? { message: "Insert failed" }, "semester", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_SEMESTER",
      category: "academics",
      entityType: "semester",
      entityId: data.id,
      newValues: fullPayload as unknown as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.kind === "seed_standard_semesters") {
    let targetYear: { id: string; name: string; start_date: string } | null = null;
    const requestedYearId = input.academic_year_id?.trim() || null;

    if (requestedYearId) {
      const { data, error } = await supabase
        .from("academic_years")
        .select("id, name, start_date")
        .eq("id", requestedYearId)
        .maybeSingle();
      if (error) {
        return mapAcademicsError(error, "academic year", "save");
      }
      targetYear = data;
    } else {
      const { data: years, error } = await supabase
        .from("academic_years")
        .select("id, name, start_date, is_current")
        .order("is_current", { ascending: false })
        .order("start_date", { ascending: false })
        .limit(5);
      if (error) {
        return mapAcademicsError(error, "academic year", "save");
      }
      targetYear = years?.[0] ?? null;
    }

    if (!targetYear) {
      return jsonResponse(
        { error: "Create an Academic Year first before initializing Semesters 1–8." },
        400
      );
    }

    const { data: existingSems, error: semErr } = await supabase
      .from("semesters")
      .select("id, academic_year_id, semester_number, is_current")
      .limit(100);

    if (semErr) {
      return mapAcademicsError(semErr, "semester", "save");
    }

    const existingForYear = new Set(
      (existingSems ?? [])
        .filter((s) => s.academic_year_id === targetYear.id)
        .map((s) => s.semester_number)
    );
    const hasAnyCurrent = (existingSems ?? []).some((s) => s.is_current);

    const rowsToInsert: TableInsert<"semesters">[] = [];
    for (const num of STANDARD_SEMESTERS) {
      if (existingForYear.has(num)) continue;
      const dates = computeStandardSemesterDates(targetYear.start_date, num);
      const makeCurrent = !hasAnyCurrent && num === 1 && rowsToInsert.length === 0;
      rowsToInsert.push({
        academic_year_id: targetYear.id,
        semester_number: num,
        name: formatStandardSemesterName(num),
        start_date: dates.start_date,
        end_date: dates.end_date,
        is_current: makeCurrent,
        status: makeCurrent ? "active" : "planned",
      });
    }

    if (rowsToInsert.length === 0) {
      return jsonResponse(
        {
          ok: true,
          createdCount: 0,
          skippedCount: STANDARD_SEMESTERS.length,
          data: [],
        },
        200
      );
    }

    let { data: inserted, error: insertErr } = await supabase
      .from("semesters")
      .insert(rowsToInsert)
      .select("*");

    if (insertErr && isMissingColumnError(insertErr)) {
      const legacyRows = rowsToInsert.map(({ status: _s, ...rest }) => {
        void _s;
        return rest as TableInsert<"semesters">;
      });
      const retry = await supabase.from("semesters").insert(legacyRows).select("*");
      inserted = retry.data;
      insertErr = retry.error;
    }

    if (insertErr) {
      return mapAcademicsError(insertErr, "semester", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "SEED_STANDARD_SEMESTERS",
      category: "academics",
      entityType: "semester",
      entityId: targetYear.id,
      newValues: {
        academic_year_id: targetYear.id,
        created_count: inserted?.length ?? rowsToInsert.length,
      },
    });

    return jsonResponse(
      {
        ok: true,
        createdCount: inserted?.length ?? rowsToInsert.length,
        skippedCount: STANDARD_SEMESTERS.length - rowsToInsert.length,
        data: inserted ?? [],
      },
      201
    );
  }

  if (input.kind === "grading_scale") {
    const sortedRules: GradeRule[] = [...input.scale_rules].sort(
      (a, b) => b.min_marks - a.min_marks
    );

    if (input.is_default) {
      const { error: clearErr } = await supabase
        .from("grading_scales")
        .update({ is_default: false })
        .eq("is_default", true);
      if (clearErr) {
        return mapAcademicsError(clearErr, "grading scale", "save");
      }
    }

    const payload: TableInsert<"grading_scales"> = {
      name: input.name,
      is_default: input.is_default,
      scale_rules: sortedRules,
    };

    const { data, error } = await supabase
      .from("grading_scales")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "grading scale", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_GRADING_SCALE",
      category: "academics",
      entityType: "grading_scale",
      entityId: data.id,
      newValues: {
        name: input.name,
        is_default: input.is_default,
        rules_count: sortedRules.length,
      },
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.kind === "module") {
    if (ctx.isDepartmentScoped && input.is_common === true) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "CREATE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        metadata: { reason: "dept_rep_cannot_create_common_module" },
      });
      return jsonResponse(
        { error: "Department Representatives cannot create or modify batch-wide common modules." },
        403
      );
    }

    const normalizedSemesterId = input.semester_id?.trim() || null;
    const semMeta = await lookupSemesterMeta(supabase, normalizedSemesterId);
    const effectiveSemesterNumber =
      input.semester_number ?? semMeta?.semester_number ?? null;
    const effectiveAcademicYearId =
      input.academic_year_id?.trim() || semMeta?.academic_year_id || null;

    let effectiveIsCommon: boolean;
    let effectiveDepartmentId: string | null;

    if (ctx.isDepartmentScoped) {
      const scope = enforceDepartmentScope(ctx, input.department_id);
      if (!scope.ok) {
        await recordAuditLog({
          actorId: ctx.userId,
          action: "CREATE_MODULE_DENIED",
          category: "academics",
          status: "denied",
          entityType: "module",
          metadata: { requested_department_id: input.department_id ?? null },
        });
        return jsonResponse({ error: scope.error }, scope.status);
      }
      effectiveIsCommon = false;
      effectiveDepartmentId = scope.departmentId;
    } else {
      const rawDeptId = input.department_id?.trim() || null;
      if (input.is_common === true) {
        effectiveIsCommon = true;
        effectiveDepartmentId = null;
      } else if (input.is_common === false) {
        effectiveIsCommon = false;
        effectiveDepartmentId = rawDeptId;
      } else if (rawDeptId) {
        effectiveIsCommon = false;
        effectiveDepartmentId = rawDeptId;
      } else if (
        effectiveSemesterNumber === null ||
        isCommonFoundationSemester(effectiveSemesterNumber)
      ) {
        effectiveIsCommon = true;
        effectiveDepartmentId = null;
      } else {
        effectiveIsCommon = false;
        effectiveDepartmentId = null;
      }

      if (
        !effectiveIsCommon &&
        effectiveSemesterNumber !== null &&
        effectiveSemesterNumber >= 3 &&
        !effectiveDepartmentId
      ) {
        return jsonResponse(
          {
            error:
              "Department-specific modules in Semesters 3–8+ require a target department (or explicitly mark the module as Common / Interdisciplinary).",
          },
          400
        );
      }
    }

    const effectiveModuleType: ModuleType =
      input.module_type ?? (input.is_core === false ? "elective" : "core");
    const effectiveIsCore =
      input.is_core !== undefined
        ? input.is_core && effectiveModuleType !== "non_gpa"
        : effectiveModuleType === "core";
    const effectiveCountsTowardGpa =
      effectiveModuleType === "non_gpa"
        ? false
        : (input.counts_toward_gpa ?? true);
    const effectiveIsArchived = input.is_archived ?? false;

    if (!effectiveIsArchived) {
      const dupErr = await checkDuplicateActiveModuleCode(supabase, {
        code: input.code,
        semesterId: normalizedSemesterId,
        departmentId: effectiveDepartmentId,
        isCommon: effectiveIsCommon,
      });
      if (dupErr) {
        return jsonResponse({ error: dupErr }, 409);
      }
    }

    const fullPayload: TableInsert<"modules"> = {
      code: input.code,
      title: input.title,
      credits: input.credits,
      semester_id: normalizedSemesterId,
      semester_number: effectiveSemesterNumber,
      academic_year_id: effectiveAcademicYearId,
      department_id: effectiveDepartmentId,
      is_common: effectiveIsCommon,
      is_core: effectiveIsCore,
      module_type: effectiveModuleType,
      counts_toward_gpa: effectiveCountsTowardGpa,
      is_archived: effectiveIsArchived,
      description: input.description,
    };

    let { data, error } = await supabase
      .from("modules")
      .insert(fullPayload)
      .select("*")
      .single();

    if (error && isMissingColumnError(error)) {
      const legacyPayload = {
        code: input.code,
        title: input.title,
        credits: input.credits,
        semester_id: normalizedSemesterId,
        department_id: effectiveDepartmentId,
        is_core: effectiveIsCore,
        description: input.description,
      };
      const retry = await supabase
        .from("modules")
        .insert(legacyPayload)
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return mapAcademicsError(error ?? { message: "Insert failed" }, "module", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: data.id,
      newValues: fullPayload as unknown as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.is_current) {
    const { error: clearErr } = await supabase
      .from("academic_years")
      .update({ is_current: false })
      .eq("is_current", true);

    if (clearErr) {
      return mapAcademicsError(clearErr, "academic year", "save");
    }
  }

  const payload = {
    name: input.name,
    start_date: input.start_date,
    end_date: input.end_date,
    is_current: input.is_current,
  };

  const { data, error } = await supabase
    .from("academic_years")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    return mapAcademicsError(error, "academic year", "save");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: data.id,
    newValues: payload,
  });

  return jsonResponse({ ok: true, data }, 201);
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return jsonResponse({ error: "Authentication required" }, 401);
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const parsed = adminAcademicsPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      { error: "Validation failed", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;

  if (ctx.isDepartmentScoped && isGlobalOnlyKind(input.kind)) {
    await recordAuditLog({
      actorId: ctx.userId,
      action: `UPDATE_${input.kind.toUpperCase()}_DENIED`,
      category: "academics",
      status: "denied",
      entityType: input.kind,
      entityId: input.id,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();

  if (input.kind === "department") {
    const { data: existing, error: fetchErr } = await supabase
      .from("departments")
      .select("id, code, name, capacity, hod_name, description, is_active")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "department", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Department not found." }, 404);
    }

    const updatePayload: TableUpdate<"departments"> = {};
    if (input.code !== undefined) updatePayload.code = input.code;
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.capacity !== undefined) updatePayload.capacity = input.capacity;
    if (input.hod_name !== undefined) {
      updatePayload.hod_name = input.hod_name?.trim() || null;
    }
    if (input.description !== undefined) updatePayload.description = input.description;
    if (input.is_active !== undefined) updatePayload.is_active = input.is_active;

    const { data, error } = await supabase
      .from("departments")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "department", "update");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: data.id,
      oldValues: existing as unknown as Record<string, Json>,
      newValues: updatePayload as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  if (input.kind === "semester") {
    let { data: existing, error: fetchErr } = await supabase
      .from("semesters")
      .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current, status")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr && isMissingColumnError(fetchErr)) {
      const retry = await supabase
        .from("semesters")
        .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current")
        .eq("id", input.id)
        .maybeSingle();
      existing = retry.data as typeof existing;
      fetchErr = retry.error;
    }

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "semester", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Semester not found." }, 404);
    }

    const effectiveStart = input.start_date ?? existing.start_date;
    const effectiveEnd = input.end_date ?? existing.end_date;
    if (effectiveEnd < effectiveStart) {
      return jsonResponse({ error: "End date must be on or after start date." }, 400);
    }

    if (input.is_current === true && !existing.is_current) {
      const { error: clearErr } = await supabase
        .from("semesters")
        .update({ is_current: false })
        .neq("id", input.id)
        .eq("is_current", true);

      if (clearErr) {
        return mapAcademicsError(clearErr, "semester", "update");
      }
    }

    const updatePayload: TableUpdate<"semesters"> = {};
    if (input.academic_year_id !== undefined) {
      updatePayload.academic_year_id = input.academic_year_id;
    }
    if (input.semester_number !== undefined) {
      updatePayload.semester_number = input.semester_number;
    }
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.start_date !== undefined) updatePayload.start_date = input.start_date;
    if (input.end_date !== undefined) updatePayload.end_date = input.end_date;
    if (input.is_current !== undefined) updatePayload.is_current = input.is_current;
    if (input.status !== undefined) updatePayload.status = input.status;

    let { data, error } = await supabase
      .from("semesters")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error && isMissingColumnError(error)) {
      const { status: _omittedStatus, ...legacyUpdate } = updatePayload;
      void _omittedStatus;
      if (Object.keys(legacyUpdate).length === 0) {
        data = { ...existing, ...updatePayload } as typeof data;
        error = null;
      } else {
        const retry = await supabase
          .from("semesters")
          .update(legacyUpdate)
          .eq("id", input.id)
          .select("*")
          .single();
        data = retry.data;
        error = retry.error;
      }
    }

    if (error || !data) {
      return mapAcademicsError(error ?? { message: "Update failed" }, "semester", "update");
    }

    // Best-effort sync of semester_number / academic_year_id onto linked modules
    if (
      input.semester_number !== undefined ||
      input.academic_year_id !== undefined
    ) {
      const modSync: TableUpdate<"modules"> = {};
      if (input.semester_number !== undefined) {
        modSync.semester_number = input.semester_number;
      }
      if (input.academic_year_id !== undefined) {
        modSync.academic_year_id = input.academic_year_id;
      }
      await supabase.from("modules").update(modSync).eq("semester_id", input.id);
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_SEMESTER",
      category: "academics",
      entityType: "semester",
      entityId: data.id,
      oldValues: existing as unknown as Record<string, Json>,
      newValues: updatePayload as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  if (input.kind === "grading_scale") {
    const { data: existing, error: fetchErr } = await supabase
      .from("grading_scales")
      .select("id, name, is_default, scale_rules")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "grading scale", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Grading scale not found." }, 404);
    }

    if (input.is_default === true && !existing.is_default) {
      const { error: clearErr } = await supabase
        .from("grading_scales")
        .update({ is_default: false })
        .neq("id", input.id)
        .eq("is_default", true);
      if (clearErr) {
        return mapAcademicsError(clearErr, "grading scale", "update");
      }
    }

    const updatePayload: TableUpdate<"grading_scales"> = {};
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.is_default !== undefined) updatePayload.is_default = input.is_default;
    if (input.scale_rules !== undefined) {
      updatePayload.scale_rules = [...input.scale_rules].sort(
        (a, b) => b.min_marks - a.min_marks
      );
    }

    const { data, error } = await supabase
      .from("grading_scales")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "grading scale", "update");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_GRADING_SCALE",
      category: "academics",
      entityType: "grading_scale",
      entityId: data.id,
      oldValues: {
        name: existing.name,
        is_default: existing.is_default,
      },
      newValues: {
        name: updatePayload.name ?? existing.name,
        is_default: updatePayload.is_default ?? existing.is_default,
        rules_count: updatePayload.scale_rules?.length ?? existing.scale_rules?.length ?? 0,
      },
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  if (input.kind === "module") {
    if (ctx.isDepartmentScoped && !ctx.assignedDepartmentId) {
      const missingScope = enforceDepartmentScope(ctx, null);
      if (!missingScope.ok) {
        return jsonResponse({ error: missingScope.error }, missingScope.status);
      }
    }

    let { data: existing, error: fetchErr } = await supabase
      .from("modules")
      .select(
        "id, code, title, credits, semester_id, semester_number, academic_year_id, department_id, is_common, is_core, module_type, counts_toward_gpa, is_archived, description"
      )
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr && isMissingColumnError(fetchErr)) {
      const retry = await supabase
        .from("modules")
        .select("id, code, title, credits, semester_id, department_id, is_core, description")
        .eq("id", input.id)
        .maybeSingle();
      existing = retry.data as typeof existing;
      fetchErr = retry.error;
    }

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "module", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Module not found." }, 404);
    }

    if (!canAccessDepartmentResource(ctx, existing.department_id)) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "UPDATE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        entityId: input.id,
        metadata: { existing_department_id: existing.department_id },
      });
      return jsonResponse(
        { error: "Department Representatives cannot target or modify another department." },
        403
      );
    }

    if (ctx.isDepartmentScoped && input.is_common === true) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "UPDATE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        entityId: input.id,
        metadata: { reason: "dept_rep_cannot_mark_common" },
      });
      return jsonResponse(
        { error: "Department Representatives cannot create or modify batch-wide common modules." },
        403
      );
    }

    const nextSemesterId =
      input.semester_id !== undefined
        ? input.semester_id?.trim() || null
        : existing.semester_id;

    let semMeta: SemesterLookupRow | null = null;
    if (input.semester_id !== undefined && nextSemesterId) {
      semMeta = await lookupSemesterMeta(supabase, nextSemesterId);
    }

    const nextSemesterNumber =
      input.semester_number !== undefined
        ? input.semester_number
        : input.semester_id !== undefined
          ? (semMeta?.semester_number ?? null)
          : (existing.semester_number ?? null);

    const nextAcademicYearId =
      input.academic_year_id !== undefined
        ? input.academic_year_id?.trim() || null
        : input.semester_id !== undefined
          ? (semMeta?.academic_year_id ?? null)
          : (existing.academic_year_id ?? null);

    const existingIsCommon =
      typeof existing.is_common === "boolean"
        ? existing.is_common
        : existing.department_id === null;

    let nextDepartmentId: string | null = existing.department_id;
    let nextIsCommon: boolean = existingIsCommon;

    if (ctx.isDepartmentScoped) {
      if (input.department_id !== undefined) {
        const targetScope = enforceDepartmentScope(ctx, input.department_id);
        if (!targetScope.ok) {
          await recordAuditLog({
            actorId: ctx.userId,
            action: "UPDATE_MODULE_DENIED",
            category: "academics",
            status: "denied",
            entityType: "module",
            entityId: input.id,
            metadata: { requested_department_id: input.department_id ?? null },
          });
          return jsonResponse({ error: targetScope.error }, targetScope.status);
        }
        nextDepartmentId = targetScope.departmentId;
      }
      nextIsCommon = false;
    } else {
      if (input.is_common === true) {
        nextIsCommon = true;
        nextDepartmentId = null;
      } else if (input.is_common === false) {
        nextIsCommon = false;
        if (input.department_id !== undefined) {
          nextDepartmentId = input.department_id?.trim() || null;
        }
      } else if (input.department_id !== undefined) {
        const cleanedDept = input.department_id?.trim() || null;
        nextDepartmentId = cleanedDept;
        nextIsCommon = cleanedDept === null;
      }

      if (
        !nextIsCommon &&
        nextSemesterNumber !== null &&
        nextSemesterNumber >= 3 &&
        !nextDepartmentId
      ) {
        return jsonResponse(
          {
            error:
              "Department-specific modules in Semesters 3–8+ require a target department (or explicitly mark the module as Common / Interdisciplinary).",
          },
          400
        );
      }
    }

    const existingModuleType: ModuleType =
      existing.module_type ?? (existing.is_core === false ? "elective" : "core");
    const nextModuleType: ModuleType =
      input.module_type !== undefined
        ? input.module_type
        : input.is_core !== undefined
          ? input.is_core
            ? "core"
            : existingModuleType === "core"
              ? "elective"
              : existingModuleType
          : existingModuleType;

    const nextIsCore =
      input.is_core !== undefined
        ? input.is_core && nextModuleType !== "non_gpa"
        : input.module_type !== undefined
          ? nextModuleType === "core"
          : existing.is_core;

    const nextCountsTowardGpa =
      nextModuleType === "non_gpa"
        ? false
        : input.counts_toward_gpa !== undefined
          ? input.counts_toward_gpa
          : (existing.counts_toward_gpa ?? true);

    const nextIsArchived =
      input.is_archived !== undefined
        ? input.is_archived
        : (existing.is_archived ?? false);

    const nextCode = input.code ?? existing.code;
    const scopeOrCodeChanged =
      input.code !== undefined ||
      input.semester_id !== undefined ||
      input.department_id !== undefined ||
      input.is_common !== undefined ||
      (input.is_archived === false && existing.is_archived === true);

    if (scopeOrCodeChanged && !nextIsArchived) {
      const dupErr = await checkDuplicateActiveModuleCode(supabase, {
        excludeId: input.id,
        code: nextCode,
        semesterId: nextSemesterId,
        departmentId: nextDepartmentId,
        isCommon: nextIsCommon,
      });
      if (dupErr) {
        return jsonResponse({ error: dupErr }, 409);
      }
    }

    const updatePayload: TableUpdate<"modules"> = {};
    if (input.code !== undefined) updatePayload.code = input.code;
    if (input.title !== undefined) updatePayload.title = input.title;
    if (input.credits !== undefined) updatePayload.credits = input.credits;
    if (input.semester_id !== undefined) {
      updatePayload.semester_id = nextSemesterId;
      updatePayload.semester_number = nextSemesterNumber;
      updatePayload.academic_year_id = nextAcademicYearId;
    } else {
      if (input.semester_number !== undefined) {
        updatePayload.semester_number = nextSemesterNumber;
      }
      if (input.academic_year_id !== undefined) {
        updatePayload.academic_year_id = nextAcademicYearId;
      }
    }
    if (input.department_id !== undefined || input.is_common !== undefined) {
      updatePayload.department_id = nextDepartmentId;
      updatePayload.is_common = nextIsCommon;
    }
    if (input.is_core !== undefined || input.module_type !== undefined) {
      updatePayload.is_core = nextIsCore;
      updatePayload.module_type = nextModuleType;
    }
    if (
      input.counts_toward_gpa !== undefined ||
      input.module_type === "non_gpa"
    ) {
      updatePayload.counts_toward_gpa = nextCountsTowardGpa;
    }
    if (input.is_archived !== undefined) {
      updatePayload.is_archived = nextIsArchived;
    }
    if (input.description !== undefined) {
      updatePayload.description = input.description;
    }

    let { data, error } = await supabase
      .from("modules")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error && isMissingColumnError(error)) {
      const legacyUpdate: TableUpdate<"modules"> = {};
      if (updatePayload.code !== undefined) legacyUpdate.code = updatePayload.code;
      if (updatePayload.title !== undefined) legacyUpdate.title = updatePayload.title;
      if (updatePayload.credits !== undefined) legacyUpdate.credits = updatePayload.credits;
      if (updatePayload.semester_id !== undefined) {
        legacyUpdate.semester_id = updatePayload.semester_id;
      }
      if (updatePayload.department_id !== undefined) {
        legacyUpdate.department_id = updatePayload.department_id;
      }
      if (updatePayload.is_core !== undefined) legacyUpdate.is_core = updatePayload.is_core;
      if (updatePayload.description !== undefined) {
        legacyUpdate.description = updatePayload.description;
      }

      if (Object.keys(legacyUpdate).length === 0) {
        data = { ...existing, ...updatePayload } as typeof data;
        error = null;
      } else {
        const retry = await supabase
          .from("modules")
          .update(legacyUpdate)
          .eq("id", input.id)
          .select("*")
          .single();
        data = retry.data;
        error = retry.error;
      }
    }

    if (error || !data) {
      return mapAcademicsError(error ?? { message: "Update failed" }, "module", "update");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: data.id,
      oldValues: existing as unknown as Record<string, Json>,
      newValues: updatePayload as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("academic_years")
    .select("id, name, start_date, end_date, is_current")
    .eq("id", input.id)
    .maybeSingle();

  if (fetchErr) {
    return mapAcademicsError(fetchErr, "academic year", "update");
  }
  if (!existing) {
    return jsonResponse({ error: "Academic year not found." }, 404);
  }

  const effectiveStart = input.start_date ?? existing.start_date;
  const effectiveEnd = input.end_date ?? existing.end_date;
  if (effectiveEnd < effectiveStart) {
    return jsonResponse(
      { error: "End date must be on or after start date." },
      400
    );
  }

  if (input.is_current === true && !existing.is_current) {
    const { error: clearErr } = await supabase
      .from("academic_years")
      .update({ is_current: false })
      .neq("id", input.id)
      .eq("is_current", true);

    if (clearErr) {
      return mapAcademicsError(clearErr, "academic year", "update");
    }
  }

  const updatePayload: TableUpdate<"academic_years"> = {};
  if (input.name !== undefined) updatePayload.name = input.name;
  if (input.start_date !== undefined) updatePayload.start_date = input.start_date;
  if (input.end_date !== undefined) updatePayload.end_date = input.end_date;
  if (input.is_current !== undefined) updatePayload.is_current = input.is_current;

  const { data, error } = await supabase
    .from("academic_years")
    .update(updatePayload)
    .eq("id", input.id)
    .select("*")
    .single();

  if (error) {
    return mapAcademicsError(error, "academic year", "update");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: data.id,
    oldValues: existing as unknown as Record<string, Json>,
    newValues: updatePayload as Record<string, Json | undefined>,
  });

  return jsonResponse({ ok: true, data }, 200);
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return jsonResponse({ error: "Authentication required" }, 401);
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const parsed = adminAcademicsDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      { error: "Validation failed", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;

  if (ctx.isDepartmentScoped && isGlobalOnlyKind(input.kind)) {
    await recordAuditLog({
      actorId: ctx.userId,
      action: `DELETE_${input.kind.toUpperCase()}_DENIED`,
      category: "academics",
      status: "denied",
      entityType: input.kind,
      entityId: input.id,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();
  const admin = createAdminClient();

  if (input.kind === "department") {
    const { data: existing, error: fetchErr } = await supabase
      .from("departments")
      .select("id, code, name, capacity, hod_name, description, is_active")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "department", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Department not found." }, 404);
    }

    const refResults = await Promise.all([
      hasAnyReference(
        admin.from("students").select("id").eq("department_id", input.id).limit(1),
        () => supabase.from("students").select("id").eq("department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("modules").select("id").eq("department_id", input.id).limit(1),
        () => supabase.from("modules").select("id").eq("department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("user_roles").select("id").eq("department_id", input.id).limit(1),
        () => supabase.from("user_roles").select("id").eq("department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin
          .from("department_preferences")
          .select("id")
          .eq("department_id", input.id)
          .limit(1),
        () =>
          supabase
            .from("department_preferences")
            .select("id")
            .eq("department_id", input.id)
            .limit(1)
      ),
      hasAnyReference(
        admin
          .from("department_allocations")
          .select("id")
          .eq("department_id", input.id)
          .limit(1),
        () =>
          supabase
            .from("department_allocations")
            .select("id")
            .eq("department_id", input.id)
            .limit(1)
      ),
      hasAnyReference(
        admin
          .from("announcements")
          .select("id")
          .eq("target_department_id", input.id)
          .limit(1),
        () =>
          supabase
            .from("announcements")
            .select("id")
            .eq("target_department_id", input.id)
            .limit(1)
      ),
      hasAnyReference(
        admin.from("events").select("id").eq("target_department_id", input.id).limit(1),
        () => supabase.from("events").select("id").eq("target_department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("tasks").select("id").eq("target_department_id", input.id).limit(1),
        () => supabase.from("tasks").select("id").eq("target_department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("surveys").select("id").eq("target_department_id", input.id).limit(1),
        () => supabase.from("surveys").select("id").eq("target_department_id", input.id).limit(1)
      ),
    ]);

    for (const res of refResults) {
      if (!res.ok) {
        console.error("[admin/academics] department reference check failed:", res.message);
        return jsonResponse({ error: "Failed to verify department references." }, 500);
      }
      if (res.referenced) {
        return jsonResponse(
          {
            error:
              "Cannot delete department because existing student or academic records reference it. Mark it inactive instead.",
          },
          409
        );
      }
    }

    const { error: deleteErr } = await supabase
      .from("departments")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "department", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  if (input.kind === "semester") {
    let { data: existing, error: fetchErr } = await supabase
      .from("semesters")
      .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current, status")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr && isMissingColumnError(fetchErr)) {
      const retry = await supabase
        .from("semesters")
        .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current")
        .eq("id", input.id)
        .maybeSingle();
      existing = retry.data as typeof existing;
      fetchErr = retry.error;
    }

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "semester", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Semester not found." }, 404);
    }

    const refResults = await Promise.all([
      hasAnyReference(
        admin.from("modules").select("id").eq("semester_id", input.id).limit(1),
        () => supabase.from("modules").select("id").eq("semester_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("enrolments").select("id").eq("semester_id", input.id).limit(1),
        () => supabase.from("enrolments").select("id").eq("semester_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("results").select("id").eq("semester_id", input.id).limit(1),
        () => supabase.from("results").select("id").eq("semester_id", input.id).limit(1)
      ),
    ]);

    for (const res of refResults) {
      if (!res.ok) {
        console.error("[admin/academics] semester reference check failed:", res.message);
        return jsonResponse({ error: "Failed to verify semester references." }, 500);
      }
      if (res.referenced) {
        return jsonResponse(
          {
            error:
              "Cannot delete semester because existing modules, enrolments, or results reference it. Archive it instead.",
          },
          409
        );
      }
    }

    const { error: deleteErr } = await supabase
      .from("semesters")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "semester", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_SEMESTER",
      category: "academics",
      entityType: "semester",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  if (input.kind === "grading_scale") {
    const { data: existing, error: fetchErr } = await supabase
      .from("grading_scales")
      .select("id, name, is_default")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "grading scale", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Grading scale not found." }, 404);
    }
    if (existing.is_default) {
      return jsonResponse(
        {
          error:
            "Cannot delete the active default grading scale. Set another grading scale as default first.",
        },
        409
      );
    }

    const { error: deleteErr } = await supabase
      .from("grading_scales")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "grading scale", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_GRADING_SCALE",
      category: "academics",
      entityType: "grading_scale",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  if (input.kind === "module") {
    if (ctx.isDepartmentScoped && !ctx.assignedDepartmentId) {
      const missingScope = enforceDepartmentScope(ctx, null);
      if (!missingScope.ok) {
        return jsonResponse({ error: missingScope.error }, missingScope.status);
      }
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("modules")
      .select("id, code, title, credits, semester_id, department_id, is_core, description")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "module", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Module not found." }, 404);
    }

    if (!canAccessDepartmentResource(ctx, existing.department_id)) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "DELETE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        entityId: input.id,
        metadata: { existing_department_id: existing.department_id },
      });
      return jsonResponse(
        { error: "Department Representatives cannot target or modify another department." },
        403
      );
    }

    const refResults = await Promise.all([
      hasAnyReference(
        admin.from("enrolments").select("id").eq("module_id", input.id).limit(1),
        () => supabase.from("enrolments").select("id").eq("module_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("results").select("id").eq("module_id", input.id).limit(1),
        () => supabase.from("results").select("id").eq("module_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("tasks").select("id").eq("module_id", input.id).limit(1),
        () => supabase.from("tasks").select("id").eq("module_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("documents").select("id").eq("module_id", input.id).limit(1),
        () => supabase.from("documents").select("id").eq("module_id", input.id).limit(1)
      ),
    ]);

    for (const res of refResults) {
      if (!res.ok) {
        console.error("[admin/academics] module reference check failed:", res.message);
        return jsonResponse({ error: "Failed to verify module references." }, 500);
      }
      if (res.referenced) {
        return jsonResponse(
          {
            error:
              "Cannot delete module because existing enrolments, results, tasks, or documents reference it.",
          },
          409
        );
      }
    }

    const { error: deleteErr } = await supabase
      .from("modules")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "module", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("academic_years")
    .select("id, name, start_date, end_date, is_current")
    .eq("id", input.id)
    .maybeSingle();

  if (fetchErr) {
    return mapAcademicsError(fetchErr, "academic year", "delete");
  }
  if (!existing) {
    return jsonResponse({ error: "Academic year not found." }, 404);
  }

  const semesterRef = await hasAnyReference(
    admin.from("semesters").select("id").eq("academic_year_id", input.id).limit(1),
    () => supabase.from("semesters").select("id").eq("academic_year_id", input.id).limit(1)
  );
  if (!semesterRef.ok) {
    console.error("[admin/academics] academic year reference check failed:", semesterRef.message);
    return jsonResponse({ error: "Failed to verify academic year references." }, 500);
  }
  if (semesterRef.referenced) {
    return jsonResponse(
      {
        error: "Cannot delete academic year because existing semesters reference it.",
      },
      409
    );
  }

  const { error: deleteErr } = await supabase
    .from("academic_years")
    .delete()
    .eq("id", input.id);

  if (deleteErr) {
    return mapAcademicsError(deleteErr, "academic year", "delete");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: input.id,
    oldValues: existing as unknown as Record<string, Json>,
  });

  return jsonResponse({ ok: true }, 200);
}
