"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  MapPin,
  Pencil,
  Plus,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import {
  addDaysToDateKey,
  addMonthsToDateKey,
  formatDateKeyLabel,
  formatDateTimeInTimeZone,
  formatDateTimeInputInTimeZone,
  formatTimeInTimeZone,
  getDateKeyInTimeZone,
  getMonthGridDateKeys,
  getWeekDateKeys,
  zonedDateTimeInputToIso,
  type CalendarItem,
  type DocumentAttachmentOption,
  type EventStatusValue,
  type EventTypeValue,
  type RepresentativeOption,
} from "@/lib/calendar/aggregator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type CalendarView = "month" | "week" | "day" | "agenda";

interface Props {
  userId: string;
  timeZone: string;
  canManageEvents: boolean;
  canSendNotifications: boolean;
  items: CalendarItem[];
  representatives: RepresentativeOption[];
  documents: DocumentAttachmentOption[];
}

export function CoordinationCalendarClient({
  userId,
  timeZone,
  canManageEvents,
  canSendNotifications,
  items,
  representatives,
  documents,
}: Props) {
  const router = useRouter();
  const todayKey = getDateKeyInTimeZone(new Date(), timeZone);
  const [view, setView] = React.useState<CalendarView>("month");
  const [cursorDateKey, setCursorDateKey] = React.useState<string>(() =>
    getDateKeyInTimeZone(new Date(), timeZone)
  );
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");
  const [repFilter, setRepFilter] = React.useState<string>("all");
  const [statusPill, setStatusPill] = React.useState<"all" | "overdue" | "due_soon" | "upcoming">(
    "all"
  );

  const [selectedItem, setSelectedItem] = React.useState<CalendarItem | null>(null);
  const [notifiedKeys, setNotifiedKeys] = React.useState<Set<string>>(() => new Set());
  const [sendingReminder, setSendingReminder] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingEventId, setEditingEventId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [eventType, setEventType] = React.useState<EventTypeValue>("meeting");
  const [status, setStatus] = React.useState<EventStatusValue>("upcoming");
  const [location, setLocation] = React.useState("");
  const [meetingUrl, setMeetingUrl] = React.useState("");
  const [startTime, setStartTime] = React.useState("");
  const [endTime, setEndTime] = React.useState("");
  const [responsibleRepId, setResponsibleRepId] = React.useState("");
  const [attachmentDocumentId, setAttachmentDocumentId] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const eligibleRepIds = React.useMemo(
    () => new Set(representatives.map((r) => r.id)),
    [representatives]
  );

  const filteredItems = React.useMemo(() => {
    return items.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (repFilter !== "all" && item.responsibleRepId !== repFilter) return false;
      if (statusPill === "overdue" && !item.isOverdue) return false;
      if (statusPill === "due_soon" && !item.isDueSoon) return false;
      if (statusPill === "upcoming" && !item.isUpcoming) return false;
      return true;
    });
  }, [items, categoryFilter, repFilter, statusPill]);

  const itemsByDateKey = React.useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of filteredItems) {
      if (!item.dateKey) continue;
      const list = map.get(item.dateKey) ?? [];
      list.push(item);
      map.set(item.dateKey, list);
    }
    return map;
  }, [filteredItems]);

  const overdueCount = React.useMemo(() => items.filter((i) => i.isOverdue).length, [items]);
  const dueSoonCount = React.useMemo(() => items.filter((i) => i.isDueSoon).length, [items]);

  const navigatePrev = () => {
    if (view === "month") setCursorDateKey((k) => addMonthsToDateKey(k, -1));
    else if (view === "day") setCursorDateKey((k) => addDaysToDateKey(k, -1));
    else setCursorDateKey((k) => addDaysToDateKey(k, -7));
  };

  const navigateNext = () => {
    if (view === "month") setCursorDateKey((k) => addMonthsToDateKey(k, 1));
    else if (view === "day") setCursorDateKey((k) => addDaysToDateKey(k, 1));
    else setCursorDateKey((k) => addDaysToDateKey(k, 7));
  };

  const openCreateModal = (dateKey?: string) => {
    if (!canManageEvents) return;
    const targetKey = dateKey || cursorDateKey;
    setEditingEventId(null);
    setTitle("");
    setDescription("");
    setEventType("meeting");
    setStatus("upcoming");
    setLocation("");
    setMeetingUrl("");
    setStartTime(`${targetKey}T09:00`);
    setEndTime(`${targetKey}T10:00`);
    setResponsibleRepId("");
    setAttachmentDocumentId("");
    setFormOpen(true);
  };

  const openEditModal = (item: CalendarItem) => {
    if (!canManageEvents || item.sourceType !== "event") return;
    setSelectedItem(null);
    setEditingEventId(item.sourceId);
    setTitle(item.title);
    setDescription(item.description);
    setEventType((item.category as EventTypeValue) || "meeting");
    setStatus((item.status as EventStatusValue) || "upcoming");
    setLocation(item.venue ?? "");
    setMeetingUrl(item.meetingUrl ?? "");
    setStartTime(formatDateTimeInputInTimeZone(item.startAt, timeZone));
    setEndTime(formatDateTimeInputInTimeZone(item.endAt, timeZone));
    setResponsibleRepId(item.responsibleRepId ?? "");
    setAttachmentDocumentId(item.attachmentDocumentId ?? "");
    setFormOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEvents) return;
    const startIso = zonedDateTimeInputToIso(startTime, timeZone);
    const endIso = zonedDateTimeInputToIso(endTime, timeZone);
    if (!startIso || !endIso) {
      return toast.error("Valid start and end date/times are required.");
    }
    if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
      return toast.error("End time must be on or after start time.");
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        title: title.trim(),
        description: description.trim(),
        event_type: eventType,
        status,
        location: location.trim() || null,
        meeting_url: meetingUrl.trim() || null,
        start_time: startIso,
        end_time: endIso,
        responsible_rep_id: responsibleRepId || null,
        attachment_document_id: attachmentDocumentId || null,
      };

      if (editingEventId) {
        const { error } = await supabase
          .from("events")
          .update(payload)
          .eq("id", editingEventId);
        if (error) return toast.error(error.message);
        toast.success("Calendar event updated");
      } else {
        const { error } = await supabase.from("events").insert({
          ...payload,
          registration_required: false,
          created_by: userId,
        });
        if (error) return toast.error(error.message);
        toast.success("Calendar event created");
      }

      setFormOpen(false);
      router.refresh();
    } catch {
      toast.error("Network error while saving calendar event");
    } finally {
      setSaving(false);
    }
  };

  const handleNotifyRepresentatives = async (
    item: CalendarItem,
    scope: "assigned" | "all_reps"
  ) => {
    if (!canSendNotifications || sendingReminder) return;

    let targetIds: string[];
    if (scope === "assigned") {
      if (!item.responsibleRepId || !eligibleRepIds.has(item.responsibleRepId)) {
        return toast.error("Assigned representative is not eligible for representative alerts.");
      }
      targetIds = [item.responsibleRepId];
    } else {
      targetIds = representatives.map((r) => r.id);
    }

    const uniqueIds = Array.from(new Set(targetIds));
    if (uniqueIds.length === 0) {
      return toast.error("No eligible representative profiles found to notify.");
    }

    const dedupeKey = `${item.uid}:${scope}`;
    if (notifiedKeys.has(dedupeKey)) {
      return toast.error("Reminder already sent for this item in this session.");
    }

    setSendingReminder(true);
    try {
      const supabase = createClient();
      const prefix = item.isOverdue ? "[Overdue] " : item.isDueSoon ? "[Due Soon] " : "";
      const when = formatDateTimeInTimeZone(item.startAt, timeZone);
      const rows = uniqueIds.map((recipientId) => ({
        recipient_id: recipientId,
        title: `${prefix}Reminder: ${item.title}`,
        body: `${item.category.toUpperCase()} scheduled for ${when}${
          item.venue ? ` at ${item.venue}` : ""
        }.`,
        type: item.sourceType === "event" ? "event" : "academic",
        link_url: "/admin/calendar",
      }));

      const { error } = await supabase.from("notifications").insert(rows);
      if (error) return toast.error(error.message);

      setNotifiedKeys((prev) => new Set(prev).add(dedupeKey));
      toast.success(
        `Reminder sent to ${rows.length} representative${rows.length === 1 ? "" : "s"}`
      );
    } catch {
      toast.error("Network error while sending representative reminder");
    } finally {
      setSendingReminder(false);
    }
  };

  const monthGridKeys = React.useMemo(
    () => getMonthGridDateKeys(cursorDateKey),
    [cursorDateKey]
  );
  const weekKeys = React.useMemo(() => getWeekDateKeys(cursorDateKey), [cursorDateKey]);
  const cursorMonthPrefix = cursorDateKey.slice(0, 7);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={navigatePrev} aria-label="Previous">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCursorDateKey(getDateKeyInTimeZone(new Date(), timeZone))}
            >
              Today
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={navigateNext} aria-label="Next">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="ml-2 text-sm font-semibold">
              {view === "month"
                ? formatDateKeyLabel(cursorDateKey, { month: "long", year: "numeric" })
                : view === "week"
                  ? `Week of ${formatDateKeyLabel(weekKeys[0], {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}`
                  : view === "day"
                    ? formatDateKeyLabel(cursorDateKey, {
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : "Upcoming & Active Schedule"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["month", "week", "day", "agenda"] as CalendarView[]).map((v) => (
              <Button
                key={v}
                type="button"
                size="sm"
                variant={view === v ? "default" : "outline"}
                onClick={() => setView(v)}
                className="capitalize"
              >
                {v}
              </Button>
            ))}
            {canManageEvents && (
              <Button type="button" size="sm" onClick={() => openCreateModal(cursorDateKey)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Activity
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={statusPill === "all" ? "default" : "outline"}
            onClick={() => setStatusPill("all")}
          >
            All ({items.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={statusPill === "overdue" ? "destructive" : "outline"}
            onClick={() => setStatusPill(statusPill === "overdue" ? "all" : "overdue")}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Overdue ({overdueCount})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={statusPill === "due_soon" ? "default" : "outline"}
            onClick={() => setStatusPill(statusPill === "due_soon" ? "all" : "due_soon")}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Due in 24h ({dueSoonCount})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={statusPill === "upcoming" ? "default" : "outline"}
            onClick={() => setStatusPill(statusPill === "upcoming" ? "all" : "upcoming")}
          >
            Upcoming
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-xs shadow-sm aurora-ring"
          >
            <option value="all">All Categories</option>
            <option value="meeting">Meeting</option>
            <option value="deadline">Deadline</option>
            <option value="exam">Exam</option>
            <option value="workshop">Workshop</option>
            <option value="seminar">Seminar</option>
            <option value="social">Social</option>
            <option value="survey">Survey Closing</option>
            <option value="announcement">Announcement Expiry</option>
          </select>

          <select
            aria-label="Filter by responsible representative"
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-xs shadow-sm aurora-ring"
          >
            <option value="all">All Representatives</option>
            {representatives.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.fullName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {view === "month" && (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <div className="min-w-[700px]">
              <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                  <div key={day} className="py-2">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGridKeys.map((key) => {
                  const dayItems = itemsByDateKey.get(key) ?? [];
                  const inMonth = key.startsWith(cursorMonthPrefix);
                  const isToday = key === todayKey;
                  const dayNumber = Number(key.slice(8, 10));

                  return (
                    <div
                      key={key}
                      className={cn(
                        "min-h-[110px] border-b border-r p-1.5 text-xs last:border-r-0",
                        !inMonth && "bg-muted/20 text-muted-foreground"
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => {
                            setCursorDateKey(key);
                            setView("day");
                          }}
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full font-medium hover:bg-muted",
                            isToday && "bg-primary text-primary-foreground hover:bg-primary/90"
                          )}
                        >
                          {dayNumber}
                        </button>
                        {canManageEvents && (
                          <button
                            type="button"
                            aria-label={`Add activity on ${key}`}
                            onClick={() => openCreateModal(key)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground aurora-ring"
                            title="Add activity on this day"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        {dayItems.slice(0, 3).map((item) => (
                          <button
                            key={item.uid}
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className={cn(
                              "block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors",
                              item.isOverdue
                                ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
                                : item.isDueSoon
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25"
                                  : "bg-primary/10 text-primary hover:bg-primary/20"
                            )}
                          >
                            {formatTimeInTimeZone(item.startAt, timeZone)} · {item.title}
                          </button>
                        ))}
                        {dayItems.length > 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCursorDateKey(key);
                              setView("day");
                            }}
                            className="block w-full px-1 text-left text-[10px] text-muted-foreground hover:underline"
                          >
                            +{dayItems.length - 3} more
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {view === "week" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {weekKeys.map((key) => {
            const dayItems = itemsByDateKey.get(key) ?? [];
            const isToday = key === todayKey;

            return (
              <Card key={key} className={cn(isToday && "border-primary")}>
                <CardHeader className="p-3 pb-2">
                  <CardTitle className="flex items-center justify-between text-xs font-semibold">
                    <span>
                      {formatDateKeyLabel(key, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    {isToday && <Badge variant="default">Today</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 p-3 pt-0">
                  {dayItems.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No items</p>
                  ) : (
                    dayItems.map((item) => (
                      <button
                        key={item.uid}
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="w-full rounded-md border p-2 text-left text-xs hover:bg-muted/40"
                      >
                        <p className="font-medium line-clamp-2">{item.title}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {formatTimeInTimeZone(item.startAt, timeZone)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant="secondary" className="text-[10px]">
                            {item.category}
                          </Badge>
                          {item.isOverdue && (
                            <Badge variant="destructive" className="text-[10px]">
                              Overdue
                            </Badge>
                          )}
                          {item.isDueSoon && (
                            <Badge variant="outline" className="text-[10px]">
                              Due soon
                            </Badge>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {view === "day" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">
              {formatDateKeyLabel(cursorDateKey, {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </CardTitle>
            {canManageEvents && (
              <Button size="sm" variant="outline" onClick={() => openCreateModal(cursorDateKey)}>
                <Plus className="h-3.5 w-3.5" /> Add on this day
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {(itemsByDateKey.get(cursorDateKey) ?? []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No coordination activities scheduled for this day.
              </p>
            ) : (
              (itemsByDateKey.get(cursorDateKey) ?? []).map((item) => (
                <div
                  key={item.uid}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{item.title}</span>
                      <Badge variant="secondary">{item.category}</Badge>
                      {item.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                      {item.isDueSoon && <Badge variant="outline">Due within 24h</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTimeInTimeZone(item.startAt, timeZone)}
                      {item.venue ? ` · ${item.venue}` : ""}
                      {item.responsibleRepName ? ` · Rep: ${item.responsibleRepName}` : ""}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setSelectedItem(item)}>
                    Details
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {view === "agenda" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Agenda ({filteredItems.length} items)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {filteredItems.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No calendar items match the current filters.
              </p>
            ) : (
              filteredItems.map((item) => (
                <div
                  key={item.uid}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-sm font-medium">{item.title}</span>
                      <Badge variant="secondary">{item.category}</Badge>
                      <Badge variant="outline">{item.status}</Badge>
                      {item.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                      {item.isDueSoon && <Badge variant="outline">Due in 24h</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTimeInTimeZone(item.startAt, timeZone)}
                      {item.venue ? ` · ${item.venue}` : ""}
                      {item.responsibleRepName ? ` · Rep: ${item.responsibleRepName}` : ""}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setSelectedItem(item)}>
                    View
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={selectedItem !== null} onOpenChange={(open) => !open && setSelectedItem(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{selectedItem?.title}</DialogTitle>
          </DialogHeader>
          {selectedItem && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{selectedItem.category}</Badge>
                <Badge variant="outline">{selectedItem.status}</Badge>
                {selectedItem.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                {selectedItem.isDueSoon && <Badge variant="outline">Due within 24h</Badge>}
              </div>

              <div className="space-y-1.5 text-xs text-muted-foreground">
                <p>
                  <strong className="text-foreground">When:</strong>{" "}
                  {formatDateTimeInTimeZone(selectedItem.startAt, timeZone)}
                  {selectedItem.endAt !== selectedItem.startAt
                    ? ` → ${formatDateTimeInTimeZone(selectedItem.endAt, timeZone)}`
                    : ""}
                </p>
                {selectedItem.venue && (
                  <p className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>{selectedItem.venue}</span>
                  </p>
                )}
                {selectedItem.responsibleRepName && (
                  <p className="flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Responsible: {selectedItem.responsibleRepName}</span>
                  </p>
                )}
                {selectedItem.attachmentTitle && (
                  <p className="flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    <span>Attachment: {selectedItem.attachmentTitle}</span>
                  </p>
                )}
              </div>

              {selectedItem.description && (
                <p className="rounded-md bg-muted/40 p-3 text-xs whitespace-pre-wrap">
                  {selectedItem.description}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <Link href={selectedItem.href}>
                      <ExternalLink className="h-3.5 w-3.5" /> Open Source
                    </Link>
                  </Button>
                  {canManageEvents && selectedItem.sourceType === "event" && (
                    <Button size="sm" variant="outline" onClick={() => openEditModal(selectedItem)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                  )}
                </div>

                {canSendNotifications && (
                  <div className="flex flex-wrap gap-2">
                    {selectedItem.responsibleRepId &&
                      eligibleRepIds.has(selectedItem.responsibleRepId) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            sendingReminder || notifiedKeys.has(`${selectedItem.uid}:assigned`)
                          }
                          onClick={() => void handleNotifyRepresentatives(selectedItem, "assigned")}
                        >
                          <Bell className="h-3.5 w-3.5" />
                          {notifiedKeys.has(`${selectedItem.uid}:assigned`)
                            ? "Rep Notified"
                            : "Notify Assigned Rep"}
                        </Button>
                      )}
                    <Button
                      size="sm"
                      disabled={
                        sendingReminder || notifiedKeys.has(`${selectedItem.uid}:all_reps`)
                      }
                      onClick={() => void handleNotifyRepresentatives(selectedItem, "all_reps")}
                    >
                      <Bell className="h-3.5 w-3.5" />
                      {notifiedKeys.has(`${selectedItem.uid}:all_reps`)
                        ? "Reps Notified"
                        : "Notify All Reps"}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {canManageEvents && (
        <Dialog open={formOpen} onOpenChange={setFormOpen}>
          <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingEventId ? "Edit Coordination Event" : "New Coordination Event"}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveEvent} className="space-y-3">
              <Input
                required
                aria-label="Event or deadline title"
                placeholder="Event or deadline title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  aria-label="Event type"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as EventTypeValue)}
                  className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="meeting">Meeting</option>
                  <option value="deadline">Deadline</option>
                  <option value="workshop">Workshop</option>
                  <option value="seminar">Seminar</option>
                  <option value="exam">Exam</option>
                  <option value="social">Social</option>
                </select>
                <select
                  aria-label="Event status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EventStatusValue)}
                  className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="upcoming">Upcoming</option>
                  <option value="ongoing">Ongoing</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  required
                  aria-label="Start time"
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
                <Input
                  required
                  aria-label="End time"
                  type="datetime-local"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              <Input
                aria-label="Venue or location"
                placeholder="Venue / Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
              <Input
                aria-label="Meeting URL"
                placeholder="Meeting URL (optional)"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  aria-label="Assigned representative"
                  value={responsibleRepId}
                  onChange={(e) => setResponsibleRepId(e.target.value)}
                  className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="">No assigned representative</option>
                  {representatives.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.fullName} ({rep.roleLabel})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Document attachment"
                  value={attachmentDocumentId}
                  onChange={(e) => setAttachmentDocumentId(e.target.value)}
                  className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="">No document attachment</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title} ({doc.fileName})
                    </option>
                  ))}
                </select>
              </div>
              <Textarea
                aria-label="Event description or notes"
                placeholder="Agenda, instructions, or coordination notes..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFormOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : editingEventId ? "Save Changes" : "Create Event"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
