import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function loadTsModule(relPath) {
  const source = fs.readFileSync(path.join(repoRoot, relPath), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "module", transpiled.outputText);
  fn(mod.exports, mod);
  return mod.exports;
}

const holidays = loadTsModule("src/lib/calendar/google-holidays.ts");
const migrationPath = path.join(
  repoRoot,
  "supabase/migrations/030_google_calendar_holidays.sql"
);
const routePath = path.join(
  repoRoot,
  "src/app/api/admin/holidays/google-calendar/sync/route.ts"
);

const fixture = `BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
X-WR-CALNAME:Holidays in Sri Lanka
X-WR-TIMEZONE:UTC
BEGIN:VEVENT
UID:sample-poya-one@google.com
DTSTAMP:20251201T000000Z
DTSTART;VALUE=DATE:20260103
DTEND;VALUE=DATE:20260104
SUMMARY:Sample Full Moon Poya Day
DESCRIPTION:Public holiday
STATUS:CONFIRMED
SEQUENCE:0
END:VEVENT
BEGIN:VEVENT
UID:sample-multiday@google.com
DTSTART;VALUE=DATE:20261021
DTEND;VALUE=DATE:20261024
SUMMARY:Sample Multi-day Observance
DESCRIPTION:Public holiday
END:VEVENT
BEGIN:VEVENT
UID:sample-poya-two@google.com
DTSTART;VALUE=DATE:20270122
DTEND;VALUE=DATE:20270123
SUMMARY:Sample Poya Day
DESCRIPTION:Public holiday
END:VEVENT
BEGIN:VEVENT
UID:sample-cancelled@google.com
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
SUMMARY:Sample Cancelled Holiday
STATUS:CANCELLED
END:VEVENT
END:VCALENDAR
`;

function mockResponse({ ok = true, status = 200, contentType = "text/calendar; charset=utf-8", body = fixture } = {}) {
  return {
    ok,
    status,
    headers: {
      get(name) {
        if (name.toLowerCase() === "content-type") return contentType;
        if (name.toLowerCase() === "content-length") return String(Buffer.byteLength(body));
        return null;
      },
    },
    async text() {
      return body;
    },
  };
}

test("Google source identity is fixed to the verified Sri Lankan public calendar", () => {
  assert.equal(holidays.GOOGLE_SRI_LANKA_CALENDAR_ID, "en.lk#holiday@group.v.calendar.google.com");
  assert.equal(
    holidays.GOOGLE_SRI_LANKA_ICAL_URL,
    "https://calendar.google.com/calendar/ical/en.lk%23holiday%40group.v.calendar.google.com/public/basic.ics"
  );
  assert.equal(holidays.GOOGLE_SRI_LANKA_CALENDAR_NAME, "Holidays in Sri Lanka");
  assert.equal(holidays.canSyncGoogleHolidays(["batch_owner"]), true);
  assert.equal(holidays.canSyncGoogleHolidays(["main_representative"]), false);
  assert.equal(holidays.canSyncGoogleHolidays(["department_representative"]), false);
});

test("parser keeps all-day dates, expanded Poya occurrences, multi-day end semantics, and cancellation status", () => {
  const events = holidays.parseGoogleHolidayIcal(fixture);
  assert.equal(events.length, 4);

  const poyaEvents = events.filter((event) => event.category === "poya");
  assert.equal(poyaEvents.length, 2);
  assert.deepEqual(
    poyaEvents.map((event) => event.start_date),
    ["2026-01-03", "2027-01-22"]
  );

  const multiDay = events.find((event) => event.external_event_id === "sample-multiday@google.com");
  assert.equal(multiDay.start_date, "2026-10-21");
  assert.equal(multiDay.end_date, "2026-10-24");
  assert.deepEqual(
    holidays.getGoogleHolidayDateKeys(multiDay.start_date, multiDay.end_date),
    ["2026-10-21", "2026-10-22", "2026-10-23"]
  );

  const cancelled = events.find((event) => event.external_event_id === "sample-cancelled@google.com");
  assert.equal(cancelled.status, "cancelled");
});

test("parser rejects HTML, another calendar, malformed all-day dates, duplicate UIDs, and recurrence rules", () => {
  assert.throws(() => holidays.parseGoogleHolidayIcal("<html>error</html>"), /iCalendar/i);
  assert.throws(
    () => holidays.parseGoogleHolidayIcal(fixture.replace("Holidays in Sri Lanka", "Other Holidays")),
    /does not verify/i
  );
  assert.throws(
    () =>
      holidays.parseGoogleHolidayIcal(
        fixture.replace("DTSTART;VALUE=DATE:20260103", "DTSTART;TZID=UTC:20260103T000000")
      ),
    /all-day dates/i
  );
  assert.throws(
    () =>
      holidays.parseGoogleHolidayIcal(
        fixture.replace("UID:sample-poya-two@google.com", "UID:sample-poya-one@google.com")
      ),
    /duplicate event UIDs/i
  );
  assert.throws(
    () =>
      holidays.parseGoogleHolidayIcal(
        fixture.replace("SUMMARY:Sample Poya Day", "RRULE:FREQ=YEARLY\nSUMMARY:Sample Poya Day")
      ),
    /unsupported recurrence/i
  );
  assert.throws(
    () => holidays.parseGoogleHolidayIcal(fixture.replace("STATUS:CONFIRMED", "STATUS:INVALID")),
    /invalid event status/i
  );
});

test("fetch validates HTTP status, calendar content type, and returned iCalendar source", async () => {
  const requestedUrls = [];
  const validFetcher = async (url) => {
    requestedUrls.push(url);
    return mockResponse();
  };
  const events = await holidays.fetchVerifiedGoogleHolidayFeed(validFetcher);
  assert.equal(events.length, 4);
  assert.deepEqual(requestedUrls, [holidays.GOOGLE_SRI_LANKA_ICAL_URL]);

  await assert.rejects(
    holidays.fetchVerifiedGoogleHolidayFeed(async () =>
      mockResponse({ ok: false, status: 500, contentType: "text/html" })
    ),
    /HTTP 500/
  );
  await assert.rejects(
    holidays.fetchVerifiedGoogleHolidayFeed(async () =>
      mockResponse({ contentType: "text/html" })
    ),
    /text\/calendar/
  );
  await assert.rejects(
    holidays.fetchVerifiedGoogleHolidayFeed(async () =>
      mockResponse({ body: fixture.replace("Holidays in Sri Lanka", "Other Calendar") })
    ),
    /does not verify/
  );
});

test("synchronization year uses Asia/Colombo and rows retain a stable external source identity", () => {
  assert.equal(
    holidays.getGoogleHolidaySyncStartYear(new Date("2025-12-31T18:29:00.000Z")),
    2024
  );
  assert.equal(
    holidays.getGoogleHolidaySyncStartYear(new Date("2025-12-31T18:30:00.000Z")),
    2025
  );

  const rows = holidays.buildGoogleHolidaySyncRows(
    holidays.parseGoogleHolidayIcal(fixture),
    2026
  );
  assert.equal(rows.length, 4);
  assert.ok(
    rows.every(
      (row) => row.source_calendar_id === holidays.GOOGLE_SRI_LANKA_CALENDAR_ID
    )
  );
});

test("database synchronization is isolated, idempotent, transactional, and soft-cancels removed events", () => {
  const migration = fs.readFileSync(migrationPath, "utf8");
  assert.match(migration, /BEGIN;\s*[\s\S]*CREATE TABLE IF NOT EXISTS public\.google_calendar_holidays/);
  assert.match(
    migration,
    /UNIQUE\s*\(source_calendar_id,\s*external_event_id\)/i
  );
  assert.match(migration, /ON CONFLICT \(source_calendar_id, external_event_id\) DO UPDATE/);
  assert.match(migration, /SET status = 'cancelled'/);
  assert.match(migration, /last_successful_sync_at/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.sync_google_calendar_holidays[\s\S]*TO service_role/);
  assert.doesNotMatch(migration, /DELETE\s+FROM\s+public\.public_holidays/i);
});

test("sync endpoint authorizes before fetching and does not write after a feed failure", () => {
  const route = fs.readFileSync(routePath, "utf8");
  const authorizationIndex = route.indexOf("canSyncGoogleHolidays(ctx.roles)");
  const fetchIndex = route.indexOf("fetchVerifiedGoogleHolidayFeed()");
  const rpcIndex = route.indexOf('admin.rpc("sync_google_calendar_holidays"');
  assert.ok(authorizationIndex >= 0 && authorizationIndex < fetchIndex);
  assert.ok(fetchIndex >= 0 && fetchIndex < rpcIndex);
  assert.match(route, /No holiday data was changed/);
  assert.match(route, /Previously imported holiday data was preserved/);
});

test("calendar source renders imported holidays in every view with a toggle and read-only details", () => {
  const component = fs.readFileSync(
    path.join(repoRoot, "src/components/admin/coordination-calendar.tsx"),
    "utf8"
  );
  assert.match(component, /useState\(true\)/);
  assert.match(component, /aria-pressed=\{showHolidays\}/);
  assert.match(component, /holidaysByDateKey\.get\(key\)/);
  assert.match(component, /cursorDayHolidays\.map/);
  assert.match(component, /agendaEntries\.map/);
  assert.match(component, /Read-only/);
  assert.match(component, /Google Calendar/);
  assert.match(component, /BatchSphere · Google Calendar/);
  assert.match(component, /!curatedHolidayKeys\.has/);
});
