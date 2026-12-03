"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalEventsClient({
  studentId,
  events,
  registeredEventIds,
}: {
  studentId: string | null;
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
  const registeredSet = new Set(registeredEventIds);

  const handleRsvp = async (eventId: string) => {
    if (!studentId) return toast.error("Student profile required to RSVP");
    const supabase = createClient();
    const { error } = await supabase.from("event_registrations").upsert(
      { event_id: eventId, student_id: studentId, status: "registered" },
      { onConflict: "event_id,student_id" }
    );
    if (error) return toast.error(error.message);
    toast.success("Registered for event");
    router.refresh();
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {events.length === 0 ? (
        <Card className="md:col-span-2">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No events scheduled yet.
          </CardContent>
        </Card>
      ) : (
        events.map((ev) => {
          const isRegistered = registeredSet.has(ev.id);
          return (
            <Card key={ev.id}>
              <CardHeader className="flex flex-row items-start justify-between pb-2">
                <div>
                  <CardTitle className="text-base">{ev.title}</CardTitle>
                  <CardDescription>{formatDateTime(ev.start_time)}</CardDescription>
                </div>
                <Badge variant="secondary">{ev.event_type}</Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">{ev.description || ev.location || "Batch event"}</p>
                <Button
                  size="sm"
                  variant={isRegistered ? "outline" : "default"}
                  disabled={isRegistered || !studentId}
                  onClick={() => handleRsvp(ev.id)}
                >
                  {isRegistered ? "Registered ✓" : "RSVP"}
                </Button>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
