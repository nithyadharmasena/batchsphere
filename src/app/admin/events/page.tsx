import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { EventsAdminManager } from "@/components/admin/events-admin";

export default async function AdminEventsPage() {
  const ctx = await requirePermission("events.manage");
  const supabase = await createClient();

  const { data: events } = await supabase
    .from("events")
    .select("*, event_registrations(id)")
    .order("start_time", { ascending: true });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Events & Meetings</h1>
        <p className="text-sm text-muted-foreground">
          Schedule batch meetings, workshops, and track student registrations.
        </p>
      </div>
      <EventsAdminManager userId={ctx.userId} events={events ?? []} />
    </div>
  );
}
