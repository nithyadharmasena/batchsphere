import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import {
  enrichAuditLogRows,
  fetchAuditCustomRoleLabels,
  type MinimalSupabaseTableReader,
} from "@/lib/audit";
import {
  AuditLogsViewer,
  type AuditLogRow,
} from "@/components/admin/audit-logs-viewer";

export const dynamic = "force-dynamic";

const INITIAL_PAGE_SIZE = 25;
const RESTRICTED_CATEGORIES = ["security", "rbac", "auth_admin"] as const;
const RESTRICTED_ACTIONS = [
  "ASSIGN_ROLE",
  "REVOKE_ROLE",
  "TOGGLE_ROLE_PERMISSION",
  "BOOTSTRAP_SUPER_ADMIN",
  "ADMIN_LOGIN_DENIED",
] as const;

export default async function AdminAuditLogsPage() {
  const ctx = await requirePermission("audit_logs.view");
  const isSuperAdmin = ctx.roles.includes("batch_owner");
  const supabase = await createClient();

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

  const { data: logs, count, error } = await query.range(0, INITIAL_PAGE_SIZE - 1);

  if (error) {
    console.error("[admin/audit-logs] Failed to load initial audit logs:", error.message);
  }

  const dbReader = supabase as unknown as MinimalSupabaseTableReader;
  const [enrichedLogs, customRoles] = await Promise.all([
    enrichAuditLogRows(
      dbReader,
      (logs ?? []) as unknown as Array<Record<string, unknown>>
    ),
    fetchAuditCustomRoleLabels(dbReader),
  ]);

  const total = count ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit Logs</h1>
        <p className="text-sm text-muted-foreground">
          Immutable log of administrative operations, student portal activity, historical role snapshots, and data imports.
        </p>
      </div>

      <AuditLogsViewer
        initialLogs={enrichedLogs as unknown as AuditLogRow[]}
        initialPagination={{
          page: 1,
          limit: INITIAL_PAGE_SIZE,
          total,
          totalPages: Math.max(1, Math.ceil(total / INITIAL_PAGE_SIZE)),
        }}
        isSuperAdmin={isSuperAdmin}
        initialCustomRoles={customRoles}
        initialError={
          error ? "Unable to load audit logs right now. Please refresh to try again." : null
        }
      />
    </div>
  );
}
