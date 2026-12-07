"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Calendar, Clock, MapPin, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTime } from "@/lib/utils";

export function EventsAdminManager({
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
  const [submitting, setSubmitting] = React.useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const startMs = new Date(startTime).getTime();
    const endMs = new Date(endTime).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      toast.error("End time must be on or after start time");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          location: location.trim() || null,
          event_type: eventType,
          start_time: new Date(startMs).toISOString(),
          end_time: new Date(endMs).toISOString(),
          registration_required: true,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to schedule event");
        return;
      }
      toast.success("Event scheduled");
      setTitle("");
      setDescription("");
      setLocation("");
      setStartTime("");
      setEndTime("");
      setEventType("meeting");
      router.refresh();
    } catch {
      toast.error("Network error while scheduling event");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="border-b border-border/60 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-aurora-blue/25 bg-aurora-blue/15 text-aurora-blue">
              <Calendar className="h-4 w-4" />
            </div>
            <CardTitle className="text-base">Schedule Event or Meeting</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="event-title"
                className="block text-xs font-medium text-muted-foreground"
              >
                Title
              </label>
              <Input
                id="event-title"
                required
                placeholder="Event Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="event-location"
                className="block text-xs font-medium text-muted-foreground"
              >
                Location
              </label>
              <Input
                id="event-location"
                placeholder="Location or Zoom/Meet link"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="event-start-time"
                className="block text-xs font-medium text-muted-foreground"
              >
                Start Time
              </label>
              <Input
                id="event-start-time"
                required
                type="datetime-local"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="event-end-time"
                className="block text-xs font-medium text-muted-foreground"
              >
                End Time
              </label>
              <Input
                id="event-end-time"
                required
                type="datetime-local"
                min={startTime || undefined}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="event-type"
                className="block text-xs font-medium text-muted-foreground"
              >
                Event Type
              </label>
              <Select value={eventType} onValueChange={setEventType}>
                <SelectTrigger id="event-type">
                  <SelectValue placeholder="Select event type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="meeting">Meeting</SelectItem>
                  <SelectItem value="workshop">Workshop</SelectItem>
                  <SelectItem value="seminar">Seminar</SelectItem>
                  <SelectItem value="social">Social</SelectItem>
                  <SelectItem value="exam">Exam</SelectItem>
                  <SelectItem value="deadline">Deadline</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end">
              <Button type="submit" className="w-full sm:w-auto" disabled={submitting}>
                <Plus className="h-3.5 w-3.5" /> {submitting ? "Creating..." : "Create Event"}
              </Button>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="event-description"
                className="block text-xs font-medium text-muted-foreground"
              >
                Description
              </label>
              <Textarea
                id="event-description"
                placeholder="Event agenda or notes..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </form>
        </CardContent>
      </Card>

      {events.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 py-10 text-center">
              <Calendar className="mb-2.5 h-6 w-6 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">No events scheduled yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Create an event or meeting above to publish it to the batch schedule.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => (
            <Card key={ev.id} className="transition-colors hover:border-aurora-violet/35">
              <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2.5">
                <CardTitle className="text-base leading-snug">{ev.title}</CardTitle>
                <Badge variant="secondary" className="shrink-0 capitalize">
                  {ev.event_type}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <p className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-aurora-blue" />
                  <span>{formatDateTime(ev.start_time)}</span>
                </p>
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-aurora-cyan" />
                  <span>{ev.location ?? "Online / TBA"}</span>
                </p>
                <p className="flex items-center gap-1.5 pt-1 font-medium text-foreground">
                  <Users className="h-3.5 w-3.5 shrink-0 text-aurora-violet" />
                  <span>{ev.event_registrations?.length ?? 0} registered</span>
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
