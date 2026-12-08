import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { escapeLikePattern } from "@/lib/auth/redirects";
import {
  enrichAuditLogRows,
  fetchAuditCustomRoleLabels,
  formatAuditRoleName,
  resolveAuditActorRoleDisplay,
  resolveAuditRoleChangeTarget,
  summarizeActorRoleAssignments,
  type MinimalSupabaseTableReader,
} from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

export { resolveAuditActorRoleDisplay, resolveAuditRoleChangeTarget };

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

const RESTRICTED_CATEGORIES = ["security", "rbac", "auth_admin"] as const;
const RESTRICTED_ACTIONS = [
  "ASSIGN_ROLE",
  "REVOKE_ROLE",
  "TOGGLE_ROLE_PERMISSION",
  "BOOTSTRAP_SUPER_ADMIN",
  "ADMIN_LOGIN_DENIED",
] as const;

const VALID_STATUSES = new Set(["success", "failure", "denied"]);
const VALID_ACTOR_TYPES = new Set(["admin", "student", "system"]);
const uuidSchema = z.string().uuid();

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

type NormalizedRoleFilter =
  | { kind: "student"; label: "Student" }
  | { kind: "system"; label: "System" }
  | { kind: "former_admin"; label: "Former Representative / Admin" }
  | { kind: "named_role"; label: string; rawSlugOrName: string };

function normalizeRoleFilter(rawRole: string): NormalizedRoleFilter {
  const trimmed = rawRole.trim();
  const lowered = trimmed.toLowerCase().replace(/[\s-]+/g, "_");

  if (lowered === "student") {
    return { kind: "student", label: "Student" };
  }
  if (lowered === "system") {
    return { kind: "system", label: "System" };
  }
  if (
    lowered === "former_admin" ||
    trimmed.toLowerCase() === "former representative / admin" ||
    trimmed.toLowerCase() === "former representative"
  ) {
    return { kind: "former_admin", label: "Former Representative / Admin" };
  }

  const label = formatAuditRoleName(trimmed, trimmed);
  return {
    kind: "named_role",
    label,
    rawSlugOrName: lowered,
  };
}

function isMissingSnapshotColumnQueryError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "42703" || code === "PGRST204") return true;
  const msg = String(error.message ?? "").toLowerCase();
  return (
    msg.includes("actor_role_snapshot") || msg.includes("department_scope_snapshot")
  );
}

async function resolveProfileIdsForRoleFilter(
  db: MinimalSupabaseTableReader,
  filter: NormalizedRoleFilter
): Promise<{ matchingIds: string[]; allActiveAdminIds: string[] }> {
  const matchingIds: string[] = [];
  const allActiveAdminIds: string[] = [];

  if (filter.kind === "student" || filter.kind === "system") {
    return { matchingIds, allActiveAdminIds };
  }

  try {
    const tableRef = db.from("user_roles") as {
      select?: (
        columns: string
      ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>;
    };
    if (!tableRef || typeof tableRef.select !== "function") {
      return { matchingIds, allActiveAdminIds };
    }

    const queryResult = tableRef.select(
      "profile_id, department_id, department:departments(id, code, name), role:roles(slug, name, hierarchy_level)"
    );
    if (!queryResult || typeof (queryResult as PromiseLike<unknown>).then !== "function") {
      return { matchingIds, allActiveAdminIds };
    }

    const { data, error } = await queryResult;
    if (error || !Array.isArray(data)) {
      return { matchingIds, allActiveAdminIds };
    }

    const grouped = new Map<string, unknown[]>();
    for (const rawRow of data) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const profileId = (rawRow as Record<string, unknown>).profile_id;
      if (typeof profileId !== "string" || !uuidSchema.safeParse(profileId.trim()).success) {
        continue;
      }
      const cleanId = profileId.trim();
      const list = grouped.get(cleanId) ?? [];
      list.push(rawRow);
      grouped.set(cleanId, list);
    }

    const targetLower = filter.label.toLowerCase();

    for (const [profileId, rows] of grouped.entries()) {
      const summary = summarizeActorRoleAssignments(rows);
      if (!summary.hasAdminOrRepRole || !summary.roleSnapshot) continue;
      allActiveAdminIds.push(profileId);

      if (filter.kind === "named_role") {
        const parts = summary.roleSnapshot
          .split(",")
          .map((p) => p.trim().toLowerCase())
          .filter(Boolean);
        const matchesRole = parts.some(
          (part) =>
            part === targetLower ||
            part.startsWith(`${targetLower} (`)
        );
        if (matchesRole) {
          matchingIds.push(profileId);
        }
      }
    }
  } catch {
    return { matchingIds, allActiveAdminIds };
  }

  return { matchingIds, allActiveAdminIds };
}

function parseDateBoundary(
  raw: string | null,
  boundary: "start" | "end"
): string | null | "invalid" {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return boundary === "start" ? `${trimmed}T00:00:00.000Z` : `${trimmed}T23:59:59.999Z`;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "invalid";
  return new Date(ms).toISOString();
}

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasPermission(ctx, "audit_logs.view")) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`audit-logs:${ctx.userId}:${getClientIp(request)}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many audit log requests. Please slow down.");
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const category = (searchParams.get("category") ?? "").trim();
  const action = (searchParams.get("action") ?? "").trim();
  const status = (searchParams.get("status") ?? "").trim();
  const actorType = (searchParams.get("actorType") ?? "").trim();
  const actorId = (searchParams.get("actorId") ?? "").trim();
  const role = (searchParams.get("role") ?? "").trim();
  const fromDate = parseDateBoundary(searchParams.get("from"), "start");
  const toDate = parseDateBoundary(searchParams.get("to"), "end");

  if (q.length > 120) {
    return NextResponse.json(
      { error: "Search query must be at most 120 characters." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (category.length > 64) {
    return NextResponse.json(
      { error: "Invalid category filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (action.length > 80 || (action && !/^[A-Za-z0-9_:-]+$/.test(action))) {
    return NextResponse.json(
      { error: "Invalid action filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (status && status !== "all" && !VALID_STATUSES.has(status)) {
    return NextResponse.json(
      { error: "Invalid status filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (actorType && actorType !== "all" && !VALID_ACTOR_TYPES.has(actorType)) {
    return NextResponse.json(
      { error: "Invalid actorType filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (actorId && !uuidSchema.safeParse(actorId).success) {
    return NextResponse.json(
      { error: "Invalid actorId filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (role.length > 80) {
    return NextResponse.json(
      { error: "Invalid role filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (fromDate === "invalid" || toDate === "invalid") {
    return NextResponse.json(
      { error: "Invalid date range filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawLimit = Number(searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const fromIdx = (page - 1) * limit;
  const toIdx = fromIdx + limit - 1;

  const isSuperAdmin = ctx.roles.includes("batch_owner");

  try {
    const supabase = await createClient();
    const activeRoleFilter = role && role !== "all" ? normalizeRoleFilter(role) : null;
    const roleProfileLookup = activeRoleFilter
      ? await resolveProfileIdsForRoleFilter(
          supabase as unknown as MinimalSupabaseTableReader,
          activeRoleFilter
        )
      : null;

    const executeQuery = async (useTopLevelSnapshotColumn: boolean) => {
      let query = supabase
        .from("audit_logs")
        .select(
          "*, actor:profiles!audit_logs_actor_id_fkey(full_name, email), student_actor:students!audit_logs_student_actor_id_fkey(full_name, registration_number, student_id)",
          { count: "exact" }
        )
        .order("created_at", { ascending: false });

      if (!isSuperAdmin) {
        query = query
          .not("category", "in", `(${RESTRICTED_CATEGORIES.join(",")})`)
          .not("action", "in", `(${RESTRICTED_ACTIONS.join(",")})`);
      }

      if (category && category !== "all") {
        query = query.eq("category", category);
      }
      if (action && action !== "all") {
        query = query.eq("action", action);
      }
      if (status && status !== "all") {
        query = query.eq("status", status as "success" | "failure" | "denied");
      }
      if (actorType && actorType !== "all") {
        query = query.eq("actor_type", actorType as "admin" | "student" | "system");
      }
      if (actorId) {
        query = query.or(`actor_id.eq.${actorId},student_actor_id.eq.${actorId}`);
      }
      if (fromDate) {
        query = query.gte("created_at", fromDate);
      }
      if (toDate) {
        query = query.lte("created_at", toDate);
      }

      if (activeRoleFilter) {
        if (activeRoleFilter.kind === "student") {
          const studentOr = useTopLevelSnapshotColumn
            ? 'actor_type.eq.student,actor_role_snapshot.ilike."%Student%",metadata->>actor_role_snapshot.ilike."%Student%"'
            : 'actor_type.eq.student,metadata->>actor_role_snapshot.ilike."%Student%"';
          query = query.or(studentOr);
        } else if (activeRoleFilter.kind === "system") {
          const systemOr = useTopLevelSnapshotColumn
            ? 'actor_type.eq.system,and(actor_type.neq.student,actor_id.is.null),actor_role_snapshot.ilike."%System%",metadata->>actor_role_snapshot.ilike."%System%"'
            : 'actor_type.eq.system,and(actor_type.neq.student,actor_id.is.null),metadata->>actor_role_snapshot.ilike."%System%"';
          query = query.or(systemOr);
        } else if (activeRoleFilter.kind === "former_admin") {
          query = query.eq("actor_type", "admin");
          const activeAdminIds = roleProfileLookup?.allActiveAdminIds ?? [];
          if (useTopLevelSnapshotColumn) {
            query = query.or(
              'actor_role_snapshot.is.null,actor_role_snapshot.eq."Former Representative / Admin"'
            );
          }
          if (activeAdminIds.length > 0) {
            query = query.not("actor_id", "in", `(${activeAdminIds.join(",")})`);
          }
          query = query.not("actor_id", "is", null);
        } else {
          const safeRoleTerm = escapeLikePattern(activeRoleFilter.label)
            .replace(/["(),]/g, " ")
            .trim();
          if (safeRoleTerm) {
            const rolePattern = `"%${safeRoleTerm}%"`;
            const clauses: string[] = [];
            if (useTopLevelSnapshotColumn) {
              clauses.push(`actor_role_snapshot.ilike.${rolePattern}`);
            }
            clauses.push(`metadata->>actor_role_snapshot.ilike.${rolePattern}`);

            const matchingIds = roleProfileLookup?.matchingIds ?? [];
            if (matchingIds.length > 0) {
              const idList = matchingIds.join(",");
              if (useTopLevelSnapshotColumn) {
                clauses.push(
                  `and(actor_role_snapshot.is.null,actor_type.eq.admin,actor_id.in.(${idList}))`
                );
              } else {
                clauses.push(
                  `and(metadata->>actor_role_snapshot.is.null,actor_type.eq.admin,actor_id.in.(${idList}))`
                );
              }
            }
            query = query.or(clauses.join(","));
          }
        }
      }

      if (q) {
        const safeTerm = escapeLikePattern(q).replace(/["(),]/g, " ").trim();
        if (safeTerm) {
          const pattern = `"%${safeTerm}%"`;
          query = query.or(
            [
              `action.ilike.${pattern}`,
              `entity_type.ilike.${pattern}`,
              `entity_id.ilike.${pattern}`,
              `category.ilike.${pattern}`,
              `metadata->>reason.ilike.${pattern}`,
              `metadata->>message.ilike.${pattern}`,
              `metadata->>registration_number.ilike.${pattern}`,
              `metadata->>email.ilike.${pattern}`,
              `metadata->>actor_role_snapshot.ilike.${pattern}`,
              `metadata->>department_scope_snapshot.ilike.${pattern}`,
            ].join(",")
          );
        }
      }

      return query.range(fromIdx, toIdx);
    };

    let { data, count, error } = await executeQuery(true);

    if (error && activeRoleFilter && isMissingSnapshotColumnQueryError(error)) {
      const retryRes = await executeQuery(false);
      data = retryRes.data;
      count = retryRes.count;
      error = retryRes.error;
    }

    if (error) {
      console.error("[admin/audit-logs] Failed to query audit logs:", error.message);
      if (error.code === "42501") {
        return NextResponse.json(
          { error: "Forbidden" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Failed to load audit logs." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const dbReader = supabase as unknown as MinimalSupabaseTableReader;
    const [enrichedLogs, customRoles] = await Promise.all([
      enrichAuditLogRows(
        dbReader,
        (data ?? []) as unknown as Array<Record<string, unknown>>
      ),
      fetchAuditCustomRoleLabels(dbReader),
    ]);

    const total = count ?? 0;
    return NextResponse.json(
      {
        logs: enrichedLogs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        meta: {
          isSuperAdmin,
          customRoles,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error(
      "[admin/audit-logs] Unexpected error querying audit logs:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to load audit logs." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
