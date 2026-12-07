import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { escapeLikePattern } from "@/lib/auth/redirects";
import { getStudentSession, type StudentSessionIdentity } from "@/lib/auth/student-session";
import { mergeAndValidateSetting } from "@/lib/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  PortalModuleConfig,
  PortalModuleKey,
  PortalModuleVisibility,
  PortalPolicySettings,
  PrivacyPolicySettings,
  RoleSlug,
  StudentStatus,
  VerificationStatus,
} from "@/types/database";

export interface PortalActor {
  authSource: "student_session" | "supabase";
  sessionId: string | null;
  userId: string;
  studentId: string | null;
  profileId: string | null;
  registrationNumber: string | null;
  studentCode: string | null;
  fullName: string;
  nameWithInitials: string | null;
  email: string;
  avatarUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  departmentCode: string | null;
  roles: RoleSlug[];
  permissions: Set<string>;
  isAdminOrRep: boolean;
  studentStatus: StudentStatus | null;
  verificationStatus: VerificationStatus | null;
}

export const ALL_PORTAL_MODULE_KEYS: PortalModuleKey[] = [
  "directory",
  "academics",
  "department_selection",
  "announcements",
  "surveys",
  "events",
  "tasks",
  "documents",
  "requests",
  "notifications",
];

interface StudentDetailsRow {
  registration_number: string;
  student_id: string | null;
  name_with_initials: string | null;
  department_id: string | null;
  status: StudentStatus;
  verification_status: VerificationStatus;
  department: { name: string; code: string } | null;
}

async function fetchSupabaseStudentDetails(studentId: string): Promise<StudentDetailsRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .select(
      "registration_number, student_id, name_with_initials, department_id, status, verification_status, department:departments(name, code)"
    )
    .eq("id", studentId)
    .maybeSingle();

  if (error) {
    console.error("[portal-auth] Failed to load student details:", error.message);
    return null;
  }

  return (data as unknown as StudentDetailsRow | null) ?? null;
}

export function buildStudentSessionActor(studentSession: StudentSessionIdentity): PortalActor {
  return {
    authSource: "student_session",
    sessionId: studentSession.sessionId,
    userId: studentSession.profileId ?? studentSession.studentId,
    studentId: studentSession.studentId,
    profileId: studentSession.profileId,
    registrationNumber: studentSession.registrationNumber,
    studentCode: studentSession.studentCode,
    fullName: studentSession.fullName,
    nameWithInitials: studentSession.nameWithInitials,
    email: studentSession.email ?? "",
    avatarUrl: null,
    departmentId: studentSession.departmentId,
    departmentName: studentSession.departmentName,
    departmentCode: studentSession.departmentCode,
    roles: ["student"],
    permissions: new Set<string>(),
    isAdminOrRep: false,
    studentStatus: studentSession.status,
    verificationStatus: studentSession.verificationStatus,
  };
}

export const getPortalActor = cache(async (): Promise<PortalActor | null> => {
  const studentSession = await getStudentSession();
  if (studentSession) {
    return buildStudentSessionActor(studentSession);
  }

  const ctx = await getAuthContext();
  if (!ctx) return null;

  const studentDetails = ctx.studentId
    ? await fetchSupabaseStudentDetails(ctx.studentId)
    : null;

  return {
    authSource: "supabase",
    sessionId: null,
    userId: ctx.userId,
    studentId: ctx.studentId,
    profileId: ctx.userId,
    registrationNumber: studentDetails?.registration_number ?? null,
    studentCode: studentDetails?.student_id ?? null,
    fullName: ctx.fullName,
    nameWithInitials: studentDetails?.name_with_initials ?? null,
    email: ctx.email,
    avatarUrl: ctx.avatarUrl,
    departmentId: studentDetails?.department_id ?? null,
    departmentName: studentDetails?.department?.name ?? null,
    departmentCode: studentDetails?.department?.code ?? null,
    roles: ctx.roles,
    permissions: ctx.permissions,
    isAdminOrRep: ctx.isAdminOrRep,
    studentStatus: studentDetails?.status ?? null,
    verificationStatus: studentDetails?.verification_status ?? null,
  };
});

export async function requirePortalActor(): Promise<PortalActor> {
  const actor = await getPortalActor();
  if (!actor) {
    redirect("/");
  }
  return actor;
}

/**
 * Returns a Supabase client suitable for portal reads.
 * When `actor.authSource === "student_session"`, callers MUST strictly scope
 * queries to `actor.studentId`, `actor.departmentId`, and published content.
 */
export async function createPortalDataClient(actor: PortalActor) {
  if (actor.authSource === "student_session") {
    return createAdminClient();
  }
  return createClient();
}

export function hasPortalAdminBypass(actor: PortalActor): boolean {
  return actor.authSource === "supabase" && hasPermission(actor, "admin.access");
}

export interface ResolvedPortalModuleState {
  enabled: boolean;
  visibility: PortalModuleVisibility;
  isHidden: boolean;
  isReadOnly: boolean;
  isMaintenance: boolean;
  maintenanceMessage: string;
}

export function getPortalModuleState(
  portalPolicy: PortalPolicySettings,
  moduleKey: PortalModuleKey
): ResolvedPortalModuleState {
  const raw: PortalModuleConfig | undefined = portalPolicy.portal_modules?.[moduleKey];
  const enabled = raw?.enabled ?? true;
  const visibility: PortalModuleVisibility = raw?.visibility ?? "visible";
  const isHidden = !enabled || visibility === "hidden";
  const isMaintenance = enabled && visibility === "maintenance";
  const isReadOnly = enabled && visibility === "read_only";

  return {
    enabled,
    visibility,
    isHidden,
    isReadOnly,
    isMaintenance,
    maintenanceMessage:
      raw?.maintenance_message?.trim() ||
      "This portal section is currently undergoing scheduled maintenance.",
  };
}

export function getHiddenPortalModules(
  portalPolicy: PortalPolicySettings,
  actor?: PortalActor
): PortalModuleKey[] {
  if (actor && hasPortalAdminBypass(actor)) {
    return [];
  }
  return ALL_PORTAL_MODULE_KEYS.filter((key) => {
    const state = getPortalModuleState(portalPolicy, key);
    return state.isHidden;
  });
}

export function isDepartmentTargetMatch(
  targetDepartmentId: string | null | undefined,
  actorDepartmentId: string | null | undefined,
  allowAllDepartments = false
): boolean {
  if (allowAllDepartments || !targetDepartmentId) {
    return true;
  }
  return Boolean(actorDepartmentId && actorDepartmentId === targetDepartmentId);
}

export function isPortalContentVisible(
  item: {
    visibility_status?: string | null;
    published_at?: string | null;
    expires_at?: string | null;
    target_department_id?: string | null;
  },
  actor: PortalActor,
  nowMs = Date.now()
): boolean {
  if (hasPortalAdminBypass(actor)) {
    return true;
  }

  if (item.visibility_status && item.visibility_status !== "published") {
    return false;
  }

  if (item.published_at) {
    const publishedMs = Date.parse(item.published_at);
    if (Number.isFinite(publishedMs) && publishedMs > nowMs) {
      return false;
    }
  }

  if (item.expires_at) {
    const expiresMs = Date.parse(item.expires_at);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return false;
    }
  }

  return isDepartmentTargetMatch(item.target_department_id, actor.departmentId, false);
}

export interface PortalDirectoryEntry {
  id: string;
  registration_number: string;
  student_id: string | null;
  full_name: string;
  name_with_initials: string | null;
  email: string | null;
  phone: string | null;
  district: string | null;
  school: string | null;
  department_id: string | null;
  department_code: string | null;
  department_name: string | null;
  visible_custom_fields: Array<{ key: string; label: string; value: string }>;
}

export interface PortalDirectoryResult {
  entries: PortalDirectoryEntry[];
  totalCount: number;
  departments: Array<{ id: string; code: string; name: string }>;
  privacyVisibility: PrivacyPolicySettings["directory_visibility"];
  error: string | null;
}

/**
 * Privacy-filtered student directory loader for PortalDirectoryPage.
 * Supports both `bs_student_session` and Supabase actors, honors `privacy_policy`
 * and `student_custom_field_definitions.is_visible_to_student`, and strictly
 * excludes sensitive fields (`nic_normalized`, `date_of_birth`, guardian/address).
 */
export async function getPortalDirectoryEntries(
  actor: PortalActor,
  options: {
    query?: string;
    deptId?: string;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<PortalDirectoryResult> {
  const admin = createAdminClient();
  const normalizedQuery = (options.query ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const deptId = options.deptId?.trim() || "";
  const page = Math.max(1, Math.trunc(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 24)));

  const [policyRes, deptsRes, customDefsRes] = await Promise.all([
    admin.from("system_settings").select("value").eq("key", "privacy_policy").maybeSingle(),
    admin.from("departments").select("id, code, name").eq("is_active", true).order("code"),
    admin
      .from("student_custom_field_definitions")
      .select("key, label, is_visible_to_student")
      .eq("is_visible_to_student", true)
      .order("sort_order", { ascending: true }),
  ]);

  const privacyPolicy = mergeAndValidateSetting(
    "privacy_policy",
    policyRes.data?.value
  ).value;
  const departments = deptsRes.data ?? [];

  if (privacyPolicy.directory_visibility === "hidden" && !hasPortalAdminBypass(actor)) {
    return {
      entries: [],
      totalCount: 0,
      departments,
      privacyVisibility: privacyPolicy.directory_visibility,
      error: null,
    };
  }

  let studentQuery = admin
    .from("students")
    .select(
      "id, registration_number, student_id, full_name, name_with_initials, email, phone, district, school, department_id, custom_fields, department:departments(code, name)"
    )
    .eq("status", "active")
    .order("registration_number", { ascending: true })
    .limit(2000);

  if (privacyPolicy.directory_visibility === "verified_only") {
    studentQuery = studentQuery.eq("verification_status", "verified");
  }

  if (deptId) {
    studentQuery = studentQuery.eq("department_id", deptId);
  }

  // Note: escapeLikePattern is imported for SQL pattern safety if needed; when
  // privacyPolicy hides email, filtering in JS prevents email leakage via search.
  void escapeLikePattern;

  const { data: rawStudents, error: studentsErr } = await studentQuery;
  if (studentsErr) {
    console.error("[portal-auth] Failed to load portal directory:", studentsErr.message);
    return {
      entries: [],
      totalCount: 0,
      departments,
      privacyVisibility: privacyPolicy.directory_visibility,
      error: "Unable to load student directory right now.",
    };
  }

  const visibleDefs = customDefsRes.data ?? [];

  const mapped: PortalDirectoryEntry[] = (rawStudents ?? []).map((row) => {
    const dept = row.department as unknown as { code?: string; name?: string } | null;
    const customObj =
      row.custom_fields &&
      typeof row.custom_fields === "object" &&
      !Array.isArray(row.custom_fields)
        ? (row.custom_fields as Record<string, unknown>)
        : {};

    const visibleCustomFields = visibleDefs
      .map((def) => {
        const val = customObj[def.key];
        if (val === null || val === undefined || val === "") return null;
        return {
          key: def.key,
          label: def.label,
          value: typeof val === "boolean" ? (val ? "Yes" : "No") : String(val),
        };
      })
      .filter((item): item is { key: string; label: string; value: string } => item !== null);

    return {
      id: row.id,
      registration_number: row.registration_number,
      student_id: row.student_id,
      full_name: row.full_name,
      name_with_initials: row.name_with_initials,
      email: privacyPolicy.show_email_in_directory ? row.email : null,
      phone: privacyPolicy.show_phone_in_directory ? row.phone : null,
      district: row.district,
      school: row.school,
      department_id: row.department_id,
      department_code: dept?.code ?? null,
      department_name: dept?.name ?? null,
      visible_custom_fields: visibleCustomFields,
    };
  });

  const filtered = normalizedQuery
    ? mapped.filter((entry) => {
        const haystack = [
          entry.registration_number,
          entry.student_id,
          entry.full_name,
          entry.name_with_initials,
          entry.district,
          entry.school,
          entry.department_code,
          entry.department_name,
          entry.email,
          ...entry.visible_custom_fields.map((cf) => cf.value),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : mapped;

  const totalCount = filtered.length;
  const from = (page - 1) * pageSize;
  const entries = filtered.slice(from, from + pageSize);

  return {
    entries,
    totalCount,
    departments,
    privacyVisibility: privacyPolicy.directory_visibility,
    error: null,
  };
}
