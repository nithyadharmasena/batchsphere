export const GOOGLE_SRI_LANKA_CALENDAR_ID = "en.lk#holiday@group.v.calendar.google.com";
export const GOOGLE_SRI_LANKA_ICAL_URL =
  "https://calendar.google.com/calendar/ical/en.lk%23holiday%40group.v.calendar.google.com/public/basic.ics";
export const GOOGLE_SRI_LANKA_CALENDAR_NAME = "Holidays in Sri Lanka";
export const GOOGLE_HOLIDAY_TIME_ZONE = "Asia/Colombo";

const MAX_FEED_BYTES = 2_000_000;
const MAX_EVENTS = 2_000;

export type GoogleHolidayCategory = "poya" | "public" | "observance";
export type GoogleHolidayStatus = "confirmed" | "cancelled";

export interface ParsedGoogleHoliday {
  external_event_id: string;
  title: string;
  start_date: string;
  end_date: string;
  description: string | null;
  status: GoogleHolidayStatus;
  category: GoogleHolidayCategory;
  original_event_metadata: {
    dtstamp: string | null;
    sequence: string | null;
    source_status: string | null;
  };
}

export interface GoogleHolidaySyncRow extends ParsedGoogleHoliday {
  source_calendar_id: string;
}

export interface GoogleHolidaySyncCounts {
  imported: number;
  updated: number;
  unchanged: number;
  cancelled: number;
  syncedAt: string;
}

function splitOutsideQuotes(value: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (character === separator && !quoted) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(value.slice(start));
  return parts;
}

function parseProperty(line: string): { name: string; params: Map<string, string>; value: string } {
  const colon = splitOutsideQuotes(line, ":");
  if (colon.length < 2) {
    throw new Error("Malformed iCalendar property.");
  }

  const left = colon.shift() ?? "";
  const value = line.slice(left.length + 1);
  const parts = splitOutsideQuotes(left, ";");
  const name = (parts.shift() ?? "").toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(name)) {
    throw new Error("Malformed iCalendar property name.");
  }

  const params = new Map<string, string>();
  for (const part of parts) {
    const equals = part.indexOf("=");
    if (equals <= 0) continue;
    const key = part.slice(0, equals).toUpperCase();
    const paramValue = part
      .slice(equals + 1)
      .replace(/^"(.*)"$/, "$1");
    params.set(key, paramValue);
  }

  return { name, params, value };
}

function decodeIcalText(value: string): string {
  return value
    .replace(/\\[nN]/g, "\n")
    .replace(/\\([\\;,])/g, "$1")
    .replace(/\\:/g, ":")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}

function isValidDateKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateToIso(value: string): string {
  if (!/^\d{8}$/.test(value)) {
    throw new Error("Holiday feed contains a non-date all-day value.");
  }
  const date = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  if (!isValidDateKey(date)) {
    throw new Error("Holiday feed contains an invalid calendar date.");
  }
  return date;
}

function dateDifferenceInDays(startDate: string, endDate: string): number {
  return (
    (Date.parse(`${endDate}T00:00:00.000Z`) -
      Date.parse(`${startDate}T00:00:00.000Z`)) /
    86_400_000
  );
}

export function getGoogleHolidayDateKeys(startDate: string, endDate: string): string[] {
  if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
    throw new Error("Google holiday event contains an invalid all-day date.");
  }
  const durationDays = dateDifferenceInDays(startDate, endDate);
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 366) {
    throw new Error("Google holiday event has an invalid all-day date range.");
  }

  return Array.from({ length: durationDays }, (_, index) => {
    const date = new Date(Date.parse(`${startDate}T00:00:00.000Z`) + index * 86_400_000);
    return date.toISOString().slice(0, 10);
  });
}

function getSingleProperty(
  properties: Map<string, Array<{ params: Map<string, string>; value: string }>>,
  name: string
) {
  const values = properties.get(name) ?? [];
  if (values.length > 1) {
    throw new Error(`Holiday feed contains duplicate ${name} properties.`);
  }
  return values[0] ?? null;
}

export function parseGoogleHolidayIcal(text: string): ParsedGoogleHoliday[] {
  if (new TextEncoder().encode(text).byteLength > MAX_FEED_BYTES) {
    throw new Error("Google holiday feed exceeds the allowed size.");
  }

  const normalizedText = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (
    !/^BEGIN:VCALENDAR$/m.test(normalizedText) ||
    !/^END:VCALENDAR$/m.test(normalizedText)
  ) {
    throw new Error("Google holiday response is not a complete iCalendar feed.");
  }

  const unfoldedLines: string[] = [];
  for (const line of normalizedText.split("\n")) {
    if (line.startsWith(" ") || line.startsWith("\t")) {
      if (unfoldedLines.length === 0) {
        throw new Error("Holiday feed starts with an invalid folded line.");
      }
      unfoldedLines[unfoldedLines.length - 1] += line.slice(1);
    } else {
      unfoldedLines.push(line);
    }
  }

  const calendarProperties = new Map<
    string,
    Array<{ params: Map<string, string>; value: string }>
  >();
  const eventProperties: Array<
    Map<string, Array<{ params: Map<string, string>; value: string }>>
  > = [];
  let currentEvent:
    | Map<string, Array<{ params: Map<string, string>; value: string }>>
    | null = null;

  for (const line of unfoldedLines) {
    if (!line) continue;
    if (line === "BEGIN:VEVENT") {
      if (currentEvent) throw new Error("Nested VEVENT is not supported.");
      currentEvent = new Map();
      continue;
    }
    if (line === "END:VEVENT") {
      if (!currentEvent) throw new Error("Holiday feed contains an unmatched VEVENT end.");
      eventProperties.push(currentEvent);
      currentEvent = null;
      continue;
    }
    if (line.startsWith("BEGIN:") || line.startsWith("END:")) continue;

    const property = parseProperty(line);
    const target = currentEvent ?? calendarProperties;
    const values = target.get(property.name) ?? [];
    values.push({ params: property.params, value: property.value });
    target.set(property.name, values);
  }

  if (currentEvent) throw new Error("Holiday feed contains an unclosed VEVENT.");
  if (eventProperties.length === 0 || eventProperties.length > MAX_EVENTS) {
    throw new Error("Google holiday feed contains an invalid number of events.");
  }

  const calendarName = getSingleProperty(calendarProperties, "X-WR-CALNAME");
  const productId = getSingleProperty(calendarProperties, "PRODID");
  const version = getSingleProperty(calendarProperties, "VERSION");
  if (
    decodeIcalText(calendarName?.value ?? "") !== GOOGLE_SRI_LANKA_CALENDAR_NAME ||
    !productId?.value.toLowerCase().includes("google calendar") ||
    version?.value !== "2.0"
  ) {
    throw new Error("The iCalendar feed does not verify as Google's Holidays in Sri Lanka calendar.");
  }

  const seenUids = new Set<string>();
  const parsedEvents = eventProperties.map((properties): ParsedGoogleHoliday => {
    if (properties.has("RRULE") || properties.has("RECURRENCE-ID")) {
      throw new Error("Google holiday feed contains an unsupported recurrence component.");
    }

    const uid = decodeIcalText(getSingleProperty(properties, "UID")?.value ?? "");
    const summary = decodeIcalText(getSingleProperty(properties, "SUMMARY")?.value ?? "");
    const start = getSingleProperty(properties, "DTSTART");
    const end = getSingleProperty(properties, "DTEND");
    if (!uid || uid.length > 255 || !summary || summary.length > 200) {
      throw new Error("Google holiday feed contains an invalid event UID or title.");
    }
    if (seenUids.has(uid)) {
      throw new Error("Google holiday feed contains duplicate event UIDs.");
    }
    seenUids.add(uid);

    if (
      start?.params.get("VALUE")?.toUpperCase() !== "DATE" ||
      end?.params.get("VALUE")?.toUpperCase() !== "DATE"
    ) {
      throw new Error("Google holiday events must use all-day dates.");
    }

    const startDate = dateToIso(start.value);
    const endDate = dateToIso(end.value);
    const durationDays = dateDifferenceInDays(startDate, endDate);
    if (durationDays < 1 || durationDays > 366) {
      throw new Error("Google holiday event has an invalid all-day end date.");
    }

    const descriptionValue = getSingleProperty(properties, "DESCRIPTION")?.value;
    const description = descriptionValue
      ? decodeIcalText(descriptionValue).slice(0, 5_000) || null
      : null;
    const sourceStatus = getSingleProperty(properties, "STATUS")?.value.toUpperCase() ?? null;
    if (sourceStatus && !["CONFIRMED", "CANCELLED", "TENTATIVE"].includes(sourceStatus)) {
      throw new Error("Google holiday feed contains an invalid event status.");
    }
    const status: GoogleHolidayStatus =
      sourceStatus === "CANCELLED" ? "cancelled" : "confirmed";
    const category: GoogleHolidayCategory = /\bpoya\b/i.test(summary)
      ? "poya"
      : /^public holiday\b/i.test(description ?? "")
        ? "public"
        : "observance";

    return {
      external_event_id: uid,
      title: summary,
      start_date: startDate,
      end_date: endDate,
      description,
      status,
      category,
      original_event_metadata: {
        dtstamp: getSingleProperty(properties, "DTSTAMP")?.value ?? null,
        sequence: getSingleProperty(properties, "SEQUENCE")?.value ?? null,
        source_status: sourceStatus,
      },
    };
  });

  return parsedEvents.sort(
    (a, b) =>
      a.start_date.localeCompare(b.start_date) ||
      a.external_event_id.localeCompare(b.external_event_id)
  );
}

export async function fetchVerifiedGoogleHolidayFeed(
  fetcher: typeof fetch = fetch
): Promise<ParsedGoogleHoliday[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetcher(GOOGLE_SRI_LANKA_ICAL_URL, {
      headers: { Accept: "text/calendar" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Google holiday feed returned HTTP ${response.status}.`);
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/calendar")) {
      throw new Error("Google holiday feed did not return a text/calendar response.");
    }

    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_FEED_BYTES) {
      throw new Error("Google holiday feed exceeds the allowed size.");
    }

    const text = await response.text();
    return parseGoogleHolidayIcal(text);
  } finally {
    clearTimeout(timeout);
  }
}

export function getGoogleHolidaySyncStartYear(now: Date = new Date()): number {
  const currentYear = Number(
    new Intl.DateTimeFormat("en", {
      timeZone: GOOGLE_HOLIDAY_TIME_ZONE,
      year: "numeric",
    }).format(now)
  );
  return currentYear - 1;
}

export function buildGoogleHolidaySyncRows(
  events: readonly ParsedGoogleHoliday[],
  startYear: number
): GoogleHolidaySyncRow[] {
  const rows = events
    .filter((event) => Number(event.start_date.slice(0, 4)) >= startYear)
    .map((event) => ({
      ...event,
      source_calendar_id: GOOGLE_SRI_LANKA_CALENDAR_ID,
    }));

  if (rows.length === 0) {
    throw new Error("Verified feed contains no holidays in the synchronization year range.");
  }
  return rows;
}

export function canSyncGoogleHolidays(roles: readonly string[]): boolean {
  return roles.includes("batch_owner");
}
