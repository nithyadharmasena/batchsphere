import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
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

const nullableZScoreSchema = z
  .union([z.coerce.number().finite().min(-10).max(10), z.literal(""), z.null()])
  .optional();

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
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    status: z.enum(STUDENT_STATUSES).default("active"),
    verification_status: z.enum(VERIFICATION_STATUSES).optional(),
    bio: z.string().max(1000).optional().default(""),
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
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    status: z.enum(STUDENT_STATUSES).optional(),
    verification_status: z.enum(VERIFICATION_STATUSES).optional(),
    bio: z.string().max(1000).optional(),
    address: z.string().max(500).optional().nullable(),
    emergency_contact: z.string().max(250).optional().nullable(),
    custom_fields: customFieldsSchema,
  })
  .strict()
  .refine((val) => Object.keys(val).some((k) => k !== "id"), {
    message: "At least one student field must be provided",
  });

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
  value: number | "" | null | undefined
): number | null {
  if (value === null || value === undefined || value === "") return null;
  return Number.isFinite(value) ? value : null;
}

function stripSensitiveAuditFields(
  record: Record<string, unknown>
): Record<string, Json | undefined> {
  const sanitized: Record<string, Json | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "nic_normalized" || key === "date_of_birth") continue;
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
  if (deptParam && deptParam !== "all" && z.string().uuid().safeParse(deptParam).success) {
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
    console.error("[admin/students] Failed to list students:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load students." }, { status: 500 });
  }

  return NextResponse.json(
    {
      students: data ?? [],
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
  const normalizedNic = d.nic_normalized ? normalizeNicValue(d.nic_normalized) : null;
  const normalizedDob = d.date_of_birth ? normalizeDateValue(d.date_of_birth) : null;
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
    gender: d.gender ? normalizeGenderValue(d.gender) : null,
    district: normalizeOptionalText(d.district),
    school: normalizeOptionalText(d.school),
    z_score: normalizeOptionalZScore(d.z_score),
    phone: normalizeOptionalText(d.phone),
    whatsapp: normalizeOptionalText(d.whatsapp),
    personal_email: normalizeOptionalText(d.personal_email)?.toLowerCase() ?? null,
    guardian_name: normalizeOptionalText(d.guardian_name),
    guardian_phone: normalizeOptionalText(d.guardian_phone),
    department_id: d.department_id || null,
    status: d.status,
    verification_status:
      d.verification_status ??
      (d.status === "pending_verification" ? "pending" : "verified"),
    bio: d.bio,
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
    console.error("[admin/students] Failed to create student:", error.message);
    if (error.code === "23505") {
      return NextResponse.json(
        {
          error:
            "A student with that registration number, student ID, NIC, email, or index already exists.",
        },
        { status: 409 }
      );
    }
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid department selection." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to register student." }, { status: 500 });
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
  const admin = createAdminClient();

  const { data: existing, error: readErr } = await admin
    .from("students")
    .select(
      "id, registration_number, student_id, index_number, name_with_initials, full_name, good_name, email, gender, district, school, z_score, phone, whatsapp, personal_email, guardian_name, guardian_phone, department_id, status, verification_status, address, emergency_contact, custom_fields"
    )
    .eq("id", id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/students] Failed to read student for update:", readErr.message);
    return NextResponse.json({ error: "Failed to load student record." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const updatePayload: Database["public"]["Tables"]["students"]["Update"] = {};
  if (fields.registration_number !== undefined) {
    updatePayload.registration_number = fields.registration_number.toUpperCase();
  }
  if (fields.student_id !== undefined) {
    updatePayload.student_id = normalizeOptionalText(fields.student_id)?.toUpperCase() ?? null;
  }
  if (fields.index_number !== undefined) {
    updatePayload.index_number = normalizeOptionalText(fields.index_number);
  }
  if (fields.name_with_initials !== undefined) {
    updatePayload.name_with_initials = normalizeOptionalText(fields.name_with_initials);
  }
  if (fields.full_name !== undefined) {
    updatePayload.full_name = fields.full_name;
  }
  if (fields.good_name !== undefined) {
    updatePayload.good_name = normalizeOptionalText(fields.good_name);
  }
  if (fields.email !== undefined) {
    updatePayload.email = normalizeOptionalText(fields.email)?.toLowerCase() ?? null;
  }
  if (fields.nic_normalized !== undefined) {
    updatePayload.nic_normalized = fields.nic_normalized
      ? normalizeNicValue(fields.nic_normalized)
      : null;
  }
  if (fields.date_of_birth !== undefined) {
    updatePayload.date_of_birth = fields.date_of_birth
      ? normalizeDateValue(fields.date_of_birth)
      : null;
  }
  if (fields.gender !== undefined) {
    updatePayload.gender = fields.gender ? normalizeGenderValue(fields.gender) : null;
  }
  if (fields.district !== undefined) {
    updatePayload.district = normalizeOptionalText(fields.district);
  }
  if (fields.school !== undefined) {
    updatePayload.school = normalizeOptionalText(fields.school);
  }
  if (fields.z_score !== undefined) {
    updatePayload.z_score = normalizeOptionalZScore(fields.z_score);
  }
  if (fields.phone !== undefined) {
    updatePayload.phone = normalizeOptionalText(fields.phone);
  }
  if (fields.whatsapp !== undefined) {
    updatePayload.whatsapp = normalizeOptionalText(fields.whatsapp);
  }
  if (fields.personal_email !== undefined) {
    updatePayload.personal_email =
      normalizeOptionalText(fields.personal_email)?.toLowerCase() ?? null;
  }
  if (fields.guardian_name !== undefined) {
    updatePayload.guardian_name = normalizeOptionalText(fields.guardian_name);
  }
  if (fields.guardian_phone !== undefined) {
    updatePayload.guardian_phone = normalizeOptionalText(fields.guardian_phone);
  }
  if (fields.department_id !== undefined) {
    updatePayload.department_id = fields.department_id || null;
  }
  if (fields.status !== undefined) {
    updatePayload.status = fields.status;
  }
  if (fields.verification_status !== undefined) {
    updatePayload.verification_status = fields.verification_status;
  }
  if (fields.bio !== undefined) {
    updatePayload.bio = fields.bio;
  }
  if (fields.address !== undefined) {
    updatePayload.address = normalizeOptionalText(fields.address);
  }
  if (fields.emergency_contact !== undefined) {
    updatePayload.emergency_contact = normalizeOptionalText(fields.emergency_contact);
  }
  if (fields.custom_fields !== undefined) {
    updatePayload.custom_fields = sanitizeCustomFields(
      fields.custom_fields,
      (existing.custom_fields ?? {}) as Record<string, Json>
    );
  }

  const { data, error } = await admin
    .from("students")
    .update(updatePayload)
    .eq("id", id)
    .select("*, department:departments(*)")
    .single();

  if (error) {
    console.error("[admin/students] Failed to update student:", error.message);
    if (error.code === "23505") {
      return NextResponse.json(
        {
          error:
            "A student with that registration number, student ID, NIC, email, or index already exists.",
        },
        { status: 409 }
      );
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid department selection." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update student." }, { status: 500 });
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

  const parsed = adminStudentDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: deleted, error } = await admin
    .from("students")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, registration_number, email")
    .maybeSingle();

  if (error) {
    console.error("[admin/students] Failed to delete student:", error.message);
    return NextResponse.json({ error: "Failed to delete student." }, { status: 500 });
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
