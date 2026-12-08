"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Building2,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Flag,
  MapPin,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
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
  type DepartmentOption,
  type DocumentAttachmentOption,
  type EventStatusValue,
  type EventTypeValue,
  type RepresentativeOption,
} from "@/lib/calendar/aggregator";
import { getGoogleHolidayDateKeys } from "@/lib/calendar/google-holidays";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import { SUPPORTED_OFFICIAL_HOLIDAY_YEARS } from "@/lib/calendar/sri-lanka-holidays";
import type {
  GoogleCalendarHoliday,
  HolidayCategory,
  PublicHoliday,
} from "@/types/database";
import { cn } from "@/lib/utils";

type CalendarView = "month" | "week" | "day" | "agenda";
type StatusPillFilter = "all" | "overdue" | "due_soon" | "upcoming" | "past";

interface CalendarHolidayEntry {
  uid: string;
  title: string;
  startDate: string;
  endDate: string;
  description: string | null;
  categoryLabel: string;
  sourceLabel: string;
  isGoogleCalendar: boolean;
}

function makeCalendarHolidayKey(startDate: string, endDate: string, title: string): string {
  return `${startDate}|${endDate}|${title.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

const CATEGORY_STYLES: Record<
  string,
  { label: string; dot: string; pill: string }
> = {
  meeting: {
    label: "Meeting",
    dot: "bg-sky-500",
    pill: "bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25",
  },
  deadline: {
    label: "Deadline",
    dot: "bg-rose-500",
    pill: "bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25",
  },
  exam: {
    label: "Exam",
    dot: "bg-violet-500",
    pill: "bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-500/25",
  },
  workshop: {
    label: "Workshop",
    dot: "bg-emerald-500",
    pill: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25",
  },
  seminar: {
    label: "Seminar",
    dot: "bg-amber-500",
    pill: "bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25",
  },
  social: {
    label: "Social",
    dot: "bg-pink-500",
    pill: "bg-pink-500/15 text-pink-700 dark:text-pink-300 hover:bg-pink-500/25",
  },
  survey: {
    label: "Survey Closing",
    dot: "bg-cyan-500",
    pill: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25",
  },
  announcement: {
    label: "Notice Expiry",
    dot: "bg-indigo-500",
    pill: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25",
  },
  task: {
    label: "Task Due",
    dot: "bg-orange-500",
    pill: "bg-orange-500/15 text-orange-700 dark:text-orange-300 hover:bg-orange-500/25",
  },
};

function getCategoryStyle(category: string) {
  return (
    CATEGORY_STYLES[category] ?? {
      label: category,
      dot: "bg-primary",
      pill: "bg-primary/10 text-primary hover:bg-primary/20",
    }
  );
}

interface Props {
  userId?: string;
  timeZone: string;
  canManageEvents: boolean;
  canSendNotifications: boolean;
  items: CalendarItem[];
  holidays?: PublicHoliday[];
  googleHolidays?: GoogleCalendarHoliday[];
  canSyncGoogleHolidays?: boolean;
  lastGoogleHolidaySyncAt?: string | null;
  representatives: RepresentativeOption[];
  documents: DocumentAttachmentOption[];
  departments?: DepartmentOption[];
  isDepartmentScoped?: boolean;
  assignedDepartment?: DepartmentOption | null;
}

const HOLIDAY_CATEGORY_LABELS: Record<HolidayCategory, string> = {
  poya: "Full Moon Poya",
  public: "Public Holiday",
  bank: "Bank Holiday",
  mercantile: "Mercantile Holiday",
  special: "Special Holiday",
};

export function CoordinationCalendarClient({
  timeZone,
  canManageEvents,
  canSendNotifications,
  items,
  holidays = [],
  googleHolidays = [],
  canSyncGoogleHolidays = false,
  lastGoogleHolidaySyncAt = null,
  representatives,
  documents,
  departments = [],
  isDepartmentScoped = false,
  assignedDepartment = null,
}: Props) {
  const router = useRouter();
  const todayKey = getDateKeyInTimeZone(new Date(), timeZone);
  const [view, setView] = React.useState<CalendarView>("month");
  const [cursorDateKey, setCursorDateKey] = React.useState<string>(() =>
    getDateKeyInTimeZone(new Date(), timeZone)
  );
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");
  const [repFilter, setRepFilter] = React.useState<string>("all");
  const [departmentFilter, setDepartmentFilter] = React.useState<string>("all");
  const [statusPill, setStatusPill] = React.useState<StatusPillFilter>("all");

  const [selectedItem, setSelectedItem] = React.useState<CalendarItem | null>(null);
  const [selectedHoliday, setSelectedHoliday] =
    React.useState<CalendarHolidayEntry | null>(null);
  const [selectedDateKey, setSelectedDateKey] = React.useState<string | null>(null);
  const [showHolidays, setShowHolidays] = React.useState(true);
  const [holidaysList, setHolidaysList] = React.useState<PublicHoliday[]>(holidays);
  const [notifiedKeys, setNotifiedKeys] = React.useState<Set<string>>(() => new Set());
  const [sendingReminder, setSendingReminder] = React.useState(false);
  const [deletingEventId, setDeletingEventId] = React.useState<string | null>(null);

  const [holidayManagerOpen, setHolidayManagerOpen] = React.useState(false);
  const [holidayFormOpen, setHolidayFormOpen] = React.useState(false);
  const [editingHoliday, setEditingHoliday] = React.useState<PublicHoliday | null>(null);
  const [holidayDate, setHolidayDate] = React.useState("");
  const [holidayNameEn, setHolidayNameEn] = React.useState("");
  const [holidayNameSi, setHolidayNameSi] = React.useState("");
  const [holidayNameTa, setHolidayNameTa] = React.useState("");
  const [holidayCategory, setHolidayCategory] = React.useState<HolidayCategory>("public");
  const [holidayIsPoya, setHolidayIsPoya] = React.useState(false);
  const [holidayNotes, setHolidayNotes] = React.useState("");
  const [savingHoliday, setSavingHoliday] = React.useState(false);
  const [syncingYear, setSyncingYear] = React.useState<number | null>(null);
  const [syncingGoogleHolidays, setSyncingGoogleHolidays] = React.useState(false);
  const [googleHolidaySyncAt, setGoogleHolidaySyncAt] =
    React.useState<string | null>(lastGoogleHolidaySyncAt);

  React.useEffect(() => {
    setHolidaysList(holidays);
  }, [holidays]);

  React.useEffect(() => {
    setGoogleHolidaySyncAt(lastGoogleHolidaySyncAt);
  }, [lastGoogleHolidaySyncAt]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingEventId, setEditingEventId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [eventType, setEventType] = React.useState<EventTypeValue>("meeting");
  const [status, setStatus] = React.useState<EventStatusValue>("upcoming");
  const [allDay, setAllDay] = React.useState(false);
  const [targetDepartmentId, setTargetDepartmentId] = React.useState("");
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

  const [nowMs] = React.useState(() => Date.now());

  const isItemPast = React.useCallback(
    (item: CalendarItem) => {
      const targetMs = new Date(item.endAt || item.startAt).getTime();
      return Number.isFinite(targetMs) && targetMs < nowMs;
    },
    [nowMs]
  );

  const filteredItems = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (repFilter !== "all" && item.responsibleRepId !== repFilter) return false;
      if (!isDepartmentScoped && departmentFilter !== "all") {
        if (departmentFilter === "__batch__") {
          if (item.targetDepartmentId !== null) return false;
        } else if (item.targetDepartmentId !== departmentFilter) {
          return false;
        }
      }
      if (statusPill === "overdue" && !item.isOverdue) return false;
      if (statusPill === "due_soon" && !item.isDueSoon) return false;
      if (statusPill === "upcoming" && !item.isUpcoming) return false;
      if (statusPill === "past" && !isItemPast(item)) return false;
      if (q) {
        const hay = `${item.title} ${item.description} ${item.venue ?? ""} ${item.targetDepartmentCode ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    items,
    searchQuery,
    categoryFilter,
    repFilter,
    departmentFilter,
    isDepartmentScoped,
    statusPill,
    isItemPast,
  ]);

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

  const visibleHolidays = React.useMemo(() => {
    if (!showHolidays) return [];
    const q = searchQuery.trim().toLowerCase();
    const confirmedGoogleHolidays = googleHolidays.filter(
      (holiday) => holiday.status === "confirmed"
    );
    const googleHolidayKeys = new Set(
      confirmedGoogleHolidays.map((holiday) =>
        makeCalendarHolidayKey(holiday.start_date, holiday.end_date, holiday.title)
      )
    );
    const curatedHolidays = holidaysList
      .filter((holiday) => holiday.is_enabled !== false)
      .filter((holiday) => {
        const hay =
          `${holiday.name_en} ${holiday.name_si ?? ""} ${holiday.name_ta ?? ""} ` +
          `${holiday.notes ?? ""} ${holiday.category}`.toLowerCase();
        return !q || hay.includes(q);
      });
    const curatedHolidayKeys = new Set(
      curatedHolidays.map((holiday) =>
        makeCalendarHolidayKey(
          holiday.holiday_date,
          addDaysToDateKey(holiday.holiday_date, 1),
          holiday.name_en
        )
      )
    );
    const curated: CalendarHolidayEntry[] = curatedHolidays.map((holiday) => {
      const endDate = addDaysToDateKey(holiday.holiday_date, 1);
      const isGoogleCalendar = googleHolidayKeys.has(
        makeCalendarHolidayKey(holiday.holiday_date, endDate, holiday.name_en)
      );
      return {
        uid: `batchsphere-holiday:${holiday.id}`,
        title: holiday.name_en,
        startDate: holiday.holiday_date,
        endDate,
        description: holiday.notes,
        categoryLabel: HOLIDAY_CATEGORY_LABELS[holiday.category],
        sourceLabel: isGoogleCalendar ? "BatchSphere · Google Calendar" : "BatchSphere",
        isGoogleCalendar,
      };
    });
    const imported: CalendarHolidayEntry[] = confirmedGoogleHolidays
      .filter(
        (holiday) =>
          !curatedHolidayKeys.has(
            makeCalendarHolidayKey(holiday.start_date, holiday.end_date, holiday.title)
          )
      )
      .filter((holiday) => {
        const hay = `${holiday.title} ${holiday.description ?? ""} ${holiday.category}`.toLowerCase();
        return !q || hay.includes(q);
      })
      .map((holiday) => ({
        uid: `google-holiday:${holiday.external_event_id}`,
        title: holiday.title,
        startDate: holiday.start_date,
        endDate: holiday.end_date,
        description: holiday.description,
        categoryLabel:
          holiday.category === "poya"
            ? "Poya Day"
            : holiday.category === "public"
              ? "Public Holiday"
              : "Observance",
        sourceLabel: "Google Calendar",
        isGoogleCalendar: true,
      }));

    return [...curated, ...imported].sort(
      (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title)
    );
  }, [googleHolidays, holidaysList, searchQuery, showHolidays]);

  const holidaysByDateKey = React.useMemo(() => {
    const map = new Map<string, CalendarHolidayEntry[]>();
    for (const holiday of visibleHolidays) {
      for (const dateKey of getGoogleHolidayDateKeys(holiday.startDate, holiday.endDate)) {
        const entries = map.get(dateKey) ?? [];
        entries.push(holiday);
        map.set(dateKey, entries);
      }
    }
    return map;
  }, [visibleHolidays]);

  const agendaEntries = React.useMemo(() => {
    const entries: Array<
      | { kind: "item"; dateKey: string; sortTime: string; item: CalendarItem }
      | { kind: "holiday"; dateKey: string; sortTime: string; holiday: CalendarHolidayEntry }
    > = [
      ...filteredItems.map((item) => ({
        kind: "item" as const,
        dateKey: item.dateKey,
        sortTime: item.startAt,
        item,
      })),
      ...visibleHolidays.map((holiday) => ({
        kind: "holiday" as const,
        dateKey: holiday.startDate,
        sortTime: `${holiday.startDate}T00:00:00`,
        holiday,
      })),
    ];
    return entries.sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.sortTime.localeCompare(b.sortTime)
    );
  }, [filteredItems, visibleHolidays]);

  const overdueCount = React.useMemo(() => items.filter((i) => i.isOverdue).length, [items]);
  const dueSoonCount = React.useMemo(() => items.filter((i) => i.isDueSoon).length, [items]);
  const upcomingCount = React.useMemo(() => items.filter((i) => i.isUpcoming).length, [items]);
  const pastCount = React.useMemo(() => items.filter((i) => isItemPast(i)).length, [items, isItemPast]);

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
    setAllDay(false);
    setTargetDepartmentId(isDepartmentScoped ? assignedDepartment?.id ?? "" : "");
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
    if (isDepartmentScoped && item.targetDepartmentId !== assignedDepartment?.id) {
      toast.error("You can only edit events targeted to your assigned department.");
      return;
    }
    setSelectedItem(null);
    setEditingEventId(item.sourceId);
    setTitle(item.title);
    setDescription(item.description);
    setEventType((item.category as EventTypeValue) || "meeting");
    setStatus((item.status as EventStatusValue) || "upcoming");
    setAllDay(Boolean(item.allDay));
    setTargetDepartmentId(
      isDepartmentScoped ? assignedDepartment?.id ?? "" : item.targetDepartmentId ?? ""
    );
    setLocation(item.venue ?? "");
    setMeetingUrl(item.meetingUrl ?? "");
    setStartTime(formatDateTimeInputInTimeZone(item.startAt, timeZone));
    setEndTime(formatDateTimeInputInTimeZone(item.endAt, timeZone));
    setResponsibleRepId(item.responsibleRepId ?? "");
    setAttachmentDocumentId(item.attachmentDocumentId ?? "");
    setFormOpen(true);
  };

  const handleToggleAllDay = (checked: boolean) => {
    setAllDay(checked);
    const startDatePart = startTime.slice(0, 10) || cursorDateKey;
    const endDatePart = endTime.slice(0, 10) || startDatePart;
    if (checked) {
      setStartTime(`${startDatePart}T00:00`);
      setEndTime(`${endDatePart}T23:59`);
    } else {
      setStartTime(`${startDatePart}T09:00`);
      setEndTime(`${endDatePart}T10:00`);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEvents) return;

    const normalizedStart = allDay ? `${startTime.slice(0, 10)}T00:00` : startTime;
    const normalizedEnd = allDay ? `${(endTime || startTime).slice(0, 10)}T23:59` : endTime;

    const startIso = zonedDateTimeInputToIso(normalizedStart, timeZone);
    const endIso = zonedDateTimeInputToIso(normalizedEnd, timeZone);
    if (!startIso || !endIso) {
      return toast.error("Valid start and end date/times are required.");
    }
    if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
      return toast.error("End time must be on or after start time.");
    }

    const effectiveDeptId = isDepartmentScoped
      ? assignedDepartment?.id ?? null
      : targetDepartmentId || null;

    if (isDepartmentScoped && !effectiveDeptId) {
      return toast.error("Your Department Representative account has no assigned department.");
    }

    setSaving(true);
    try {
      const basePayload = {
        title: title.trim(),
        description: description.trim(),
        event_type: eventType,
        status,
        location: location.trim() || null,
        meeting_url: meetingUrl.trim() || null,
        start_time: startIso,
        end_time: endIso,
        all_day: allDay,
        target_department_id: effectiveDeptId,
        responsible_rep_id: responsibleRepId || null,
        attachment_document_id: attachmentDocumentId || null,
      };

      const res = await fetch("/api/admin/events", {
        method: editingEventId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingEventId
            ? { id: editingEventId, ...basePayload }
            : { ...basePayload, registration_required: false }
        ),
      });

      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        return toast.error(body?.error ?? "Failed to save calendar event.");
      }

      const actionTitle = editingEventId ? "Event Updated" : "Event Scheduled";
      triggerSuccessFeedback({
        title: actionTitle,
        description: basePayload.title,
      });
      setFormOpen(false);
      router.refresh();
    } catch {
      toast.error("Network error while saving calendar event");
    } finally {
      setSaving(false);
    }
  };

  const handleSyncGoogleHolidays = async () => {
    if (!canSyncGoogleHolidays || syncingGoogleHolidays) return;

    setSyncingGoogleHolidays(true);
    try {
      const response = await fetch("/api/admin/holidays/google-calendar/sync", {
        method: "POST",
        cache: "no-store",
      });
      const body = (await response.json().catch(() => null)) as
        | {
            error?: string;
            imported?: number;
            updated?: number;
            unchanged?: number;
            cancelled?: number;
            syncedAt?: string;
            warning?: string;
          }
        | null;
      if (!response.ok) {
        toast.error(body?.error ?? "Failed to synchronize Sri Lankan holidays.");
        return;
      }
      if (
        !body ||
        !Number.isInteger(body.imported) ||
        !Number.isInteger(body.updated) ||
        !Number.isInteger(body.unchanged) ||
        !Number.isInteger(body.cancelled) ||
        typeof body.syncedAt !== "string"
      ) {
        toast.error("The holiday synchronization returned an invalid result.");
        return;
      }

      setGoogleHolidaySyncAt(body.syncedAt);
      triggerSuccessFeedback({
        title: "Sri Lankan Holidays Synced",
        description:
          `Imported ${body.imported}, updated ${body.updated}, ` +
          `unchanged ${body.unchanged}, cancelled ${body.cancelled}.`,
      });
      if (body.warning) toast.error(body.warning);
      router.refresh();
    } catch {
      toast.error("Network error while synchronizing Sri Lankan holidays.");
    } finally {
      setSyncingGoogleHolidays(false);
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
      const when = item.allDay
        ? `${formatDateKeyLabel(item.dateKey, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })} (All day)`
        : formatDateTimeInTimeZone(item.startAt, timeZone);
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
      const msg = `Reminder sent to ${rows.length} representative${rows.length === 1 ? "" : "s"}`;
      triggerSuccessFeedback({
        title: "Reminder Sent",
        description: msg,
      });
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
  const cursorDayItems = itemsByDateKey.get(cursorDateKey) ?? [];
  const cursorDayHolidays = holidaysByDateKey.get(cursorDateKey) ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid min-w-0 gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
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
            <span className="min-w-0 text-sm font-semibold sm:ml-2">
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

          <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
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

      <div className="space-y-3">
        <div className="grid min-w-0 gap-3">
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
              Upcoming ({upcomingCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={statusPill === "past" ? "default" : "outline"}
              onClick={() => setStatusPill(statusPill === "past" ? "all" : "past")}
            >
              Past ({pastCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showHolidays ? "secondary" : "outline"}
              aria-pressed={showHolidays}
              onClick={() => setShowHolidays((shown) => !shown)}
            >
              {showHolidays ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Sri Lankan holidays
            </Button>
            {canSyncGoogleHolidays && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={syncingGoogleHolidays}
                aria-label="Synchronize Sri Lankan Google holidays"
                onClick={() => void handleSyncGoogleHolidays()}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", syncingGoogleHolidays && "animate-spin")}
                  aria-hidden="true"
                />
                {syncingGoogleHolidays ? "Syncing..." : "Sync holidays"}
              </Button>
            )}
            <span className="text-[11px] text-muted-foreground" aria-live="polite">
              Google sync:{" "}
              {googleHolidaySyncAt
                ? formatDateTimeInTimeZone(googleHolidaySyncAt, timeZone)
                : "not run"}
            </span>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search calendar items"
                placeholder="Search title, notes, venue..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full min-w-0 pl-8 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {isDepartmentScoped && assignedDepartment ? (
              <Badge
                variant="outline"
                className="h-auto min-h-9 w-full min-w-0 max-w-full justify-start gap-1.5 whitespace-normal px-3 py-1 text-left text-xs font-medium"
              >
                <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  {assignedDepartment.code} — {assignedDepartment.name}
                </span>
              </Badge>
            ) : (
              <select
                aria-label="Filter by department"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="h-9 w-full min-w-0 rounded-md border border-input/90 bg-background/85 px-3 text-xs shadow-sm aurora-ring"
              >
                <option value="all">All Departments</option>
                <option value="__batch__">Batch-wide Only</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.code} — {dept.name}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 w-full min-w-0 rounded-md border border-input/90 bg-background/85 px-3 text-xs shadow-sm aurora-ring"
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
              <option value="task">Task Due</option>
            </select>

            <select
              aria-label="Filter by responsible representative"
              value={repFilter}
              onChange={(e) => setRepFilter(e.target.value)}
              className="h-9 w-full min-w-0 rounded-md border border-input/90 bg-background/85 px-3 text-xs shadow-sm aurora-ring"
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

        <div
          aria-label="Calendar category color legend"
          className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-card/50 px-3 py-2 text-[11px]"
        >
          <span className="font-medium text-muted-foreground">Legend:</span>
          {Object.entries(CATEGORY_STYLES).map(([catKey, meta]) => {
            const active = categoryFilter === catKey;
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => setCategoryFilter(active ? "all" : catKey)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 transition-colors",
                  active
                    ? "border-primary bg-primary/10 text-foreground font-medium"
                    : "border-border/60 bg-background/60 text-muted-foreground hover:text-foreground"
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", meta.dot)} aria-hidden="true" />
                {meta.label}
              </button>
            );
          })}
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
                  const dayHolidays = holidaysByDateKey.get(key) ?? [];
                  const dayEntries = [
                    ...dayItems.map((item) => ({ kind: "item" as const, item })),
                    ...dayHolidays.map((holiday) => ({ kind: "holiday" as const, holiday })),
                  ];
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
                        {dayEntries.slice(0, 3).map((entry) => {
                          if (entry.kind === "holiday") {
                            return (
                              <button
                                key={entry.holiday.uid}
                                type="button"
                                title={entry.holiday.title}
                                aria-label={`Holiday: ${entry.holiday.title}`}
                                onClick={() => setSelectedHoliday(entry.holiday)}
                                className="flex w-full min-w-0 items-center gap-1 truncate rounded border border-amber-600/20 bg-amber-500/10 px-1.5 py-0.5 text-left text-[11px] font-medium text-amber-900 hover:bg-amber-500/20 dark:text-amber-100"
                              >
                                <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{entry.holiday.title}</span>
                              </button>
                            );
                          }

                          const item = entry.item;
                          const catStyle = getCategoryStyle(item.category);
                          return (
                            <button
                              key={item.uid}
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className={cn(
                                "flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors",
                                item.isOverdue
                                  ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
                                  : item.isDueSoon
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25"
                                    : catStyle.pill
                              )}
                            >
                              <span
                                className={cn("h-1.5 w-1.5 shrink-0 rounded-full", catStyle.dot)}
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                {item.allDay
                                  ? "All day"
                                  : formatTimeInTimeZone(item.startAt, timeZone)}{" "}
                                · {item.title}
                              </span>
                            </button>
                          );
                        })}
                        {dayEntries.length > 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCursorDateKey(key);
                              setView("day");
                            }}
                            className="block w-full px-1 text-left text-[10px] text-muted-foreground hover:underline"
                          >
                            +{dayEntries.length - 3} more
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
            const dayHolidays = holidaysByDateKey.get(key) ?? [];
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
                  {dayItems.length === 0 && dayHolidays.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No items</p>
                  ) : (
                    <>
                      {dayHolidays.map((holiday) => (
                        <button
                          key={holiday.uid}
                          type="button"
                          onClick={() => setSelectedHoliday(holiday)}
                          className="w-full rounded-md border border-amber-600/25 bg-amber-500/10 p-2 text-left text-xs text-amber-950 hover:bg-amber-500/20 dark:text-amber-100"
                        >
                          <span className="flex items-start gap-1.5 font-medium">
                            <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="break-words">{holiday.title}</span>
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="outline" className="text-[10px]">
                              {holiday.categoryLabel}
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              {holiday.sourceLabel}
                            </Badge>
                          </span>
                        </button>
                      ))}
                      {dayItems.map((item) => (
                        <button
                          key={item.uid}
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="w-full rounded-md border p-2 text-left text-xs hover:bg-muted/40"
                        >
                          <p className="font-medium line-clamp-2">{item.title}</p>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {item.allDay ? "All day" : formatTimeInTimeZone(item.startAt, timeZone)}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="secondary" className="text-[10px]">
                              {item.category}
                            </Badge>
                            {item.targetDepartmentCode && (
                              <Badge variant="outline" className="text-[10px]">
                                {item.targetDepartmentCode}
                              </Badge>
                            )}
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
                      ))}
                    </>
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
            {cursorDayItems.length === 0 && cursorDayHolidays.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No coordination activities scheduled for this day.
              </p>
            ) : (
              <>
                {cursorDayHolidays.map((holiday) => (
                  <div
                    key={holiday.uid}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-600/25 bg-amber-500/10 p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Flag className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-200" aria-hidden="true" />
                        <span className="break-words font-medium text-sm">{holiday.title}</span>
                        <Badge variant="outline">{holiday.categoryLabel}</Badge>
                        <Badge variant="outline">{holiday.sourceLabel}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatDateKeyLabel(holiday.startDate, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                        {holiday.endDate !== addDaysToDateKey(holiday.startDate, 1)
                          ? ` – ${formatDateKeyLabel(addDaysToDateKey(holiday.endDate, -1), {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}`
                          : " (All day)"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedHoliday(holiday)}
                    >
                      Details
                    </Button>
                  </div>
                ))}
                {cursorDayItems.map((item) => (
                  <div
                    key={item.uid}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{item.title}</span>
                        <Badge variant="secondary">{item.category}</Badge>
                        {item.allDay && <Badge variant="outline">All day</Badge>}
                        {item.targetDepartmentCode && (
                          <Badge variant="outline">{item.targetDepartmentCode}</Badge>
                        )}
                        {item.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                        {item.isDueSoon && <Badge variant="outline">Due within 24h</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {item.allDay
                          ? `${formatDateKeyLabel(item.dateKey, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })} (All day)`
                          : formatDateTimeInTimeZone(item.startAt, timeZone)}
                        {item.venue ? ` · ${item.venue}` : ""}
                        {item.responsibleRepName ? ` · Rep: ${item.responsibleRepName}` : ""}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setSelectedItem(item)}>
                      Details
                    </Button>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {view === "agenda" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Agenda ({agendaEntries.length} items)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {agendaEntries.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No calendar items match the current filters.
              </p>
            ) : (
              agendaEntries.map((entry) => {
                if (entry.kind === "holiday") {
                  return (
                    <div
                      key={entry.holiday.uid}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-600/25 bg-amber-500/10 p-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Flag className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-200" aria-hidden="true" />
                          <span className="break-words text-sm font-medium">{entry.holiday.title}</span>
                          <Badge variant="outline">{entry.holiday.categoryLabel}</Badge>
                          <Badge variant="outline">{entry.holiday.sourceLabel}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {formatDateKeyLabel(entry.holiday.startDate, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                          {entry.holiday.endDate !==
                          addDaysToDateKey(entry.holiday.startDate, 1)
                            ? ` – ${formatDateKeyLabel(
                                addDaysToDateKey(entry.holiday.endDate, -1),
                                {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                }
                              )}`
                            : " (All day)"}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedHoliday(entry.holiday)}
                      >
                        View
                      </Button>
                    </div>
                  );
                }

                const item = entry.item;
                return (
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
                        {item.allDay && <Badge variant="outline">All day</Badge>}
                        {item.targetDepartmentCode && (
                          <Badge variant="outline">{item.targetDepartmentCode}</Badge>
                        )}
                        {item.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                        {item.isDueSoon && <Badge variant="outline">Due in 24h</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {item.allDay
                          ? `${formatDateKeyLabel(item.dateKey, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })} (All day)`
                          : formatDateTimeInTimeZone(item.startAt, timeZone)}
                        {item.venue ? ` · ${item.venue}` : ""}
                        {item.responsibleRepName ? ` · Rep: ${item.responsibleRepName}` : ""}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setSelectedItem(item)}>
                      View
                    </Button>
                  </div>
                );
              })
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
                {selectedItem.allDay && <Badge variant="outline">All day</Badge>}
                <Badge variant="outline">
                  {selectedItem.targetDepartmentCode
                    ? `Dept: ${selectedItem.targetDepartmentCode}`
                    : "Batch-wide"}
                </Badge>
                {selectedItem.isOverdue && <Badge variant="destructive">Overdue</Badge>}
                {selectedItem.isDueSoon && <Badge variant="outline">Due within 24h</Badge>}
              </div>

              <div className="space-y-1.5 text-xs text-muted-foreground">
                <p>
                  <strong className="text-foreground">When:</strong>{" "}
                  {selectedItem.allDay
                    ? `${formatDateKeyLabel(selectedItem.dateKey, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })} (All day)`
                    : `${formatDateTimeInTimeZone(selectedItem.startAt, timeZone)}${
                        selectedItem.endAt !== selectedItem.startAt
                          ? ` → ${formatDateTimeInTimeZone(selectedItem.endAt, timeZone)}`
                          : ""
                      }`}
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
                  {canManageEvents &&
                    selectedItem.sourceType === "event" &&
                    (!isDepartmentScoped ||
                      selectedItem.targetDepartmentId === assignedDepartment?.id) && (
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

      <Dialog
        open={selectedHoliday !== null}
        onOpenChange={(open) => !open && setSelectedHoliday(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="break-words">{selectedHoliday?.title}</DialogTitle>
          </DialogHeader>
          {selectedHoliday && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">
                  <Flag className="mr-1 h-3 w-3" aria-hidden="true" />
                  {selectedHoliday.categoryLabel}
                </Badge>
                <Badge variant="outline">{selectedHoliday.sourceLabel}</Badge>
                {selectedHoliday.isGoogleCalendar && (
                  <Badge variant="secondary">Read-only</Badge>
                )}
              </div>
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <p>
                  <strong className="text-foreground">When:</strong>{" "}
                  {formatDateKeyLabel(selectedHoliday.startDate, {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                  {selectedHoliday.endDate !==
                  addDaysToDateKey(selectedHoliday.startDate, 1)
                    ? ` – ${formatDateKeyLabel(
                        addDaysToDateKey(selectedHoliday.endDate, -1),
                        {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        }
                      )}`
                    : " (All day)"}
                </p>
                <p>
                  <strong className="text-foreground">Source:</strong>{" "}
                  {selectedHoliday.sourceLabel}
                </p>
              </div>
              {selectedHoliday.description && (
                <p className="whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 text-xs">
                  {selectedHoliday.description}
                </p>
              )}
              <div className="flex justify-end border-t pt-3">
                <Button type="button" variant="outline" onClick={() => setSelectedHoliday(null)}>
                  Close
                </Button>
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
              <label className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => handleToggleAllDay(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span>All-day event (spanned across the selected date range)</span>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  required
                  aria-label="Start time"
                  type={allDay ? "date" : "datetime-local"}
                  value={allDay ? startTime.slice(0, 10) : startTime}
                  onChange={(e) =>
                    setStartTime(allDay ? `${e.target.value}T00:00` : e.target.value)
                  }
                />
                <Input
                  required
                  aria-label="End time"
                  type={allDay ? "date" : "datetime-local"}
                  value={allDay ? endTime.slice(0, 10) : endTime}
                  onChange={(e) =>
                    setEndTime(allDay ? `${e.target.value}T23:59` : e.target.value)
                  }
                />
              </div>
              {isDepartmentScoped && assignedDepartment ? (
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Target Department (Locked)</span>
                  <Badge variant="outline">
                    {assignedDepartment.code} — {assignedDepartment.name}
                  </Badge>
                </div>
              ) : (
                <select
                  aria-label="Target department"
                  value={targetDepartmentId}
                  onChange={(e) => setTargetDepartmentId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="">Batch-wide (All Departments)</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.code} — {dept.name}
                    </option>
                  ))}
                </select>
              )}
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
