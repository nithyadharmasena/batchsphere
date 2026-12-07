import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { EventsAdminManager } from "@/components/admin/events-admin";

export default async function AdminEventsPage() {
  const ctx = await requirePermission("events.manage");
  const supabase = await createClient();

  const { data: events, error } = await supabase
    .from("events")
    .select("*, event_registrations(id)")
    .order("start_time", { ascending: true })
    .limit(200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Events & Meetings</h1>
        <p className="text-sm text-muted-foreground">
          Schedule batch meetings, workshops, and track student registrations.
        </p>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load events right now. Please refresh to try again.
        </div>
      )}
      <EventsAdminManager userId={ctx.userId} events={events ?? []} />
    </div>
  );
}
