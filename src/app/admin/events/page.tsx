import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { EventsAdminManager } from "@/components/admin/events-admin";

export default async function AdminEventsPage() {
  const ctx = await requirePermission("events.manage");
  const supabase = await createClient();

  const [{ data: events, error }, { data: departments, error: deptErr }] = await Promise.all([
    supabase
      .from("events")
      .select("*, event_registrations(id)")
      .order("start_time", { ascending: true })
      .limit(200),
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
      />
    </div>
  );
}
