import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AuditActorType, AuditStatus } from "@/types/database";
import type { Json } from "@/types/supabase";

const REDACTED_VALUE = "[REDACTED]";
const SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:nic|nic_normalized|dob|date_of_birth|password|token|secret|cookie|authorization)(?:$|_)/;

const SYSTEM_ROLE_PRIORITY: Record<string, { label: string; rank: number }> = {
  batch_owner: { label: "Super Admin", rank: 1 },
  super_admin: { label: "Super Admin", rank: 1 },
  main_representative: { label: "Main Representative", rank: 10 },
  assistant_representative: { label: "Assistant Representative", rank: 15 },
  academic_representative: { label: "Academic Representative", rank: 20 },
  department_representative: { label: "Department Representative", rank: 30 },
  event_coordinator: { label: "Event Coordinator", rank: 35 },
  finance_representative: { label: "Finance Representative", rank: 36 },
};

const ROLE_CHANGE_ACTIONS = new Set([
  "ASSIGN_ROLE",
  "ASSIGN_ROLE_DENIED",
  "REVOKE_ROLE",
  "REVOKE_ROLE_DENIED",
  "CREATE_ROLE",
  "CREATE_CUSTOM_ROLE",
  "CREATE_ROLE_DENIED",
  "UPDATE_ROLE",
  "UPDATE_CUSTOM_ROLE",
  "MODIFY_ROLE_DENIED",
  "DELETE_ROLE",
  "DELETE_CUSTOM_ROLE",
  "DELETE_ROLE_DENIED",
  "GRANT_ROLE_PERMISSION",
  "REVOKE_ROLE_PERMISSION",
  "TOGGLE_ROLE_PERMISSION",
  "TOGGLE_ROLE_PERMISSION_DENIED",
  "UPDATE_ROLE_PERMISSIONS",
  "BOOTSTRAP_SUPER_ADMIN",
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
  return SENSITIVE_KEY_PATTERN.test(normalized);
}

function sanitizeJsonValue(value: unknown, seen: WeakSet<object>): Json | undefined {
  if (value === undefined) return undefined;
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) return REDACTED_VALUE;
    seen.add(value);
    const items: Json[] = [];
    for (const item of value) {
      const sanitized = sanitizeJsonValue(item, seen);
      items.push(sanitized === undefined ? null : sanitized);
    }
    return items;
  }

  if (typeof value === "object") {
    if (seen.has(value)) return REDACTED_VALUE;
    seen.add(value);
    const result: Record<string, Json | undefined> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (entryValue === undefined) continue;
      if (isSensitiveKey(key)) {
        result[key] = REDACTED_VALUE;
      } else {
        const sanitized = sanitizeJsonValue(entryValue, seen);
        if (sanitized !== undefined) {
          result[key] = sanitized;
        }
      }
    }
    return result;
  }

  return String(value);
}

export function redactSensitiveAuditValues(
  input: Record<string, Json | undefined> | null | undefined
): Record<string, Json> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }

  const seen = new WeakSet<object>();
  seen.add(input);
  const redacted: Record<string, Json> = {};

  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (isSensitiveKey(key)) {
      redacted[key] = REDACTED_VALUE;
    } else {
      const sanitized = sanitizeJsonValue(value, seen);
      if (sanitized !== undefined) {
        redacted[key] = sanitized;
      }
    }
  }

  return redacted;
}

function toTitleCaseSlug(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function unwrapRelationObject(val: unknown): Record<string, unknown> | null {
  if (!val) return null;
  if (Array.isArray(val)) {
    const first = val[0];
    return first && typeof first === "object" ? (first as Record<string, unknown>) : null;
  }
  return typeof val === "object" ? (val as Record<string, unknown>) : null;
}

export function formatDepartmentScopeLabel(
  code?: string | null,
  name?: string | null
): string | null {
  const cleanCode = typeof code === "string" && code.trim().length > 0 ? code.trim() : null;
  const cleanName = typeof name === "string" && name.trim().length > 0 ? name.trim() : null;
  if (cleanCode && cleanName) {
    return cleanCode.toLowerCase() === cleanName.toLowerCase()
      ? cleanCode
      : `${cleanCode} — ${cleanName}`;
  }
  return cleanCode ?? cleanName ?? null;
}

export function formatAuditRoleName(
  slugOrName?: string | null,
  displayName?: string | null,
  departmentCode?: string | null
): string {
  const rawSlug = typeof slugOrName === "string" ? slugOrName.trim() : "";
  const rawDisplay = typeof displayName === "string" ? displayName.trim() : "";
  const normalizedSlug = rawSlug.toLowerCase().replace(/[\s-]+/g, "_");
  const deptCode =
    typeof departmentCode === "string" && departmentCode.trim().length > 0
      ? departmentCode.trim()
      : null;

  if (normalizedSlug === "batch_owner" || normalizedSlug === "super_admin") {
    return "Super Admin";
  }
  if (normalizedSlug === "department_representative") {
    return deptCode ? `Department Representative (${deptCode})` : "Department Representative";
  }
  if (normalizedSlug in SYSTEM_ROLE_PRIORITY) {
    return SYSTEM_ROLE_PRIORITY[normalizedSlug].label;
  }
  if (normalizedSlug === "student") {
    return "Student";
  }

  if (rawDisplay) {
    const normalizedDisplay = rawDisplay.toLowerCase().replace(/[\s-]+/g, "_");
    if (normalizedDisplay === "batch_owner" || normalizedDisplay === "super_admin") {
      return "Super Admin";
    }
    return rawDisplay;
  }

  if (rawSlug) {
    return rawSlug.includes("_") ? toTitleCaseSlug(rawSlug) : rawSlug;
  }

  return "Administrator";
}

export interface ActorRoleSummary {
  roleSnapshot: string | null;
  departmentScopeSnapshot: string | null;
  hasAdminOrRepRole: boolean;
}

export function summarizeActorRoleAssignments(
  rows: readonly unknown[] | null | undefined,
  nowMs: number = Date.now()
): ActorRoleSummary {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      roleSnapshot: null,
      departmentScopeSnapshot: null,
      hasAdminOrRepRole: false,
    };
  }

  interface ParsedAssignment {
    label: string;
    rank: number;
    isStudent: boolean;
    isGlobalAdminRole: boolean;
    departmentLabel: string | null;
  }

  const parsed: ParsedAssignment[] = [];

  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== "object") continue;
    const row = rawRow as Record<string, unknown>;

    // Respect optional active/expiry attributes if present
    if (row.is_active === false) continue;
    if (typeof row.expires_at === "string" && row.expires_at.trim().length > 0) {
      const expMs = Date.parse(row.expires_at);
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        continue;
      }
    }

    const roleObj = unwrapRelationObject(row.role ?? row.roles);
    if (!roleObj) continue;

    const rawSlug =
      (typeof roleObj.slug === "string" && roleObj.slug.trim()) ||
      (typeof roleObj.name === "string" && roleObj.name.trim()) ||
      "";
    if (!rawSlug) continue;

    const normalizedSlug = rawSlug.toLowerCase().replace(/[\s-]+/g, "_");
    const rawDisplayName =
      (typeof roleObj.display_name === "string" && roleObj.display_name.trim()) ||
      (typeof roleObj.name === "string" && roleObj.name.trim()) ||
      null;

    const deptObj = unwrapRelationObject(row.department ?? row.departments);
    const deptCode =
      deptObj && typeof deptObj.code === "string" && deptObj.code.trim().length > 0
        ? deptObj.code.trim()
        : null;
    const deptName =
      deptObj && typeof deptObj.name === "string" && deptObj.name.trim().length > 0
        ? deptObj.name.trim()
        : null;
    const deptId =
      typeof row.department_id === "string" && row.department_id.trim().length > 0
        ? row.department_id.trim()
        : null;

    if (normalizedSlug === "student") {
      parsed.push({
        label: "Student",
        rank: 999,
        isStudent: true,
        isGlobalAdminRole: false,
        departmentLabel: formatDepartmentScopeLabel(deptCode, deptName),
      });
      continue;
    }

    const baseLabel = formatAuditRoleName(rawSlug, rawDisplayName, deptCode);
    const label =
      normalizedSlug !== "department_representative" &&
      deptCode &&
      !baseLabel.includes(`(${deptCode})`) &&
      deptId
        ? `${baseLabel} (${deptCode})`
        : baseLabel;

    let rank = 25;
    if (normalizedSlug in SYSTEM_ROLE_PRIORITY) {
      rank = SYSTEM_ROLE_PRIORITY[normalizedSlug].rank;
    } else if (
      typeof roleObj.hierarchy_level === "number" &&
      Number.isFinite(roleObj.hierarchy_level)
    ) {
      rank = roleObj.hierarchy_level;
    }

    const departmentLabel = formatDepartmentScopeLabel(deptCode, deptName);
    const isDepartmentScopedRole =
      normalizedSlug === "department_representative" || Boolean(deptId || departmentLabel);

    parsed.push({
      label,
      rank,
      isStudent: false,
      isGlobalAdminRole: !isDepartmentScopedRole,
      departmentLabel,
    });
  }

  const adminRoles = parsed
    .filter((item) => !item.isStudent)
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));

  if (adminRoles.length === 0) {
    const hasStudentOnly = parsed.some((item) => item.isStudent);
    return {
      roleSnapshot: hasStudentOnly ? "Student" : null,
      departmentScopeSnapshot: null,
      hasAdminOrRepRole: false,
    };
  }

  const uniqueLabels: string[] = [];
  const seenLabels = new Set<string>();
  for (const item of adminRoles) {
    if (!seenLabels.has(item.label)) {
      seenLabels.add(item.label);
      uniqueLabels.push(item.label);
    }
  }

  const hasGlobalRole = adminRoles.some((item) => item.isGlobalAdminRole);
  let departmentScopeSnapshot: string | null = null;
  if (hasGlobalRole) {
    departmentScopeSnapshot = "Batch-Wide";
  } else {
    const uniqueDepts: string[] = [];
    const seenDepts = new Set<string>();
    for (const item of adminRoles) {
      if (item.departmentLabel && !seenDepts.has(item.departmentLabel)) {
        seenDepts.add(item.departmentLabel);
        uniqueDepts.push(item.departmentLabel);
      }
    }
    departmentScopeSnapshot = uniqueDepts.length > 0 ? uniqueDepts.join(", ") : "Department-Scoped";
  }

  return {
    roleSnapshot: uniqueLabels.join(", "),
    departmentScopeSnapshot,
    hasAdminOrRepRole: true,
  };
}

export interface AuditActorRoleFallbackEntry {
  roleLabel: string;
  departmentScope?: string | null;
}

export type CurrentRolesByActorIdInput =
  | ReadonlyMap<string, string | AuditActorRoleFallbackEntry | null | undefined>
  | Record<string, string | AuditActorRoleFallbackEntry | null | undefined>
  | null
  | undefined;

export interface AuditLogLikeForRoleResolution {
  actor_id?: string | null;
  actor_type?: AuditActorType | string | null;
  student_actor_id?: string | null;
  actor_role_snapshot?: string | null;
  department_scope_snapshot?: string | null;
  metadata?: Record<string, unknown> | null;
  action?: string | null;
  category?: string | null;
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
}

export interface ResolvedAuditActorRoleDisplay {
  roleLabel: string;
  primaryRoleBadge: string;
  additionalRoles: string[];
  departmentScope: string | null;
  departmentShortLabel: string | null;
  source: "snapshot" | "actor_type" | "current_roles_fallback" | "former_admin_fallback";
  isFallback: boolean;
}

function extractShortDepartmentScope(scope: string | null): string | null {
  if (!scope) return null;
  const trimmed = scope.trim();
  if (!trimmed) return null;
  if (trimmed === "Batch-Wide" || trimmed === "Department-Scoped") return trimmed;
  const parts = trimmed
    .split(",")
    .map((segment) => segment.trim().split(/\s+[—–-]\s+/)[0]?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : trimmed;
}

function inferDepartmentFromRoleSnapshot(roleSnapshot: string): string | null {
  const parts = roleSnapshot
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const deptCodes: string[] = [];
  let hasGlobal = false;
  for (const part of parts) {
    const match = part.match(/\(([A-Za-z0-9_-]{2,16})\)$/);
    if (match) {
      if (!deptCodes.includes(match[1])) deptCodes.push(match[1]);
    } else if (part !== "Student" && part !== "System" && part !== "Former Representative / Admin") {
      hasGlobal = true;
    }
  }
  if (hasGlobal) return "Batch-Wide";
  if (deptCodes.length > 0) return deptCodes.join(", ");
  return null;
}

function lookupFallbackRole(
  actorId: string,
  currentRolesByActorId: CurrentRolesByActorIdInput
): { roleLabel: string; departmentScope: string | null } | null {
  if (!currentRolesByActorId) return null;
  const isMap =
    currentRolesByActorId instanceof Map ||
    typeof (currentRolesByActorId as ReadonlyMap<string, unknown>).get === "function";
  const rawEntry = isMap
    ? (
        currentRolesByActorId as ReadonlyMap<
          string,
          string | AuditActorRoleFallbackEntry | null | undefined
        >
      ).get(actorId)
    : Object.prototype.hasOwnProperty.call(currentRolesByActorId, actorId)
      ? (
          currentRolesByActorId as Record<
            string,
            string | AuditActorRoleFallbackEntry | null | undefined
          >
        )[actorId]
      : undefined;

  if (!rawEntry) return null;
  if (typeof rawEntry === "string") {
    const trimmed = rawEntry.trim();
    if (!trimmed || trimmed === "Student") return null;
    return {
      roleLabel: trimmed,
      departmentScope: inferDepartmentFromRoleSnapshot(trimmed) ?? "Batch-Wide",
    };
  }
  if (typeof rawEntry === "object" && typeof rawEntry.roleLabel === "string") {
    const trimmed = rawEntry.roleLabel.trim();
    if (!trimmed || trimmed === "Student") return null;
    const scope =
      typeof rawEntry.departmentScope === "string" && rawEntry.departmentScope.trim().length > 0
        ? rawEntry.departmentScope.trim()
        : inferDepartmentFromRoleSnapshot(trimmed) ?? "Batch-Wide";
    return {
      roleLabel: trimmed,
      departmentScope: scope,
    };
  }
  return null;
}

function buildRoleDisplayResult(
  roleLabel: string,
  departmentScope: string | null,
  source: ResolvedAuditActorRoleDisplay["source"],
  isFallback: boolean
): ResolvedAuditActorRoleDisplay {
  const parts = roleLabel
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const primaryRoleBadge = parts[0] ?? roleLabel;
  const additionalRoles = parts.slice(1);
  return {
    roleLabel,
    primaryRoleBadge,
    additionalRoles,
    departmentScope,
    departmentShortLabel: extractShortDepartmentScope(departmentScope),
    source,
    isFallback,
  };
}

export function resolveAuditActorRoleDisplay(
  log: AuditLogLikeForRoleResolution,
  currentRolesByActorId?: CurrentRolesByActorIdInput
): ResolvedAuditActorRoleDisplay {
  const metadata =
    log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata)
      ? log.metadata
      : null;

  const topLevelRole =
    typeof log.actor_role_snapshot === "string" && log.actor_role_snapshot.trim().length > 0
      ? log.actor_role_snapshot.trim()
      : null;
  const metaRole =
    metadata &&
    typeof metadata.actor_role_snapshot === "string" &&
    metadata.actor_role_snapshot.trim().length > 0
      ? metadata.actor_role_snapshot.trim()
      : null;
  const snapshotRole = topLevelRole ?? metaRole;

  const topLevelDept =
    typeof log.department_scope_snapshot === "string" &&
    log.department_scope_snapshot.trim().length > 0
      ? log.department_scope_snapshot.trim()
      : null;
  const metaDept =
    metadata &&
    typeof metadata.department_scope_snapshot === "string" &&
    metadata.department_scope_snapshot.trim().length > 0
      ? metadata.department_scope_snapshot.trim()
      : null;
  const snapshotDept = topLevelDept ?? metaDept;

  // 1. Primary: exact historical snapshot at write time
  if (snapshotRole) {
    const inferredDept =
      snapshotDept ??
      (snapshotRole === "Student" || snapshotRole === "System"
        ? null
        : inferDepartmentFromRoleSnapshot(snapshotRole));
    return buildRoleDisplayResult(snapshotRole, inferredDept, "snapshot", false);
  }

  // 2. Legacy Pre-Snapshot Fallback
  const actorType = typeof log.actor_type === "string" ? log.actor_type.trim().toLowerCase() : "";
  if (actorType === "student") {
    return buildRoleDisplayResult("Student", snapshotDept, "actor_type", false);
  }

  const actorId =
    typeof log.actor_id === "string" && log.actor_id.trim().length > 0
      ? log.actor_id.trim()
      : null;

  if (actorType === "system" || !actorId) {
    return buildRoleDisplayResult("System", snapshotDept, "actor_type", false);
  }

  const currentFallback = lookupFallbackRole(actorId, currentRolesByActorId);
  if (currentFallback) {
    return buildRoleDisplayResult(
      currentFallback.roleLabel,
      snapshotDept ?? currentFallback.departmentScope,
      "current_roles_fallback",
      true
    );
  }

  return buildRoleDisplayResult(
    "Former Representative / Admin",
    snapshotDept,
    "former_admin_fallback",
    true
  );
}

export interface ResolvedAuditRoleChangeTarget {
  targetRoleLabel: string;
  previousRoleLabel: string | null;
  targetRoleSlug: string | null;
  targetDepartmentScope: string | null;
  permissionKey: string | null;
  isDeletedRoleAction: boolean;
}

export function resolveAuditRoleChangeTarget(
  log: Pick<
    AuditLogLikeForRoleResolution,
    "action" | "category" | "old_values" | "new_values" | "metadata"
  >,
  departmentsById?: ReadonlyMap<string, string> | Record<string, string> | null
): ResolvedAuditRoleChangeTarget | null {
  const action = typeof log.action === "string" ? log.action.trim().toUpperCase() : "";
  const category = typeof log.category === "string" ? log.category.trim().toLowerCase() : "";
  if (!ROLE_CHANGE_ACTIONS.has(action) && category !== "rbac") {
    return null;
  }

  const newVals =
    log.new_values && typeof log.new_values === "object" && !Array.isArray(log.new_values)
      ? log.new_values
      : null;
  const oldVals =
    log.old_values && typeof log.old_values === "object" && !Array.isArray(log.old_values)
      ? log.old_values
      : null;
  const meta =
    log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata)
      ? log.metadata
      : null;

  const pickStr = (obj: Record<string, unknown> | null, keys: string[]): string | null => {
    if (!obj) return null;
    for (const k of keys) {
      const val = obj[k];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
    return null;
  };

  const newSlug = pickStr(newVals, ["role_slug", "slug"]);
  const oldSlug = pickStr(oldVals, ["role_slug", "slug"]);
  const metaSlug = pickStr(meta, ["role_slug", "slug"]);
  const targetRoleSlug = newSlug ?? oldSlug ?? metaSlug;

  const newName = pickStr(newVals, ["role_name", "display_name", "name"]);
  const oldName = pickStr(oldVals, ["role_name", "display_name", "name"]);
  const metaName = pickStr(meta, ["role_name", "display_name", "name"]);

  const deptCode =
    pickStr(newVals, ["department_code"]) ??
    pickStr(oldVals, ["department_code"]) ??
    pickStr(meta, ["department_code"]);
  const deptName =
    pickStr(newVals, ["department_name"]) ??
    pickStr(oldVals, ["department_name"]) ??
    pickStr(meta, ["department_name"]);
  const deptId =
    pickStr(newVals, ["department_id"]) ??
    pickStr(oldVals, ["department_id"]) ??
    pickStr(meta, ["department_id"]);

  let targetDepartmentScope = formatDepartmentScopeLabel(deptCode, deptName);
  if (!targetDepartmentScope && deptId && departmentsById) {
    const isMap =
      departmentsById instanceof Map ||
      typeof (departmentsById as ReadonlyMap<string, string>).get === "function";
    const mapped = isMap
      ? (departmentsById as ReadonlyMap<string, string>).get(deptId)
      : Object.prototype.hasOwnProperty.call(departmentsById, deptId)
        ? (departmentsById as Record<string, string>)[deptId]
        : undefined;
    if (typeof mapped === "string" && mapped.trim().length > 0) {
      targetDepartmentScope = mapped.trim();
    }
  }

  const hasRoleIdentity = Boolean(targetRoleSlug || newName || oldName || metaName);
  if (!hasRoleIdentity && action !== "BOOTSTRAP_SUPER_ADMIN") {
    return null;
  }

  const primaryName = newName ?? oldName ?? metaName;
  const targetRoleLabel =
    action === "BOOTSTRAP_SUPER_ADMIN" && !hasRoleIdentity
      ? "Super Admin"
      : formatAuditRoleName(targetRoleSlug ?? primaryName, primaryName, deptCode);

  let previousRoleLabel: string | null = null;
  if (oldName && newName && oldName !== newName) {
    previousRoleLabel = formatAuditRoleName(oldSlug ?? oldName, oldName, deptCode);
  }

  const permissionKey =
    pickStr(newVals, ["permission_key"]) ??
    pickStr(oldVals, ["permission_key"]) ??
    pickStr(meta, ["permission_key"]);

  return {
    targetRoleLabel,
    previousRoleLabel,
    targetRoleSlug,
    targetDepartmentScope,
    permissionKey,
    isDeletedRoleAction: action === "DELETE_ROLE" || action === "DELETE_CUSTOM_ROLE",
  };
}

export interface MinimalSupabaseTableReader {
  from: (table: string) => unknown;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function batchResolveCurrentRolesByActorIds(
  db: MinimalSupabaseTableReader,
  actorIds: readonly string[]
): Promise<Map<string, AuditActorRoleFallbackEntry>> {
  const result = new Map<string, AuditActorRoleFallbackEntry>();
  const uniqueIds = Array.from(
    new Set(actorIds.map((id) => id.trim()).filter((id) => UUID_REGEX.test(id)))
  );
  if (uniqueIds.length === 0) {
    return result;
  }

  try {
    const tableRef = db.from("user_roles") as {
      select?: (columns: string) => {
        in?: (
          column: string,
          values: string[]
        ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;
      };
    };
    if (!tableRef || typeof tableRef.select !== "function") {
      return result;
    }
    const queryRef = tableRef.select(
      "profile_id, department_id, department:departments(id, code, name), role:roles(slug, name, hierarchy_level)"
    );
    if (!queryRef || typeof queryRef.in !== "function") {
      return result;
    }

    const { data, error } = await queryRef.in("profile_id", uniqueIds);
    if (error || !Array.isArray(data)) {
      return result;
    }

    const grouped = new Map<string, unknown[]>();
    for (const rawRow of data) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const profileId = (rawRow as Record<string, unknown>).profile_id;
      if (typeof profileId !== "string" || !profileId.trim()) continue;
      const list = grouped.get(profileId) ?? [];
      list.push(rawRow);
      grouped.set(profileId, list);
    }

    for (const [profileId, rows] of grouped.entries()) {
      const summary = summarizeActorRoleAssignments(rows);
      if (summary.hasAdminOrRepRole && summary.roleSnapshot) {
        result.set(profileId, {
          roleLabel: summary.roleSnapshot,
          departmentScope: summary.departmentScopeSnapshot,
        });
      }
    }
  } catch {
    return result;
  }

  return result;
}

export async function batchResolveDepartmentsByIds(
  db: MinimalSupabaseTableReader,
  departmentIds: readonly string[]
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uniqueIds = Array.from(
    new Set(departmentIds.map((id) => id.trim()).filter((id) => UUID_REGEX.test(id)))
  );
  if (uniqueIds.length === 0) {
    return result;
  }

  try {
    const tableRef = db.from("departments") as {
      select?: (columns: string) => {
        in?: (
          column: string,
          values: string[]
        ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;
      };
    };
    if (!tableRef || typeof tableRef.select !== "function") {
      return result;
    }
    const queryRef = tableRef.select("id, code, name");
    if (!queryRef || typeof queryRef.in !== "function") {
      return result;
    }

    const { data, error } = await queryRef.in("id", uniqueIds);
    if (error || !Array.isArray(data)) {
      return result;
    }

    for (const rawRow of data) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const row = rawRow as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id.trim() : "";
      if (!id) continue;
      const label = formatDepartmentScopeLabel(
        typeof row.code === "string" ? row.code : null,
        typeof row.name === "string" ? row.name : null
      );
      if (label) {
        result.set(id, label);
      }
    }
  } catch {
    return result;
  }

  return result;
}

export async function fetchAuditCustomRoleLabels(
  db: MinimalSupabaseTableReader
): Promise<string[]> {
  try {
    const tableRef = db.from("roles") as {
      select?: (columns: string) => {
        eq?: (
          column: string,
          value: boolean
        ) => {
          order?: (
            column: string,
            opts: { ascending: boolean }
          ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;
        };
      };
    };
    if (!tableRef || typeof tableRef.select !== "function") {
      return [];
    }
    const sel = tableRef.select("slug, name, is_system");
    if (!sel || typeof sel.eq !== "function") {
      return [];
    }
    const filtered = sel.eq("is_system", false);
    if (!filtered || typeof filtered.order !== "function") {
      return [];
    }
    const { data, error } = await filtered.order("hierarchy_level", { ascending: true });
    if (error || !Array.isArray(data)) {
      return [];
    }
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const raw of data) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const label = formatAuditRoleName(
        typeof row.slug === "string" ? row.slug : null,
        typeof row.name === "string" ? row.name : null
      );
      if (label && !seen.has(label)) {
        seen.add(label);
        labels.push(label);
      }
    }
    return labels;
  } catch {
    return [];
  }
}

export async function enrichAuditLogRows<T extends AuditLogLikeForRoleResolution>(
  db: MinimalSupabaseTableReader,
  rows: readonly T[]
): Promise<
  Array<
    T & {
      resolved_actor_role: ResolvedAuditActorRoleDisplay;
      resolved_target_role: ResolvedAuditRoleChangeTarget | null;
    }
  >
> {
  if (rows.length === 0) {
    return [];
  }

  const missingSnapshotActorIds: string[] = [];
  const referencedDeptIds: string[] = [];

  for (const row of rows) {
    const meta =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? row.metadata
        : null;
    const hasSnapshot =
      (typeof row.actor_role_snapshot === "string" && row.actor_role_snapshot.trim().length > 0) ||
      Boolean(
        meta &&
          typeof meta.actor_role_snapshot === "string" &&
          meta.actor_role_snapshot.trim().length > 0
      );
    const actorType =
      typeof row.actor_type === "string" ? row.actor_type.trim().toLowerCase() : "";

    if (
      !hasSnapshot &&
      actorType !== "student" &&
      actorType !== "system" &&
      typeof row.actor_id === "string" &&
      row.actor_id.trim().length > 0
    ) {
      missingSnapshotActorIds.push(row.actor_id.trim());
    }

    for (const bag of [row.new_values, row.old_values, meta]) {
      if (!bag || typeof bag !== "object" || Array.isArray(bag)) continue;
      const deptId = bag.department_id;
      const hasDeptText = Boolean(bag.department_code || bag.department_name);
      if (!hasDeptText && typeof deptId === "string" && UUID_REGEX.test(deptId.trim())) {
        referencedDeptIds.push(deptId.trim());
      }
    }
  }

  const [currentRolesByActorId, departmentsById] = await Promise.all([
    batchResolveCurrentRolesByActorIds(db, missingSnapshotActorIds),
    batchResolveDepartmentsByIds(db, referencedDeptIds),
  ]);

  return rows.map((row) => ({
    ...row,
    resolved_actor_role: resolveAuditActorRoleDisplay(row, currentRolesByActorId),
    resolved_target_role: resolveAuditRoleChangeTarget(row, departmentsById),
  }));
}

function isMissingSnapshotColumnError(
  error:
    | { code?: string | null; message?: string | null; details?: string | null }
    | null
    | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "PGRST204" || code === "42703") {
    return true;
  }
  const combined = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    (combined.includes("actor_role_snapshot") ||
      combined.includes("department_scope_snapshot")) &&
    (combined.includes("column") ||
      combined.includes("schema cache") ||
      combined.includes("does not exist"))
  );
}

async function resolveActorSnapshotsFromDb(
  admin: ReturnType<typeof createAdminClient>,
  actorId: string
): Promise<{ roleSnapshot: string | null; departmentScopeSnapshot: string | null }> {
  try {
    const tableRef = admin.from("user_roles") as unknown as {
      select?: (columns: string) => {
        eq?: (
          column: string,
          value: string
        ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;
      };
    };

    if (!tableRef || typeof tableRef.select !== "function") {
      return { roleSnapshot: null, departmentScopeSnapshot: null };
    }

    const queryRef = tableRef.select(
      "department_id, department:departments(id, code, name), role:roles(slug, name, hierarchy_level)"
    );

    if (!queryRef || typeof queryRef.eq !== "function") {
      return { roleSnapshot: null, departmentScopeSnapshot: null };
    }

    const { data, error } = await queryRef.eq("profile_id", actorId);
    if (error || !Array.isArray(data)) {
      return { roleSnapshot: null, departmentScopeSnapshot: null };
    }

    const summary = summarizeActorRoleAssignments(data);
    return {
      roleSnapshot: summary.roleSnapshot,
      departmentScopeSnapshot: summary.departmentScopeSnapshot,
    };
  } catch {
    return { roleSnapshot: null, departmentScopeSnapshot: null };
  }
}

export interface RecordAuditLogParams {
  actorId?: string | null;
  actorType?: AuditActorType;
  studentActorId?: string | null;
  actorRoleSnapshot?: string | null;
  departmentScopeSnapshot?: string | null;
  action: string;
  category?: string;
  status?: AuditStatus;
  entityType: string;
  entityId?: string | null;
  oldValues?: Record<string, Json | undefined> | null;
  newValues?: Record<string, Json | undefined> | null;
  metadata?: Record<string, Json | undefined> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export type AuditLogInput = RecordAuditLogParams;

export async function recordAuditLog(
  params: RecordAuditLogParams
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const admin = createAdminClient();
    const resolvedActorType: AuditActorType =
      params.actorType ??
      (params.studentActorId && !params.actorId ? "student" : "admin");

    const explicitRoleSnapshot =
      typeof params.actorRoleSnapshot === "string" && params.actorRoleSnapshot.trim().length > 0
        ? params.actorRoleSnapshot.trim()
        : null;
    const explicitDeptSnapshot =
      typeof params.departmentScopeSnapshot === "string" &&
      params.departmentScopeSnapshot.trim().length > 0
        ? params.departmentScopeSnapshot.trim()
        : null;

    let resolvedRoleSnapshot: string | null = explicitRoleSnapshot;
    let resolvedDeptSnapshot: string | null = explicitDeptSnapshot;

    if (!resolvedRoleSnapshot) {
      if (resolvedActorType === "student") {
        resolvedRoleSnapshot = "Student";
      } else if (resolvedActorType === "system") {
        resolvedRoleSnapshot = "System";
      } else if (params.actorId) {
        const lookedUp = await resolveActorSnapshotsFromDb(admin, params.actorId);
        resolvedRoleSnapshot = lookedUp.roleSnapshot;
        if (!resolvedDeptSnapshot) {
          resolvedDeptSnapshot = lookedUp.departmentScopeSnapshot;
        }
      }
    }

    const sanitizedMetadata = redactSensitiveAuditValues(params.metadata) ?? {};
    const enrichedMetadata: Record<string, Json> = {
      ...sanitizedMetadata,
      ...(resolvedRoleSnapshot !== null ? { actor_role_snapshot: resolvedRoleSnapshot } : {}),
      ...(resolvedDeptSnapshot !== null
        ? { department_scope_snapshot: resolvedDeptSnapshot }
        : {}),
    };

    const basePayload = {
      actor_id: params.actorId ?? null,
      actor_type: resolvedActorType,
      student_actor_id: params.studentActorId ?? null,
      action: params.action,
      category: params.category ?? "general",
      status: params.status ?? "success",
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      old_values: redactSensitiveAuditValues(params.oldValues),
      new_values: redactSensitiveAuditValues(params.newValues),
      metadata: enrichedMetadata,
      ip_address: params.ipAddress ?? null,
      user_agent: params.userAgent ?? null,
    };

    const fullPayload = {
      ...basePayload,
      actor_role_snapshot: resolvedRoleSnapshot,
      department_scope_snapshot: resolvedDeptSnapshot,
    };

    const { error } = await admin.from("audit_logs").insert(fullPayload);

    if (error) {
      if (isMissingSnapshotColumnError(error)) {
        const { error: retryError } = await admin.from("audit_logs").insert(basePayload);
        if (!retryError) {
          return { ok: true };
        }
        console.error("[audit] Failed to insert audit log on fallback retry:", retryError.message);
        return { ok: false, error: retryError.message };
      }

      console.error("[audit] Failed to insert audit log:", error.message);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown audit log error";
    console.error("[audit] Unexpected error recording audit log:", message);
    return { ok: false, error: message };
  }
}
