"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calendar } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalEventsClient({
  studentId,
  authSource = "supabase",
  events,
  registeredEventIds,
}: {
  studentId: string | null;
  authSource?: "supabase" | "student_session";
  events: Array<{
    id: string;
    title: string;
    description: string;
    event_type: string;
    location: string | null;
    start_time: string;
    status: string;
  }>;
  registeredEventIds: string[];
}) {
  const router = useRouter();
  const registeredSet = React.useMemo(() => new Set(registeredEventIds), [registeredEventIds]);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const handleRsvp = async (eventId: string) => {
    if (busyId) return;
    if (!studentId) return toast.error("Student profile required to RSVP");
    setBusyId(eventId);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rsvp_event", eventId }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(payload?.error ?? "Could not complete RSVP.");
          return;
        }
        toast.success("Registered for event");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase.from("event_registrations").upsert(
        { event_id: eventId, student_id: studentId, status: "registered" },
        { onConflict: "event_id,student_id" }
      );
      if (error) {
        toast.error(error.message || "Could not complete RSVP.");
        return;
      }
      toast.success("Registered for event");
      router.refresh();
    } catch {
      toast.error("Network error while registering for event.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {events.length === 0 ? (
        <Card className="md:col-span-2">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Calendar className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No events scheduled yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Upcoming batch meetings and workshops will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        events.map((ev) => {
          const isRegistered = registeredSet.has(ev.id);
          const isBusy = busyId === ev.id;
          return (
            <Card key={ev.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">{ev.title}</CardTitle>
                  <CardDescription>{formatDateTime(ev.start_time)}</CardDescription>
                </div>
                <Badge variant="secondary" className="shrink-0 capitalize">
                  {ev.event_type}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {ev.description || ev.location || "Batch event"}
                </p>
                {!studentId && !isRegistered && (
                  <p className="text-xs text-muted-foreground">
                    Link a verified student record to RSVP.
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant={isRegistered ? "outline" : "default"}
                  disabled={isRegistered || !studentId || isBusy}
                  onClick={() => void handleRsvp(ev.id)}
                >
                  {isRegistered ? "Registered ✓" : isBusy ? "Registering..." : "RSVP"}
                </Button>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
