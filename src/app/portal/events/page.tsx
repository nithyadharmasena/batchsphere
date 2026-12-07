import { Calendar } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isPortalContentVisible,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalEventsClient } from "@/components/portal/events-client";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";

export default async function PortalEventsPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "events");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Events & Meetings"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const [{ data: rawEvents, error: eventsErr }, { data: registrations, error: regErr }] =
    await Promise.all([
      supabase.from("events").select("*").order("start_time", { ascending: true }).limit(200),
      ctx.studentId
        ? supabase
            .from("event_registrations")
            .select("event_id, status")
            .eq("student_id", ctx.studentId)
            .eq("status", "registered")
        : Promise.resolve({ data: [], error: null }),
    ]);

  const events = (rawEvents ?? []).filter((ev) => isPortalContentVisible(ev, ctx));

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Events & Meetings</h1>
        <p className="text-sm text-muted-foreground">
          RSVP for upcoming batch sessions and workshops.
        </p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Events & Meetings" />}
      {(eventsErr || regErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load events right now. Please refresh to try again.
        </div>
      )}
      {events.length === 0 ? (
        <PortalEmptyState
          icon={Calendar}
          title="You're all caught up!"
          description="No published events are scheduled right now. Upcoming batch meetings and workshops will appear here."
        />
      ) : (
        <PortalEventsClient
          studentId={moduleState.isReadOnly && !adminBypass ? null : ctx.studentId}
          authSource={ctx.authSource}
          events={events}
          registeredEventIds={(registrations ?? []).map((r) => r.event_id)}
        />
      )}
    </div>
  );
}
