import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalEventsClient } from "@/components/portal/events-client";

export default async function PortalEventsPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [{ data: events, error: eventsErr }, { data: registrations, error: regErr }] =
    await Promise.all([
      supabase.from("events").select("*").order("start_time", { ascending: true }).limit(200),
      ctx.studentId
        ? supabase
            .from("event_registrations")
            .select("event_id")
            .eq("student_id", ctx.studentId)
        : Promise.resolve({ data: [], error: null }),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Events & Meetings</h1>
        <p className="text-sm text-muted-foreground">RSVP for upcoming batch sessions and workshops.</p>
      </div>
      {(eventsErr || regErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load events right now. Please refresh to try again.
        </div>
      )}
      <PortalEventsClient
        studentId={ctx.studentId}
        events={events ?? []}
        registeredEventIds={(registrations ?? []).map((r) => r.event_id)}
      />
    </div>
  );
}
