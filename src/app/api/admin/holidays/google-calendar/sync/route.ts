import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/auth/permissions";
import {
  buildGoogleHolidaySyncRows,
  canSyncGoogleHolidays,
  fetchVerifiedGoogleHolidayFeed,
  getGoogleHolidaySyncStartYear,
  GOOGLE_SRI_LANKA_CALENDAR_ID,
  type ParsedGoogleHoliday,
  type GoogleHolidaySyncRow,
} from "@/lib/calendar/google-holidays";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/supabase";

const syncCountsSchema = z
  .object({
    imported: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    syncedAt: z.string().min(1),
  })
  .strict()
  .refine((value) => Number.isFinite(Date.parse(value.syncedAt)), {
    message: "Invalid synchronization timestamp.",
  });

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!canSyncGoogleHolidays(ctx.roles)) {
    return NextResponse.json(
      { error: "Only a Super Admin can synchronize Google Calendar holidays." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`google-holiday-sync:${ctx.userId}:${getClientIp(request)}`, {
    limit: 2,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Holiday synchronization is already being requested.");
  }

  let events: ParsedGoogleHoliday[];
  try {
    events = await fetchVerifiedGoogleHolidayFeed();
  } catch (error) {
    console.error(
      "[admin/google-holiday-sync] Failed to fetch or validate the verified feed:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json(
      {
        error: "The Google holiday feed could not be retrieved or verified. No holiday data was changed.",
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  const startYear = getGoogleHolidaySyncStartYear();
  let syncRows: GoogleHolidaySyncRow[];
  try {
    syncRows = buildGoogleHolidaySyncRows(events, startYear);
  } catch (error) {
    console.error(
      "[admin/google-holiday-sync] Invalid synchronization snapshot:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json(
      { error: "The verified feed did not contain usable holidays. No holiday data was changed." },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error(
      "[admin/google-holiday-sync] Server database configuration error:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json(
      { error: "Holiday synchronization is unavailable because server database configuration is incomplete." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const rpcEvents: Json = syncRows.map((row) => ({
    external_event_id: row.external_event_id,
    title: row.title,
    start_date: row.start_date,
    end_date: row.end_date,
    description: row.description,
    status: row.status,
    category: row.category,
    original_event_metadata: row.original_event_metadata,
  }));
  let rpcResult: Awaited<ReturnType<typeof admin.rpc>>;
  try {
    rpcResult = await admin.rpc("sync_google_calendar_holidays", {
      p_events: rpcEvents,
      p_start_year: startYear,
    });
  } catch (error) {
    console.error(
      "[admin/google-holiday-sync] Database request threw an exception:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json(
      { error: "Holiday synchronization failed. Previously imported holiday data was preserved." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  const { data, error } = rpcResult;
  if (error) {
    console.error("[admin/google-holiday-sync] Database synchronization failed:", error.message);
    return NextResponse.json(
      { error: "Holiday synchronization failed. Previously imported holiday data was preserved." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const counts = syncCountsSchema.safeParse(data);
  if (!counts.success) {
    console.error(
      "[admin/google-holiday-sync] Database returned an invalid sync result:",
      counts.error.message
    );
    return NextResponse.json(
      { error: "Holiday synchronization completed with an invalid result. Contact a Super Admin." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const auditResult = await recordAuditLog({
    actorId: ctx.userId,
    action: "SYNC_GOOGLE_HOLIDAYS",
    category: "calendar",
    entityType: "google_calendar",
    entityId: GOOGLE_SRI_LANKA_CALENDAR_ID,
    newValues: {
      source_calendar_id: GOOGLE_SRI_LANKA_CALENDAR_ID,
      imported: counts.data.imported,
      updated: counts.data.updated,
      unchanged: counts.data.unchanged,
      cancelled: counts.data.cancelled,
      synced_at: counts.data.syncedAt,
    },
  });
  const warning = auditResult.ok
    ? undefined
    : "Synchronization completed, but the audit log could not be recorded.";
  if (!auditResult.ok) {
    console.error("[admin/google-holiday-sync] Audit logging failed:", auditResult.error);
  }

  return NextResponse.json(
    { ok: true, sourceCalendarId: GOOGLE_SRI_LANKA_CALENDAR_ID, ...counts.data, warning },
    { headers: NO_STORE_HEADERS }
  );
}
