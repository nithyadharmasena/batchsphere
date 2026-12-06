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

const aggregator = loadTsModule("src/lib/calendar/aggregator.ts");

test("Migration 017 extends public.events minimally with explicit grants and preserves 001-016", () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, "supabase/migrations/017_coordination_calendar_extensions.sql"),
    "utf8"
  );
  assert.match(sql, /ALTER TABLE public\.events/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS responsible_rep_id UUID REFERENCES public\.profiles\(id\)/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS attachment_document_id UUID REFERENCES public\.documents\(id\)/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.events TO authenticated;/);
  assert.doesNotMatch(sql, /coordination_reminders/);
  assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)/i);
});

test("Calendar aggregator deduplicates by sourceType:sourceId and omits undated surveys/announcements", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const items = aggregator.aggregateCoordinationCalendarItems({
    now,
    timeZone: "Asia/Colombo",
    events: [
      {
        id: "ev-1",
        title: "Batch Meeting",
        description: "Weekly sync",
        event_type: "meeting",
        location: "Auditorium",
        meeting_url: null,
        start_time: "2026-12-06T18:00:00Z",
        end_time: "2026-12-06T19:00:00Z",
        status: "upcoming",
        responsible_rep_id: "rep-1",
        attachment_document_id: "doc-1",
      },
      {
        id: "ev-1",
        title: "Duplicate Event",
        description: "",
        event_type: "meeting",
        location: null,
        meeting_url: null,
        start_time: "2026-12-06T18:00:00Z",
        end_time: "2026-12-06T19:00:00Z",
        status: "upcoming",
      },
    ],
    surveys: [
      {
        id: "sv-1",
        title: "Lab Feedback",
        description: "",
        status: "active",
        closes_at: "2026-12-07T06:00:00Z",
      },
      {
        id: "sv-undated",
        title: "Draft Survey",
        description: "",
        status: "draft",
        closes_at: null,
      },
    ],
    announcements: [
      {
        id: "an-1",
        title: "Exam Notice",
        content: "Read carefully",
        category: "academic",
        priority: "important",
        expires_at: "2026-12-08T10:00:00Z",
      },
      {
        id: "an-no-expiry",
        title: "General Notice",
        content: "No expiry",
        category: "general",
        priority: "normal",
        expires_at: null,
      },
    ],
  });

  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => i.uid),
    ["event:ev-1", "survey:sv-1", "announcement:an-1"]
  );
  assert.equal(items[0].isDueSoon, true);
  assert.equal(items[1].isDueSoon, true);
  assert.equal(items[2].isDueSoon, false);
});

test("Draft, active, and closed survey deadline behavior and event deadline logic", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const items = aggregator.aggregateCoordinationCalendarItems({
    now,
    timeZone: "Asia/Colombo",
    events: [
      {
        id: "past-meeting",
        title: "Past Meeting",
        description: "",
        event_type: "meeting",
        location: null,
        meeting_url: null,
        start_time: "2026-12-05T10:00:00Z",
        end_time: "2026-12-05T11:00:00Z",
        status: "upcoming",
      },
      {
        id: "past-deadline-active",
        title: "Overdue Report",
        description: "",
        event_type: "deadline",
        location: null,
        meeting_url: null,
        start_time: "2026-12-05T10:00:00Z",
        end_time: "2026-12-05T11:00:00Z",
        status: "upcoming",
      },
      {
        id: "past-deadline-completed",
        title: "Done Report",
        description: "",
        event_type: "deadline",
        location: null,
        meeting_url: null,
        start_time: "2026-12-05T10:00:00Z",
        end_time: "2026-12-05T11:00:00Z",
        status: "completed",
      },
      {
        id: "past-deadline-cancelled",
        title: "Cancelled Report",
        description: "",
        event_type: "deadline",
        location: null,
        meeting_url: null,
        start_time: "2026-12-05T10:00:00Z",
        end_time: "2026-12-05T11:00:00Z",
        status: "cancelled",
      },
    ],
    surveys: [
      {
        id: "sv-draft-past",
        title: "Draft Past Survey",
        description: "",
        status: "draft",
        closes_at: "2026-12-05T10:00:00Z",
      },
      {
        id: "sv-draft-soon",
        title: "Draft Soon Survey",
        description: "",
        status: "draft",
        closes_at: "2026-12-06T18:00:00Z",
      },
      {
        id: "sv-closed",
        title: "Closed Survey",
        description: "",
        status: "closed",
        closes_at: "2026-12-05T10:00:00Z",
      },
      {
        id: "sv-active-overdue",
        title: "Active Past Survey",
        description: "",
        status: "active",
        closes_at: "2026-12-05T10:00:00Z",
      },
      {
        id: "sv-active-soon",
        title: "Active Soon Survey",
        description: "",
        status: "active",
        closes_at: "2026-12-06T18:00:00Z",
      },
    ],
    announcements: [],
  });

  const byUid = new Map(items.map((i) => [i.uid, i]));
  assert.equal(byUid.get("event:past-meeting")?.isOverdue, false);
  assert.equal(byUid.get("event:past-deadline-active")?.isOverdue, true);
  assert.equal(byUid.get("event:past-deadline-completed")?.isOverdue, false);
  assert.equal(byUid.get("event:past-deadline-cancelled")?.isOverdue, false);

  // Draft surveys must never be flagged as overdue or due soon
  assert.equal(byUid.get("survey:sv-draft-past")?.isOverdue, false);
  assert.equal(byUid.get("survey:sv-draft-past")?.isDueSoon, false);
  assert.equal(byUid.get("survey:sv-draft-soon")?.isOverdue, false);
  assert.equal(byUid.get("survey:sv-draft-soon")?.isDueSoon, false);

  // Closed surveys must not be flagged
  assert.equal(byUid.get("survey:sv-closed")?.isOverdue, false);
  assert.equal(byUid.get("survey:sv-closed")?.isDueSoon, false);

  // Active surveys retain deadline behavior
  assert.equal(byUid.get("survey:sv-active-overdue")?.isOverdue, true);
  assert.equal(byUid.get("survey:sv-active-soon")?.isDueSoon, true);
});

test("Batch timezone date keys and round-trip edit conversion preserve stored instant without browser-local shift", () => {
  // 2026-12-06T20:00:00Z is 2026-12-07 01:30 AM in Asia/Colombo (+05:30)
  const storedIso = "2026-12-06T20:00:00.000Z";
  assert.equal(aggregator.getDateKeyInTimeZone(storedIso, "Asia/Colombo"), "2026-12-07");
  assert.equal(aggregator.getDateKeyInTimeZone(storedIso, "UTC"), "2026-12-06");

  const inputVal = aggregator.formatDateTimeInputInTimeZone(storedIso, "Asia/Colombo");
  assert.equal(inputVal, "2026-12-07T01:30");

  const roundTripIso = aggregator.zonedDateTimeInputToIso(inputVal, "Asia/Colombo");
  assert.equal(roundTripIso, storedIso);

  const monthKeys = aggregator.getMonthGridDateKeys("2026-12-07");
  assert.equal(monthKeys.includes("2026-12-07"), true);
});

test("DST boundary handling in America/New_York preserves exact winter (-05:00) and summer (-04:00) offsets", () => {
  // Before DST (EST = UTC-5): 2026-03-07 23:30 EST -> 2026-03-08T04:30:00.000Z
  const estIso = aggregator.zonedDateTimeInputToIso("2026-03-07T23:30", "America/New_York");
  assert.equal(estIso, "2026-03-08T04:30:00.000Z");
  assert.equal(
    aggregator.formatDateTimeInputInTimeZone(estIso, "America/New_York"),
    "2026-03-07T23:30"
  );

  // After spring-forward DST (EDT = UTC-4): 2026-03-08 10:00 EDT -> 2026-03-08T14:00:00.000Z
  const edtIso = aggregator.zonedDateTimeInputToIso("2026-03-08T10:00", "America/New_York");
  assert.equal(edtIso, "2026-03-08T14:00:00.000Z");
  assert.equal(
    aggregator.formatDateTimeInputInTimeZone(edtIso, "America/New_York"),
    "2026-03-08T10:00"
  );
});

test("Representative eligibility uses batch_owner or admin.access, deduplicates multi-role users, and excludes revoked roles", () => {
  const reps = aggregator.extractEligibleRepresentatives([
    {
      profile: { id: "u-owner", full_name: "Owner User", email: "owner@uni.edu" },
      role: { slug: "batch_owner", name: "Batch Owner", role_permissions: [] },
    },
    {
      profile: { id: "u-multi", full_name: "Multi Rep", email: "multi@uni.edu" },
      role: {
        slug: "academic_representative",
        name: "Academic Representative",
        role_permissions: [{ permission: { key: "admin.access" } }],
      },
    },
    {
      profile: { id: "u-multi", full_name: "Multi Rep", email: "multi@uni.edu" },
      role: {
        slug: "event_coordinator",
        name: "Event Coordinator",
        role_permissions: [{ permission: { key: "admin.access" } }],
      },
    },
    {
      profile: { id: "u-revoked", full_name: "Revoked Rep", email: "revoked@uni.edu" },
      role: {
        slug: "custom_helper",
        name: "Custom Helper",
        role_permissions: [{ permission: { key: "events.manage" } }], // lacks admin.access
      },
    },
    {
      profile: { id: "u-student", full_name: "Normal Student", email: "student@uni.edu" },
      role: { slug: "student", name: "Student", role_permissions: [] },
    },
  ]);

  assert.deepEqual(
    reps.map((r) => r.id),
    ["u-multi", "u-owner"]
  );
});

test("Admin calendar page and client enforce admin.access, eligibleRepIds check, and no browser-local grid helpers", () => {
  const pageSrc = fs.readFileSync(
    path.join(repoRoot, "src/app/admin/calendar/page.tsx"),
    "utf8"
  );
  const clientSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/admin/coordination-calendar.tsx"),
    "utf8"
  );

  assert.match(pageSrc, /requirePermission\("admin\.access"\)/);
  assert.match(pageSrc, /role_permissions\(permission:permissions\(key\)\)/);
  assert.match(pageSrc, /extractEligibleRepresentatives/);
  assert.doesNotMatch(pageSrc, /role\.slug === "student"/);
  assert.doesNotMatch(pageSrc, /createAdminClient/);

  assert.match(clientSrc, /eligibleRepIds\.has\(selectedItem\.responsibleRepId\)/);
  assert.match(clientSrc, /!item\.responsibleRepId \|\| !eligibleRepIds\.has\(item\.responsibleRepId\)/);
  assert.doesNotMatch(clientSrc, /\.getHours\(/);
  assert.doesNotMatch(clientSrc, /startOfDay\(/);
});
