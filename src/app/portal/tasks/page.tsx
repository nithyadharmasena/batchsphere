import { CheckSquare } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isPortalContentVisible,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalTasksClient } from "@/components/portal/tasks-client";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";

export default async function PortalTasksPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "tasks");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Tasks & Assignments"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const [{ data: rawTasks, error: tasksErr }, { data: submissions, error: subErr }] =
    await Promise.all([
      supabase
        .from("tasks")
        .select("*, module:modules(code, title)")
        .order("due_date", { ascending: true })
        .limit(200),
      ctx.studentId
        ? supabase
            .from("task_submissions")
            .select("task_id, status")
            .eq("student_id", ctx.studentId)
        : Promise.resolve({ data: [], error: null }),
    ]);

  const tasks = (rawTasks ?? []).filter((t) => isPortalContentVisible(t, ctx));

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks & Assignments</h1>
        <p className="text-sm text-muted-foreground">Track deadlines and submit assignment links.</p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Tasks & Assignments" />}
      {(tasksErr || subErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load tasks right now. Please refresh to try again.
        </div>
      )}
      {tasks.length === 0 ? (
        <PortalEmptyState
          icon={CheckSquare}
          title="You're all caught up!"
          description="No published tasks or assignments are active right now."
        />
      ) : (
        <PortalTasksClient
          studentId={moduleState.isReadOnly && !adminBypass ? null : ctx.studentId}
          authSource={ctx.authSource}
          tasks={tasks}
          submittedTaskIds={(submissions ?? []).map((s) => s.task_id)}
        />
      )}
    </div>
  );
}
