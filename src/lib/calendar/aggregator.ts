export type CalendarSourceType = "event" | "survey" | "announcement" | "task";

export type EventTypeValue =
  | "meeting"
  | "workshop"
  | "seminar"
  | "social"
  | "exam"
  | "deadline";

export type EventStatusValue = "upcoming" | "ongoing" | "completed" | "cancelled";

export interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

export interface RepresentativeOption {
  id: string;
  fullName: string;
  email: string;
  roleLabel: string;
}

export interface DocumentAttachmentOption {
  id: string;
  title: string;
  fileName: string;
  category: string;
}

export interface RawUserRoleRow {
  profile: {
    id: string;
    full_name: string;
    email: string;
  } | null;
  role: {
    slug: string;
    name: string;
    role_permissions?: Array<{
      permission?: { key: string } | null;
    }>;
  } | null;
}

export interface RawCalendarEvent {
  id: string;
  title: string;
  description: string;
  event_type: string;
  location: string | null;
  meeting_url: string | null;
  start_time: string;
  end_time: string;
  all_day?: boolean;
  status: string;
  visibility_status?: string;
  target_department_id?: string | null;
  responsible_rep_id?: string | null;
  attachment_document_id?: string | null;
}

export type CalendarEventInput = RawCalendarEvent;

export interface RawCalendarSurvey {
  id: string;
  title: string;
  description: string;
  status: string;
  closes_at: string | null;
  target_department_id?: string | null;
}

export interface RawCalendarAnnouncement {
  id: string;
  title: string;
  content: string;
  category: string;
  priority: string;
  expires_at: string | null;
  target_department_id?: string | null;
}

export interface RawCalendarTask {
  id: string;
  title: string;
  description: string;
  priority: string;
  due_date: string | null;
  visibility_status?: string;
  target_department_id?: string | null;
}

export interface CalendarItem {
  uid: string;
  sourceType: CalendarSourceType;
  sourceId: string;
  title: string;
  description: string;
  category: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  dateKey: string;
  venue: string | null;
  meetingUrl: string | null;
  status: string;
  targetDepartmentId: string | null;
  targetDepartmentCode: string | null;
  responsibleRepId: string | null;
  responsibleRepName: string | null;
  attachmentDocumentId: string | null;
  attachmentTitle: string | null;
  isDeadline: boolean;
  isOverdue: boolean;
  isDueSoon: boolean;
  isUpcoming: boolean;
  href: string;
}

const NON_ALERT_STATUSES = new Set(["completed", "cancelled", "closed", "draft"]);
const DUE_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

function resolveTimeZone(timeZone?: string): string {
  const tz = timeZone?.trim() || "Asia/Colombo";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return "Asia/Colombo";
  }
}

function getZonedParts(date: Date, timeZone: string) {
  const tz = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const rawHour = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: rawHour === "24" ? "00" : rawHour,
    minute: get("minute"),
    second: get("second"),
  };
}

export function getDateKeyInTimeZone(isoOrDate: string | Date, timeZone: string): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day } = getZonedParts(d, timeZone);
  return `${year}-${month}-${day}`;
}

export function formatDateTimeInputInTimeZone(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day, hour, minute } = getZonedParts(d, timeZone);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const p = getZonedParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second)
  );
  return asUtc - utcMs;
}

export function zonedDateTimeInputToIso(localInput: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localInput.trim());
  if (!match) return "";
  const [, yStr, mStr, dStr, hStr, minStr] = match;
  const tz = resolveTimeZone(timeZone);
  const utcGuess = Date.UTC(
    Number(yStr),
    Number(mStr) - 1,
    Number(dStr),
    Number(hStr),
    Number(minStr),
    0,
    0
  );
  const offset1 = getTimeZoneOffsetMs(utcGuess, tz);
  const candidate1 = utcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(candidate1, tz);
  return new Date(utcGuess - offset2).toISOString();
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateKey.split("-").map(Number);
  return { year: y, month: m, day: d };
}

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatUtcDateKey(dt);
}

export function addMonthsToDateKey(dateKey: string, deltaMonths: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const targetMonthStart = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const daysInTargetMonth = new Date(
    Date.UTC(targetMonthStart.getUTCFullYear(), targetMonthStart.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return formatUtcDateKey(
    new Date(
      Date.UTC(targetMonthStart.getUTCFullYear(), targetMonthStart.getUTCMonth(), clampedDay)
    )
  );
}

export function getWeekDateKeys(cursorDateKey: string): string[] {
  const { year, month, day } = parseDateKey(cursorDateKey);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  const mondayKey = addDaysToDateKey(cursorDateKey, offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => addDaysToDateKey(mondayKey, i));
}

export function getMonthGridDateKeys(cursorDateKey: string): string[] {
  const { year, month } = parseDateKey(cursorDateKey);
  const firstOfMonthKey = `${year}-${String(month).padStart(2, "0")}-01`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastOfMonthKey = `${year}-${String(month).padStart(2, "0")}-${String(
    daysInMonth
  ).padStart(2, "0")}`;

  const firstWeek = getWeekDateKeys(firstOfMonthKey);
  const lastWeek = getWeekDateKeys(lastOfMonthKey);
  const startKey = firstWeek[0];
  const endKey = lastWeek[6];

  const keys: string[] = [];
  let current = startKey;
  while (current <= endKey) {
    keys.push(current);
    current = addDaysToDateKey(current, 1);
  }
  return keys;
}

export function formatDateKeyLabel(
  dateKey: string,
  options: Intl.DateTimeFormatOptions
): string {
  const { year, month, day } = parseDateKey(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...options,
  }).format(dt);
}

export function formatTimeInTimeZone(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: resolveTimeZone(timeZone),
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function formatDateTimeInTimeZone(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: resolveTimeZone(timeZone),
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function extractEligibleRepresentatives(
  userRoles: RawUserRoleRow[]
): RepresentativeOption[] {
  const repById = new Map<string, RepresentativeOption>();
  for (const row of userRoles) {
    const { profile, role } = row;
    if (!profile || !role) continue;
    const isOwner = role.slug === "batch_owner";
    const hasAdminAccess = (role.role_permissions ?? []).some(
      (rp) => rp.permission?.key === "admin.access"
    );
    if (!isOwner && !hasAdminAccess) continue;

    if (!repById.has(profile.id)) {
      repById.set(profile.id, {
        id: profile.id,
        fullName: profile.full_name || profile.email,
        email: profile.email,
        roleLabel: role.name,
      });
    }
  }
  return Array.from(repById.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName)
  );
}

export function computeDeadlineFlags(params: {
  isDeadline: boolean;
  status: string;
  targetIso: string;
  nowMs: number;
}): { isOverdue: boolean; isDueSoon: boolean; isUpcoming: boolean } {
  const targetMs = new Date(params.targetIso).getTime();
  if (Number.isNaN(targetMs)) {
    return { isOverdue: false, isDueSoon: false, isUpcoming: false };
  }

  const normalizedStatus = params.status.toLowerCase();
  const isNonAlert = NON_ALERT_STATUSES.has(normalizedStatus);

  // Overdue applies ONLY to actual deadline-type items that are active/non-terminal.
  const isOverdue = params.isDeadline && !isNonAlert && targetMs < params.nowMs;

  // Due-soon is a consistent 24-hour upcoming window for non-terminal, non-draft items.
  const isDueSoon =
    !isNonAlert &&
    targetMs >= params.nowMs &&
    targetMs <= params.nowMs + DUE_SOON_WINDOW_MS;

  const isUpcoming = !isNonAlert && !isOverdue && targetMs >= params.nowMs;

  return { isOverdue, isDueSoon, isUpcoming };
}

export function aggregateCoordinationCalendarItems(params: {
  events: RawCalendarEvent[];
  surveys: RawCalendarSurvey[];
  announcements: RawCalendarAnnouncement[];
  tasks?: RawCalendarTask[];
  repById?: Map<string, RepresentativeOption>;
  docById?: Map<string, DocumentAttachmentOption>;
  deptById?: Map<string, DepartmentOption>;
  timeZone?: string;
  now?: Date;
}): CalendarItem[] {
  const timeZone = resolveTimeZone(params.timeZone);
  const nowMs = (params.now ?? new Date()).getTime();
  const repById = params.repById ?? new Map<string, RepresentativeOption>();
  const docById = params.docById ?? new Map<string, DocumentAttachmentOption>();
  const deptById = params.deptById ?? new Map<string, DepartmentOption>();

  const byUid = new Map<string, CalendarItem>();

  for (const ev of params.events) {
    const uid = `event:${ev.id}`;
    if (byUid.has(uid)) continue;

    const isDeadline = ev.event_type === "deadline";
    const flags = computeDeadlineFlags({
      isDeadline,
      status: ev.status,
      targetIso: ev.end_time || ev.start_time,
      nowMs,
    });

    const rep = ev.responsible_rep_id ? repById.get(ev.responsible_rep_id) : undefined;
    const doc = ev.attachment_document_id ? docById.get(ev.attachment_document_id) : undefined;
    const dept = ev.target_department_id ? deptById.get(ev.target_department_id) : undefined;

    byUid.set(uid, {
      uid,
      sourceType: "event",
      sourceId: ev.id,
      title: ev.title,
      description: ev.description ?? "",
      category: ev.event_type,
      startAt: ev.start_time,
      endAt: ev.end_time,
      allDay: Boolean(ev.all_day),
      dateKey: getDateKeyInTimeZone(ev.start_time, timeZone),
      venue: ev.location ?? null,
      meetingUrl: ev.meeting_url ?? null,
      status: ev.status,
      targetDepartmentId: ev.target_department_id ?? null,
      targetDepartmentCode: dept?.code ?? null,
      responsibleRepId: ev.responsible_rep_id ?? null,
      responsibleRepName: rep?.fullName ?? null,
      attachmentDocumentId: ev.attachment_document_id ?? null,
      attachmentTitle: doc ? `${doc.title} (${doc.fileName})` : null,
      isDeadline,
      ...flags,
      href: "/admin/events",
    });
  }

  for (const survey of params.surveys) {
    if (!survey.closes_at) continue;
    const uid = `survey:${survey.id}`;
    if (byUid.has(uid)) continue;

    const flags = computeDeadlineFlags({
      isDeadline: true,
      status: survey.status,
      targetIso: survey.closes_at,
      nowMs,
    });
    const dept = survey.target_department_id
      ? deptById.get(survey.target_department_id)
      : undefined;

    byUid.set(uid, {
      uid,
      sourceType: "survey",
      sourceId: survey.id,
      title: `Survey closes: ${survey.title}`,
      description: survey.description ?? "",
      category: "survey",
      startAt: survey.closes_at,
      endAt: survey.closes_at,
      allDay: false,
      dateKey: getDateKeyInTimeZone(survey.closes_at, timeZone),
      venue: null,
      meetingUrl: null,
      status: survey.status,
      targetDepartmentId: survey.target_department_id ?? null,
      targetDepartmentCode: dept?.code ?? null,
      responsibleRepId: null,
      responsibleRepName: null,
      attachmentDocumentId: null,
      attachmentTitle: null,
      isDeadline: true,
      ...flags,
      href: "/admin/surveys",
    });
  }

  for (const ann of params.announcements) {
    if (!ann.expires_at) continue;
    const uid = `announcement:${ann.id}`;
    if (byUid.has(uid)) continue;

    const flags = computeDeadlineFlags({
      isDeadline: false,
      status: "upcoming",
      targetIso: ann.expires_at,
      nowMs,
    });
    const dept = ann.target_department_id
      ? deptById.get(ann.target_department_id)
      : undefined;

    byUid.set(uid, {
      uid,
      sourceType: "announcement",
      sourceId: ann.id,
      title: `Notice expires: ${ann.title}`,
      description: ann.content ?? "",
      category: "announcement",
      startAt: ann.expires_at,
      endAt: ann.expires_at,
      allDay: false,
      dateKey: getDateKeyInTimeZone(ann.expires_at, timeZone),
      venue: null,
      meetingUrl: null,
      status: ann.priority,
      targetDepartmentId: ann.target_department_id ?? null,
      targetDepartmentCode: dept?.code ?? null,
      responsibleRepId: null,
      responsibleRepName: null,
      attachmentDocumentId: null,
      attachmentTitle: null,
      isDeadline: false,
      ...flags,
      href: "/admin/announcements",
    });
  }

  for (const task of params.tasks ?? []) {
    if (!task.due_date) continue;
    const uid = `task:${task.id}`;
    if (byUid.has(uid)) continue;

    const status = task.visibility_status ?? "published";
    const flags = computeDeadlineFlags({
      isDeadline: true,
      status: status === "archived" || status === "hidden" ? "closed" : status,
      targetIso: task.due_date,
      nowMs,
    });
    const dept = task.target_department_id
      ? deptById.get(task.target_department_id)
      : undefined;

    byUid.set(uid, {
      uid,
      sourceType: "task",
      sourceId: task.id,
      title: `Task due: ${task.title}`,
      description: task.description ?? "",
      category: "task",
      startAt: task.due_date,
      endAt: task.due_date,
      allDay: false,
      dateKey: getDateKeyInTimeZone(task.due_date, timeZone),
      venue: null,
      meetingUrl: null,
      status: task.priority,
      targetDepartmentId: task.target_department_id ?? null,
      targetDepartmentCode: dept?.code ?? null,
      responsibleRepId: null,
      responsibleRepName: null,
      attachmentDocumentId: null,
      attachmentTitle: null,
      isDeadline: true,
      ...flags,
      href: "/admin/tasks",
    });
  }

  return Array.from(byUid.values()).sort(
    (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
  );
}
