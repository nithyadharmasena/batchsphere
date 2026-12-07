import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { EventsAdminManager } from "@/components/admin/events-admin";

export default async function AdminEventsPage() {
  const ctx = await requirePermission("events.manage");
  const scope = getDepartmentScope(ctx);
  const supabase = await createClient();

  let eventsQuery = supabase
    .from("events")
    .select("*, event_registrations(id)")
    .order("start_time", { ascending: true })
    .limit(200);

  if (scope.scoped && scope.departmentId) {
    eventsQuery = eventsQuery.eq("target_department_id", scope.departmentId);
  }

  const [{ data: events, error }, { data: departments, error: deptErr }] = await Promise.all([
    scope.missingAssignment ? Promise.resolve({ data: [], error: null }) : eventsQuery,
    supabase.from("departments").select("id, code, name").order("code"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Events & Meetings</h1>
        <p className="text-sm text-muted-foreground">
          Schedule batch meetings, workshops, and track student registrations.
        </p>
      </div>
      {scope.missingAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before managing events.
        </div>
      )}
      {(error || deptErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load events right now. Please refresh to try again.
        </div>
      )}
      <EventsAdminManager
        userId={ctx.userId}
        events={events ?? []}
        departments={departments ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
