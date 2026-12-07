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
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import type { ContentVisibilityStatus } from "@/types/database";

const ALL_DEPARTMENTS_SENTINEL = "__all__";

const VISIBILITY_OPTIONS: Array<{ value: ContentVisibilityStatus; label: string }> = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "hidden", label: "Hidden" },
  { value: "archived", label: "Archived" },
];

function visibilityBadgeVariant(status: ContentVisibilityStatus) {
  switch (status) {
    case "published":
      return "success" as const;
    case "hidden":
      return "warning" as const;
    case "archived":
      return "outline" as const;
    case "draft":
    default:
      return "secondary" as const;
  }
}

export function EventsAdminManager({
  events,
  departments = [],
  isDepartmentScoped = false,
  assignedDepartment = null,
}: {
  userId: string;
  events: Array<{
    id: string;
    title: string;
    event_type: string;
    location: string | null;
    start_time: string;
    status: string;
    visibility_status?: ContentVisibilityStatus;
    target_department_id?: string | null;
    event_registrations?: Array<{ id: string }>;
  }>;
  departments?: Array<{ id: string; code: string; name: string }>;
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}) {
  const router = useRouter();
  const assignedDepartmentId = assignedDepartment?.id ?? null;
  const scopeMissing = isDepartmentScoped && !assignedDepartmentId;
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [startTime, setStartTime] = React.useState("");
  const [endTime, setEndTime] = React.useState("");
  const [eventType, setEventType] = React.useState("meeting");
  const [visibilityStatus, setVisibilityStatus] =
    React.useState<ContentVisibilityStatus>("published");
  const [targetDeptId, setTargetDeptId] = React.useState(assignedDepartmentId ?? "");
  const [submitting, setSubmitting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isDepartmentScoped) {
      setTargetDeptId(assignedDepartmentId ?? "");
    }
  }, [isDepartmentScoped, assignedDepartmentId]);

  const deptById = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || scopeMissing) return;

    const startMs = new Date(startTime).getTime();
    const endMs = new Date(endTime).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      toast.error("End time must be on or after start time");
      return;
    }

    setSubmitting(true);
    try {
      const effectiveDeptId = isDepartmentScoped ? assignedDepartmentId : targetDeptId || null;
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
          visibility_status: visibilityStatus,
          target_department_id: effectiveDeptId,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to schedule event");
        return;
      }
      toast.success(
        visibilityStatus === "published" ? "Event scheduled" : "Event saved"
      );
      triggerSuccessFeedback({
        title: visibilityStatus === "published" ? "Event Scheduled" : "Event Saved",
        description: title.trim(),
      });
      setTitle("");
      setDescription("");
      setLocation("");
      setStartTime("");
      setEndTime("");
      setEventType("meeting");
      setVisibilityStatus("published");
      setTargetDeptId(isDepartmentScoped ? assignedDepartmentId ?? "" : "");
      router.refresh();
    } catch {
      toast.error("Network error while scheduling event");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatch = async (
    id: string,
    patch: {
      visibility_status?: ContentVisibilityStatus;
      target_department_id?: string | null;
    }
  ) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to update event");
        return;
      }
      toast.success("Event visibility updated");
      triggerSuccessFeedback({
        title: "Event Updated",
        description: "Visibility and targeting settings saved.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating event");
    } finally {
      setBusyId(null);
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

            <div className="space-y-1.5">
              <label
                htmlFor="event-visibility"
                className="block text-xs font-medium text-muted-foreground"
              >
                Visibility
              </label>
              <Select
                value={visibilityStatus}
                onValueChange={(value) =>
                  setVisibilityStatus(value as ContentVisibilityStatus)
                }
              >
                <SelectTrigger id="event-visibility">
                  <SelectValue placeholder="Visibility" />
                </SelectTrigger>
                <SelectContent>
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="event-target-department"
                className="block text-xs font-medium text-muted-foreground"
              >
                Target Audience
              </label>
              {isDepartmentScoped ? (
                <div
                  id="event-target-department"
                  className="flex h-9 items-center rounded-md border border-border/70 bg-muted/40 px-3 text-xs font-medium text-foreground"
                >
                  Scoped to:{" "}
                  {assignedDepartment
                    ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                    : "Unassigned Department"}
                </div>
              ) : (
                <Select
                  value={targetDeptId || ALL_DEPARTMENTS_SENTINEL}
                  onValueChange={(value) =>
                    setTargetDeptId(value === ALL_DEPARTMENTS_SENTINEL ? "" : value)
                  }
                >
                  <SelectTrigger id="event-target-department">
                    <SelectValue placeholder="All Departments" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_DEPARTMENTS_SENTINEL}>All Departments</SelectItem>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="flex items-end">
              <Button type="submit" className="w-full sm:w-auto" disabled={submitting || scopeMissing}>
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
          {events.map((ev) => {
            const currentVisibility: ContentVisibilityStatus =
              ev.visibility_status ?? "published";
            const targetDept = ev.target_department_id
              ? deptById.get(ev.target_department_id)
              : null;

            return (
              <Card key={ev.id} className="transition-colors hover:border-aurora-violet/35">
                <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2.5">
                  <div className="space-y-1">
                    <CardTitle className="text-base leading-snug">{ev.title}</CardTitle>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={visibilityBadgeVariant(currentVisibility)}
                        className="capitalize"
                      >
                        {currentVisibility}
                      </Badge>
                      <Badge variant="outline">
                        {targetDept ? targetDept.code : "All Departments"}
                      </Badge>
                    </div>
                  </div>
                  <Badge variant="secondary" className="shrink-0 capitalize">
                    {ev.event_type}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs text-muted-foreground">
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

                  <div className="grid gap-2 border-t border-border/50 pt-2.5 sm:grid-cols-2">
                    <Select
                      value={currentVisibility}
                      disabled={busyId === ev.id}
                      onValueChange={(value) =>
                        void handlePatch(ev.id, {
                          visibility_status: value as ContentVisibilityStatus,
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={`Visibility for ${ev.title}`}
                        className="h-8 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VISIBILITY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {isDepartmentScoped ? (
                      <div className="flex h-8 items-center rounded-md border border-border/70 bg-muted/40 px-2.5 text-xs font-medium text-foreground">
                        Scoped to:{" "}
                        {assignedDepartment
                          ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                          : "Unassigned"}
                      </div>
                    ) : (
                      <Select
                        value={ev.target_department_id || ALL_DEPARTMENTS_SENTINEL}
                        disabled={busyId === ev.id}
                        onValueChange={(value) =>
                          void handlePatch(ev.id, {
                            target_department_id:
                              value === ALL_DEPARTMENTS_SENTINEL ? null : value,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Target department for ${ev.title}`}
                          className="h-8 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL_DEPARTMENTS_SENTINEL}>
                            All Departments
                          </SelectItem>
                          {departments.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.code} — {d.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
