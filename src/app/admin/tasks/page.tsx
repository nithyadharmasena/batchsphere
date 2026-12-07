import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { TasksAdminManager } from "@/components/admin/tasks-admin";

export default async function AdminTasksPage() {
  const ctx = await requirePermission("tasks.manage");
  const supabase = await createClient();

  const [
    { data: tasks, error: tasksErr },
    { data: modules, error: modErr },
    { data: departments, error: deptErr },
  ] = await Promise.all([
    supabase
      .from("tasks")
      .select("*, module:modules(code, title), task_submissions(id)")
      .order("due_date", { ascending: true })
      .limit(200),
    supabase.from("modules").select("id, code, title").order("code").limit(500),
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
      />
    </div>
  );
}
