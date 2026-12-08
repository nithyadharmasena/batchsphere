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
  normalizeDateValue,
  normalizeGenderValue,
  normalizeNicValue,
  isValidNicOrId,
} from "@/lib/import/column-mapper";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import { adminStudentDeleteSchema } from "@/lib/validations/schemas";
import type { Database, Json } from "@/types/supabase";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

const STUDENT_STATUSES = [
  "pending_verification",
  "active",
  "suspended",
  "graduated",
  "withdrawn",
] as const;

const VERIFICATION_STATUSES = [
  "unverified",
  "pending",
  "verified",
  "rejected",
] as const;

const ALLOWED_SORT_FIELDS = [
  "registration_number",
  "full_name",
  "created_at",
  "district",
] as const;

type SortField = (typeof ALLOWED_SORT_FIELDS)[number];

const CUSTOM_FIELD_KEY_RE = /^[a-z][a-z0-9_]{1,48}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const customFieldsSchema = z
  .record(
    z.string(),
    z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null()])
  )
  .optional();

const nullableEmailSchema = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === "" || z.string().email().safeParse(v).success, {
    message: "Invalid email address",
  })
  .optional()
  .nullable();

const nullableDateSchema = z
  .string()
  .trim()
  .max(32)
  .refine((v) => v === "" || normalizeDateValue(v) !== null, {
    message: "Invalid date of birth (expected YYYY-MM-DD)",
  })
  .optional()
  .nullable();

const nullableNicSchema = z
  .string()
  .trim()
  .max(40)
  .refine(
    (v) => {
      if (v === "") return true;
      const norm = normalizeNicValue(v);
      return norm !== null && isValidNicOrId(norm);
    },
    { message: "Invalid NIC or national ID format" }
  )
  .optional()
  .nullable();

const nullableZScoreSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed === "") return null;
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : Number.NaN;
    }
    if (typeof val === "number") return val;
    return Number.NaN;
  },
  z
    .number({ invalid_type_error: "Z-Score must be a valid number" })
    .finite("Z-Score must be a valid number")
    .refine(
      (v) => {
        const rounded = Math.round(v * 10000) / 10000;
        return rounded > -100 && rounded < 100;
      },
      { message: "Z-Score must be strictly between -100 and 100" }
    )
    .nullable()
    .optional()
);

const nullableDepartmentIdSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed === "" ? null : trimmed;
    }
    return val;
  },
  z.string().uuid("Invalid department selection").nullable().optional()
);

const adminStudentCreateSchema = z
  .object({
    registration_number: z.string().trim().min(2, "Registration number is required").max(40),
    student_id: z.string().trim().max(40).optional().nullable(),
    index_number: z.string().trim().max(40).optional().nullable(),
    name_with_initials: z.string().trim().max(160).optional().nullable(),
    full_name: z.string().trim().min(2, "Full name is required").max(160),
    good_name: z.string().trim().max(100).optional().nullable(),
    email: nullableEmailSchema,
    nic_normalized: nullableNicSchema,
    date_of_birth: nullableDateSchema,
    gender: z.string().trim().max(40).optional().nullable(),
    district: z.string().trim().max(100).optional().nullable(),
    school: z.string().trim().max(200).optional().nullable(),
    z_score: nullableZScoreSchema,
    phone: z.string().trim().max(40).optional().nullable(),
    whatsapp: z.string().trim().max(40).optional().nullable(),
    personal_email: nullableEmailSchema,
    guardian_name: z.string().trim().max(160).optional().nullable(),
    guardian_phone: z.string().trim().max(40).optional().nullable(),
    department_id: nullableDepartmentIdSchema,
    status: z.enum(STUDENT_STATUSES).default("active"),
    verification_status: z.enum(VERIFICATION_STATUSES).optional(),
    bio: z.string().max(1000).optional().nullable().default(""),
    address: z.string().max(500).optional().nullable(),
    emergency_contact: z.string().max(250).optional().nullable(),
    custom_fields: customFieldsSchema,
  })
  .strict();

const adminStudentPatchSchema = z
  .object({
    id: z.string().uuid("Valid student ID is required"),
    registration_number: z.string().trim().min(2).max(40).optional(),
    student_id: z.string().trim().max(40).optional().nullable(),
    index_number: z.string().trim().max(40).optional().nullable(),
    name_with_initials: z.string().trim().max(160).optional().nullable(),
    full_name: z.string().trim().min(2).max(160).optional(),
    good_name: z.string().trim().max(100).optional().nullable(),
    email: nullableEmailSchema,
    nic_normalized: nullableNicSchema,
    date_of_birth: nullableDateSchema,
    gender: z.string().trim().max(40).optional().nullable(),
    district: z.string().trim().max(100).optional().nullable(),
    school: z.string().trim().max(200).optional().nullable(),
    z_score: nullableZScoreSchema,
    phone: z.string().trim().max(40).optional().nullable(),
    whatsapp: z.string().trim().max(40).optional().nullable(),
    personal_email: nullableEmailSchema,
    guardian_name: z.string().trim().max(160).optional().nullable(),
    guardian_phone: z.string().trim().max(40).optional().nullable(),
    department_id: nullableDepartmentIdSchema,
    status: z.enum(STUDENT_STATUSES).optional(),
    verification_status: z.enum(VERIFICATION_STATUSES).optional(),
    bio: z.string().max(1000).optional().nullable(),
    address: z.string().max(500).optional().nullable(),
    emergency_contact: z.string().max(250).optional().nullable(),
    custom_fields: customFieldsSchema,
  })
  .strict();

function sanitizeCustomFields(
  input: Record<string, string | number | boolean | null> | undefined,
  existing?: Record<string, Json>
): Record<string, Json> {
  const result: Record<string, Json> = existing ? { ...existing } : {};
  if (!input) return result;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = rawKey.trim();
    if (!CUSTOM_FIELD_KEY_RE.test(key) || FORBIDDEN_KEYS.has(key)) continue;
    if (rawValue === null || rawValue === undefined) {
      delete result[key];
      continue;
    }
    if (typeof rawValue === "string") {
      const trimmed = rawValue.trim();
      if (!trimmed) {
        delete result[key];
      } else {
        result[key] = trimmed;
      }
      continue;
    }
    result[key] = rawValue;
  }
  return result;
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalZScore(
  value: number | null | undefined
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10000) / 10000;
  if (rounded >= 100 || rounded <= -100) return null;
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}

function redactPiiFromDbText(value: string | null | undefined): string | null {
  if (!value) return null;
  return value
    .replace(
      /Key\s+\(([^)]+)\)=\(([^)]*)\)/gi,
      (_match, cols: string) => `Key (${cols})=([REDACTED])`
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, "[REDACTED_DATE]")
    .replace(/\b(?:\d{9}[VX]|\d{12})\b/gi, "[REDACTED_NIC]");
}

function mapStudentDbError(
  operation: "read" | "create" | "update" | "delete",
  error: PostgrestLikeError
): NextResponse {
  console.error(`[admin/students] Failed to ${operation} student:`, {
    code: error.code ?? null,
    message: redactPiiFromDbText(error.message),
    details: redactPiiFromDbText(error.details),
    hint: redactPiiFromDbText(error.hint),
  });

  switch (error.code) {
    case "23505": {
      const combined = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
      let message =
        "A student with that registration number, student ID, NIC, email, or index already exists.";
      if (combined.includes("registration_number")) {
        message = "A student with that registration number already exists.";
      } else if (combined.includes("student_id")) {
        message = "A student with that student ID already exists.";
      } else if (combined.includes("nic_normalized")) {
        message = "A student with that NIC / National ID already exists.";
      } else if (combined.includes("index_number")) {
        message = "A student with that index number already exists.";
      } else if (combined.includes("email")) {
        message = "A student with that email address already exists.";
      }
      return NextResponse.json({ error: message }, { status: 409 });
    }
    case "23503":
      return NextResponse.json({ error: "Invalid department selection." }, { status: 400 });
    case "23502":
      return NextResponse.json({ error: "A required student field is missing." }, { status: 400 });
    case "23514":
      return NextResponse.json(
        { error: "Invalid value for one or more student fields." },
        { status: 400 }
      );
    case "22P02":
      return NextResponse.json(
        { error: "Invalid format for one or more student fields." },
        { status: 400 }
      );
    case "22003":
      return NextResponse.json(
        { error: "Numeric value out of range (Z-Score must be between -99.9999 and 99.9999)." },
        { status: 400 }
      );
    case "42501":
      return NextResponse.json(
        {
          error:
            "You do not have permission to modify this student record (check role or department scope).",
        },
        { status: 403 }
      );
    case "PGRST116":
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    default: {
      const fallbackByOp: Record<typeof operation, string> = {
        read: "Failed to load students.",
        create: "Failed to register student.",
        update: "Failed to update student.",
        delete: "Failed to delete student.",
      };
      return NextResponse.json({ error: fallbackByOp[operation] }, { status: 500 });
    }
  }
}

function areJsonRecordsEqual(
  a: Record<string, Json>,
  b: Record<string, Json>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function stripSensitiveAuditFields(
  record: Record<string, unknown>
): Record<string, Json | undefined> {
  const sanitized: Record<string, Json | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    if (
      key === "nic_normalized" ||
      key === "date_of_birth" ||
      key === "search_text" ||
      key === "department"
    ) {
      continue;
    }
    sanitized[key] = value as Json | undefined;
  }
  return sanitized;
}

function buildAdminSearchTokenOrFilter(token: string): string {
  const safeToken = escapeLikePattern(
    token.replace(/["(),]/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  );
  const pattern = `%${safeToken}%`;
  const clauses = [
    `search_text.ilike.${pattern}`,
    `registration_number.ilike.${pattern}`,
    `student_id.ilike.${pattern}`,
    `index_number.ilike.${pattern}`,
    `name_with_initials.ilike.${pattern}`,
    `full_name.ilike.${pattern}`,
    `good_name.ilike.${pattern}`,
    `email.ilike.${pattern}`,
    `phone.ilike.${pattern}`,
    `whatsapp.ilike.${pattern}`,
    `district.ilike.${pattern}`,
    `school.ilike.${pattern}`,
  ];
  const nicCandidate = token.replace(/[\s-]+/g, "").toUpperCase();
  if (/^[A-Z0-9]{2,32}$/.test(nicCandidate)) {
    clauses.push(`nic_normalized.ilike.%${escapeLikePattern(nicCandidate)}%`);
  }
  return clauses.join(",");
}

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = checkRateLimit(`admin-students:get:${ctx.userId}:${getClientIp(request)}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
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

  const { searchParams } = new URL(request.url);
  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawLimit = Number(searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const rawQ = searchParams.get("q") ?? "";
  const normalizedQ = rawQ.trim().replace(/\s+/g, " ").slice(0, 120);
  const statusParam = searchParams.get("status");
  const deptParam = searchParams.get("dept");
  const districtParam = searchParams.get("district")?.trim().slice(0, 100);
  const genderParam = searchParams.get("gender")?.trim().slice(0, 40);
  const sortParam = searchParams.get("sort");
  const dirParam = searchParams.get("dir");

  if (scope.scoped && deptParam && deptParam !== "all") {
    if (!z.string().uuid().safeParse(deptParam).success) {
      return NextResponse.json(
        { error: "Invalid department filter" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    const deptScope = enforceDepartmentScope(ctx, deptParam);
    if (!deptScope.ok) {
      return NextResponse.json(
        { error: deptScope.error },
        { status: deptScope.status, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  const sortField: SortField = ALLOWED_SORT_FIELDS.includes(sortParam as SortField)
    ? (sortParam as SortField)
    : "registration_number";
  const sortAsc = dirParam !== "desc";

  const supabase = await createClient();
  let query = supabase
    .from("students")
    .select("*, department:departments(*)", { count: "exact" });

  if (
    statusParam &&
    statusParam !== "all" &&
    (STUDENT_STATUSES as readonly string[]).includes(statusParam)
  ) {
    query = query.eq("status", statusParam as (typeof STUDENT_STATUSES)[number]);
  }
  if (scope.scoped && scope.departmentId) {
    query = query.eq("department_id", scope.departmentId);
  } else if (deptParam && deptParam !== "all" && z.string().uuid().safeParse(deptParam).success) {
    query = query.eq("department_id", deptParam);
  }
  if (districtParam && districtParam !== "all") {
    query = query.eq("district", districtParam);
  }
  if (genderParam && genderParam !== "all") {
    query = query.eq("gender", genderParam);
  }

  if (normalizedQ) {
    const collapsedNic = normalizedQ.replace(/[\s-]+/g, "").toUpperCase();
    const isDirectNicQuery =
      /^\d{9}[VX]$/.test(collapsedNic) || /^\d{12}$/.test(collapsedNic);

    if (isDirectNicQuery) {
      query = query.or(
        `nic_normalized.ilike.%${escapeLikePattern(collapsedNic)}%,search_text.ilike.%${escapeLikePattern(normalizedQ.toLowerCase())}%`
      );
    } else {
      const tokens = normalizedQ
        .replace(/["(),]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4);
      for (const token of tokens) {
        query = query.or(buildAdminSearchTokenOrFilter(token));
      }
    }
  }

  if (sortField === "district") {
    query = query
      .order("district", { ascending: sortAsc, nullsFirst: false })
      .order("registration_number", { ascending: true });
  } else {
    query = query.order(sortField, { ascending: sortAsc });
    if (sortField !== "registration_number") {
      query = query.order("registration_number", { ascending: true });
    }
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    return mapStudentDbError("read", error);
  }

  const canViewSensitiveStudentData =
    hasPermission(ctx, "*") ||
    hasPermission(ctx, "students.edit") ||
    hasPermission(ctx, "students.verify");

  const visibleStudents = (data ?? []).map((student) => {
    if (canViewSensitiveStudentData) {
      return student;
    }
    const { nic_normalized: _nic, date_of_birth: _dob, ...safeStudent } = student as Record<
      string,
      unknown
    >;
    return safeStudent;
  });

  return NextResponse.json(
    {
      students: visibleStudents,
      pagination: { page, limit, total: count ?? 0 },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = checkRateLimit(`admin-students:write:${ctx.userId}:${getClientIp(request)}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminStudentCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const deptScope = enforceDepartmentScope(ctx, d.department_id);
  if (!deptScope.ok) {
    return NextResponse.json(
      { error: deptScope.error },
      { status: deptScope.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const normalizedNic = normalizeOptionalText(d.nic_normalized)
    ? normalizeNicValue(d.nic_normalized)
    : null;
  const normalizedDob = normalizeOptionalText(d.date_of_birth)
    ? normalizeDateValue(d.date_of_birth)
    : null;
  const normalizedEmail = normalizeOptionalText(d.email)?.toLowerCase() ?? null;
  const normalizedStudentId = normalizeOptionalText(d.student_id)?.toUpperCase() ?? null;

  const payload: Database["public"]["Tables"]["students"]["Insert"] = {
    registration_number: d.registration_number.toUpperCase(),
    student_id: normalizedStudentId,
    index_number: normalizeOptionalText(d.index_number),
    name_with_initials: normalizeOptionalText(d.name_with_initials),
    full_name: d.full_name,
    good_name: normalizeOptionalText(d.good_name),
    email: normalizedEmail,
    nic_normalized: normalizedNic,
    date_of_birth: normalizedDob,
    gender: normalizeOptionalText(d.gender) ? normalizeGenderValue(d.gender) : null,
    district: normalizeOptionalText(d.district),
    school: normalizeOptionalText(d.school),
    z_score: normalizeOptionalZScore(d.z_score),
    phone: normalizeOptionalText(d.phone),
    whatsapp: normalizeOptionalText(d.whatsapp),
    personal_email: normalizeOptionalText(d.personal_email)?.toLowerCase() ?? null,
    guardian_name: normalizeOptionalText(d.guardian_name),
    guardian_phone: normalizeOptionalText(d.guardian_phone),
    department_id: deptScope.departmentId,
    status: d.status,
    verification_status:
      d.verification_status ??
      (d.status === "pending_verification" ? "pending" : "verified"),
    bio: d.bio ?? "",
    address: normalizeOptionalText(d.address),
    emergency_contact: normalizeOptionalText(d.emergency_contact),
    custom_fields: sanitizeCustomFields(d.custom_fields),
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .insert(payload)
    .select("*, department:departments(*)")
    .single();

  if (error) {
    return mapStudentDbError("create", error);
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "CREATE_STUDENT",
    category: "students",
    status: "success",
    entityType: "student",
    entityId: data.id,
    newValues: stripSensitiveAuditFields(payload as Record<string, unknown>),
    metadata: {
      has_nic: Boolean(normalizedNic),
      has_dob: Boolean(normalizedDob),
    },
  });

  return NextResponse.json(
    { ok: true, student: data },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = checkRateLimit(`admin-students:write:${ctx.userId}:${getClientIp(request)}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminStudentPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { id, ...fields } = parsed.data;
  const supabase = await createClient();

  const { data: existing, error: readErr } = await supabase
    .from("students")
    .select("*, department:departments(*)")
    .eq("id", id)
    .maybeSingle();

  if (readErr) {
    return mapStudentDbError("read", readErr);
  }
  if (!existing) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  if (!canAccessDepartmentResource(ctx, existing.department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only update students in their assigned department." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const updatePayload: Database["public"]["Tables"]["students"]["Update"] = {};
  if (fields.registration_number !== undefined) {
    const nextReg = fields.registration_number.toUpperCase();
    if (nextReg !== existing.registration_number) {
      updatePayload.registration_number = nextReg;
    }
  }
  if (fields.student_id !== undefined) {
    const nextSid = normalizeOptionalText(fields.student_id)?.toUpperCase() ?? null;
    if (nextSid !== (existing.student_id ?? null)) {
      updatePayload.student_id = nextSid;
    }
  }
  if (fields.index_number !== undefined) {
    const nextIdx = normalizeOptionalText(fields.index_number);
    if (nextIdx !== (existing.index_number ?? null)) {
      updatePayload.index_number = nextIdx;
    }
  }
  if (fields.name_with_initials !== undefined) {
    const nextNwi = normalizeOptionalText(fields.name_with_initials);
    if (nextNwi !== (existing.name_with_initials ?? null)) {
      updatePayload.name_with_initials = nextNwi;
    }
  }
  if (fields.full_name !== undefined) {
    if (fields.full_name !== existing.full_name) {
      updatePayload.full_name = fields.full_name;
    }
  }
  if (fields.good_name !== undefined) {
    const nextGood = normalizeOptionalText(fields.good_name);
    if (nextGood !== (existing.good_name ?? null)) {
      updatePayload.good_name = nextGood;
    }
  }
  if (fields.email !== undefined) {
    const nextEmail = normalizeOptionalText(fields.email)?.toLowerCase() ?? null;
    if (nextEmail !== (existing.email ?? null)) {
      updatePayload.email = nextEmail;
    }
  }
  if (fields.nic_normalized !== undefined) {
    const nextNic = normalizeOptionalText(fields.nic_normalized)
      ? normalizeNicValue(fields.nic_normalized)
      : null;
    if (nextNic !== (existing.nic_normalized ?? null)) {
      updatePayload.nic_normalized = nextNic;
    }
  }
  if (fields.date_of_birth !== undefined) {
    const nextDob = normalizeOptionalText(fields.date_of_birth)
      ? normalizeDateValue(fields.date_of_birth)
      : null;
    if (nextDob !== (existing.date_of_birth ?? null)) {
      updatePayload.date_of_birth = nextDob;
    }
  }
  if (fields.gender !== undefined) {
    const nextGender = normalizeOptionalText(fields.gender)
      ? normalizeGenderValue(fields.gender)
      : null;
    if (nextGender !== (existing.gender ?? null)) {
      updatePayload.gender = nextGender;
    }
  }
  if (fields.district !== undefined) {
    const nextDistrict = normalizeOptionalText(fields.district);
    if (nextDistrict !== (existing.district ?? null)) {
      updatePayload.district = nextDistrict;
    }
  }
  if (fields.school !== undefined) {
    const nextSchool = normalizeOptionalText(fields.school);
    if (nextSchool !== (existing.school ?? null)) {
      updatePayload.school = nextSchool;
    }
  }
  if (fields.z_score !== undefined) {
    const nextZ = normalizeOptionalZScore(fields.z_score);
    const existingZ =
      existing.z_score !== null && existing.z_score !== undefined
        ? normalizeOptionalZScore(Number(existing.z_score))
        : null;
    if (nextZ !== existingZ) {
      updatePayload.z_score = nextZ;
    }
  }
  if (fields.phone !== undefined) {
    const nextPhone = normalizeOptionalText(fields.phone);
    if (nextPhone !== (existing.phone ?? null)) {
      updatePayload.phone = nextPhone;
    }
  }
  if (fields.whatsapp !== undefined) {
    const nextWhatsapp = normalizeOptionalText(fields.whatsapp);
    if (nextWhatsapp !== (existing.whatsapp ?? null)) {
      updatePayload.whatsapp = nextWhatsapp;
    }
  }
  if (fields.personal_email !== undefined) {
    const nextPersonalEmail =
      normalizeOptionalText(fields.personal_email)?.toLowerCase() ?? null;
    if (nextPersonalEmail !== (existing.personal_email ?? null)) {
      updatePayload.personal_email = nextPersonalEmail;
    }
  }
  if (fields.guardian_name !== undefined) {
    const nextGuardianName = normalizeOptionalText(fields.guardian_name);
    if (nextGuardianName !== (existing.guardian_name ?? null)) {
      updatePayload.guardian_name = nextGuardianName;
    }
  }
  if (fields.guardian_phone !== undefined) {
    const nextGuardianPhone = normalizeOptionalText(fields.guardian_phone);
    if (nextGuardianPhone !== (existing.guardian_phone ?? null)) {
      updatePayload.guardian_phone = nextGuardianPhone;
    }
  }
  if (fields.department_id !== undefined) {
    const deptScope = enforceDepartmentScope(ctx, fields.department_id);
    if (!deptScope.ok) {
      return NextResponse.json(
        { error: deptScope.error },
        { status: deptScope.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (deptScope.departmentId !== (existing.department_id ?? null)) {
      updatePayload.department_id = deptScope.departmentId;
    }
  }
  if (fields.status !== undefined && fields.status !== existing.status) {
    updatePayload.status = fields.status;
  }
  if (
    fields.verification_status !== undefined &&
    fields.verification_status !== existing.verification_status
  ) {
    updatePayload.verification_status = fields.verification_status;
  }
  if (fields.bio !== undefined) {
    const nextBio = fields.bio ?? "";
    if (nextBio !== (existing.bio ?? "")) {
      updatePayload.bio = nextBio;
    }
  }
  if (fields.address !== undefined) {
    const nextAddress = normalizeOptionalText(fields.address);
    if (nextAddress !== (existing.address ?? null)) {
      updatePayload.address = nextAddress;
    }
  }
  if (fields.emergency_contact !== undefined) {
    const nextEmergency = normalizeOptionalText(fields.emergency_contact);
    if (nextEmergency !== (existing.emergency_contact ?? null)) {
      updatePayload.emergency_contact = nextEmergency;
    }
  }
  if (fields.custom_fields !== undefined) {
    const existingCustom = (existing.custom_fields ?? {}) as Record<string, Json>;
    const mergedCustom = sanitizeCustomFields(fields.custom_fields, existingCustom);
    if (!areJsonRecordsEqual(mergedCustom, existingCustom)) {
      updatePayload.custom_fields = mergedCustom;
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      { ok: true, student: existing },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data, error } = await supabase
    .from("students")
    .update(updatePayload)
    .eq("id", id)
    .select("*, department:departments(*)")
    .single();

  if (error) {
    return mapStudentDbError("update", error);
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "UPDATE_STUDENT",
    category: "students",
    status: "success",
    entityType: "student",
    entityId: id,
    oldValues: stripSensitiveAuditFields(existing as Record<string, unknown>),
    newValues: stripSensitiveAuditFields(updatePayload as Record<string, unknown>),
    metadata: {
      nic_updated: fields.nic_normalized !== undefined,
      dob_updated: fields.date_of_birth !== undefined,
    },
  });

  return NextResponse.json(
    { ok: true, student: data },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.edit") && !hasPermission(ctx, "students.delete")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = checkRateLimit(`admin-students:write:${ctx.userId}:${getClientIp(request)}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminStudentDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("students")
    .select("id, registration_number, email, department_id")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    return mapStudentDbError("read", readErr);
  }
  if (!existing) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }
  if (!canAccessDepartmentResource(ctx, existing.department_id)) {
    return NextResponse.json(
      { error: "Department Representatives can only delete students in their assigned department." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: deleted, error } = await supabase
    .from("students")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, registration_number, email")
    .maybeSingle();

  if (error) {
    return mapStudentDbError("delete", error);
  }
  if (!deleted) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "DELETE_STUDENT",
    category: "students",
    status: "success",
    entityType: "student",
    entityId: deleted.id,
    oldValues: deleted,
  });

  return NextResponse.json(
    { ok: true, id: deleted.id },
    { headers: { "Cache-Control": "no-store" } }
  );
}
