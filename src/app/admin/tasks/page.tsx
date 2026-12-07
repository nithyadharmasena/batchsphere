import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { TasksAdminManager } from "@/components/admin/tasks-admin";

export default async function AdminTasksPage() {
  const ctx = await requirePermission("tasks.manage");
  const scope = getDepartmentScope(ctx);
  const supabase = await createClient();

  let tasksQuery = supabase
    .from("tasks")
    .select("*, module:modules(code, title), task_submissions(id)")
    .order("due_date", { ascending: true })
    .limit(200);

  let modulesQuery = supabase.from("modules").select("id, code, title").order("code").limit(500);

  if (scope.scoped && scope.departmentId) {
    tasksQuery = tasksQuery.eq("target_department_id", scope.departmentId);
    modulesQuery = modulesQuery.eq("department_id", scope.departmentId);
  }

  const [
    { data: tasks, error: tasksErr },
    { data: modules, error: modErr },
    { data: departments, error: deptErr },
  ] = await Promise.all([
    scope.missingAssignment ? Promise.resolve({ data: [], error: null }) : tasksQuery,
    scope.missingAssignment ? Promise.resolve({ data: [], error: null }) : modulesQuery,
    supabase.from("departments").select("id, code, name").order("code"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks & Assignments</h1>
        <p className="text-sm text-muted-foreground">
          Create batch tasks, module assignments, and review student submissions.
        </p>
      </div>
      {scope.missingAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before managing tasks.
        </div>
      )}
      {(tasksErr || modErr || deptErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load tasks right now. Please refresh to try again.
        </div>
      )}
      <TasksAdminManager
        userId={ctx.userId}
        tasks={tasks ?? []}
        modules={modules ?? []}
        departments={departments ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
