"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function EventsAdminManager({
  userId,
  events,
}: {
  userId: string;
  events: Array<{
    id: string;
    title: string;
    event_type: string;
    location: string | null;
    start_time: string;
    status: string;
    event_registrations?: Array<{ id: string }>;
  }>;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [startTime, setStartTime] = React.useState("");
  const [endTime, setEndTime] = React.useState("");
  const [eventType, setEventType] = React.useState("meeting");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("events").insert({
      title: title.trim(),
      description: description.trim(),
      location: location.trim() || null,
      event_type: eventType,
      start_time: new Date(startTime).toISOString(),
      end_time: new Date(endTime).toISOString(),
      registration_required: true,
      created_by: userId,
    });
    if (error) return toast.error(error.message);
    toast.success("Event scheduled");
    setTitle("");
    setDescription("");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Schedule Event or Meeting</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
            <Input required placeholder="Event Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input placeholder="Location or Zoom/Meet link" value={location} onChange={(e) => setLocation(e.target.value)} />
            <Input required type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            <Input required type="datetime-local" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="meeting">Meeting</option>
              <option value="workshop">Workshop</option>
              <option value="seminar">Seminar</option>
              <option value="social">Social</option>
              <option value="exam">Exam</option>
              <option value="deadline">Deadline</option>
            </select>
            <Button type="submit">
              <Plus className="h-3.5 w-3.5" /> Create Event
            </Button>
            <Textarea
              className="sm:col-span-2"
              placeholder="Event agenda or notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {events.map((ev) => (
          <Card key={ev.id}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">{ev.title}</CardTitle>
              <Badge variant="secondary">{ev.event_type}</Badge>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground space-y-1">
              <p>{formatDateTime(ev.start_time)}</p>
              <p>{ev.location ?? "Online / TBA"}</p>
              <p className="font-medium text-foreground pt-1">
                {ev.event_registrations?.length ?? 0} registered
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
