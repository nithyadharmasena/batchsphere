import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalTasksClient } from "@/components/portal/tasks-client";

export default async function PortalTasksPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [{ data: tasks, error: tasksErr }, { data: submissions, error: subErr }] =
    await Promise.all([
      supabase
        .from("tasks")
        .select("*, module:modules(code, title)")
        .order("due_date", { ascending: true })
        .limit(200),
      ctx.studentId
        ? supabase.from("task_submissions").select("task_id, status").eq("student_id", ctx.studentId)
        : Promise.resolve({ data: [], error: null }),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks & Assignments</h1>
        <p className="text-sm text-muted-foreground">Track deadlines and submit assignment links.</p>
      </div>
      {(tasksErr || subErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load tasks right now. Please refresh to try again.
        </div>
      )}
      <PortalTasksClient
        studentId={ctx.studentId}
        tasks={tasks ?? []}
        submittedTaskIds={(submissions ?? []).map((s) => s.task_id)}
      />
    </div>
  );
}
