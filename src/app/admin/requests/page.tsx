import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { RequestsAdminManager } from "@/components/admin/requests-admin";

export default async function AdminRequestsPage() {
  const ctx = await requirePermission("requests.manage");
  const scope = getDepartmentScope(ctx);
  const supabase = await createClient();

  const { data: requests, error } = scope.missingAssignment
    ? { data: [], error: null }
    : scope.scoped && scope.departmentId
      ? await supabase
          .from("student_requests")
          .select("*, student:students!inner(registration_number, full_name, department_id)")
          .eq("student.department_id", scope.departmentId)
          .order("created_at", { ascending: false })
          .limit(200)
      : await supabase
          .from("student_requests")
          .select("*, student:students(registration_number, full_name, department_id)")
          .order("created_at", { ascending: false })
          .limit(200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Requests</h1>
        <p className="text-sm text-muted-foreground">
          Review and resolve transcript, verification, leave, and general student requests.
        </p>
      </div>
      {scope.missingAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before reviewing student requests.
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load student requests right now. Please refresh to try again.
        </div>
      )}
      <RequestsAdminManager
        userId={ctx.userId}
        requests={requests ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
