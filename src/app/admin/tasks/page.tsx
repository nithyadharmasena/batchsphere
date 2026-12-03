import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { TasksAdminManager } from "@/components/admin/tasks-admin";

export default async function AdminTasksPage() {
  const ctx = await requirePermission("tasks.manage");
  const supabase = await createClient();

  const [{ data: tasks }, { data: modules }] = await Promise.all([
    supabase
      .from("tasks")
      .select("*, module:modules(code, title), task_submissions(id)")
      .order("due_date", { ascending: true }),
    supabase.from("modules").select("id, code, title").order("code"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks & Assignments</h1>
        <p className="text-sm text-muted-foreground">
          Create batch tasks, module assignments, and review student submissions.
        </p>
      </div>
      <TasksAdminManager userId={ctx.userId} tasks={tasks ?? []} modules={modules ?? []} />
    </div>
  );
}
