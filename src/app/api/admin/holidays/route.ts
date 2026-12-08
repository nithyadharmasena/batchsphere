import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission, type AuthContext } from "@/lib/auth/permissions";
import { getPortalActor } from "@/lib/auth/portal-auth";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import {
  getBuiltInSriLankaHolidays,
  isValidIsoCalendarDate,
  makeHolidayLookupKey,
  mergeHolidaysWithBuiltIn,
  SUPPORTED_OFFICIAL_HOLIDAY_YEARS,
  validateHolidayImportPayload,
  type ValidatedHolidayInput,
} from "@/lib/calendar/sri-lanka-holidays";
import type { HolidayCategory, PublicHoliday } from "@/types/database";
import type { Database, Json } from "@/types/supabase";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const holidayCategorySchema = z.enum(["poya", "public", "bank", "mercantile", "special"]);

const syncYearSchema = z
  .object({
    action: z.literal("sync_year"),
    year: z.number().int().min(2000).max(2100).optional(),
    holidays: z.unknown().optional(),
    overwrite: z.boolean().optional(),
  })
  .strict();

const createHolidaySchema = z
  .object({
    action: z.literal("create"),
    holiday_date: z
      .string()
      .trim()
      .refine(isValidIsoCalendarDate, "Valid YYYY-MM-DD calendar date is required."),
    name_en: z.string().trim().min(2, "English holiday name is required.").max(160),
    name_si: z.string().trim().max(200).nullable().optional(),
    name_ta: z.string().trim().max(200).nullable().optional(),
    category: holidayCategorySchema.optional(),
    is_poya: z.boolean().optional(),
    is_enabled: z.boolean().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const patchHolidaySchema = z
  .object({
    id: z.string().trim().min(1, "Holiday ID is required."),
    holiday_date: z
      .string()
      .trim()
      .refine(isValidIsoCalendarDate, "Valid YYYY-MM-DD calendar date is required.")
      .optional(),
    name_en: z.string().trim().min(2).max(160).optional(),
    name_si: z.string().trim().max(200).nullable().optional(),
    name_ta: z.string().trim().max(200).nullable().optional(),
    category: holidayCategorySchema.optional(),
    is_poya: z.boolean().optional(),
    is_enabled: z.boolean().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const deleteHolidaySchema = z
  .object({
    id: z.string().uuid("Valid database holiday UUID is required to delete a custom holiday."),
  })
  .strict();

function canManageHolidaysPermission(ctx: AuthContext | null): boolean {
  return Boolean(
    ctx && (hasPermission(ctx, "events.manage") || hasPermission(ctx, "settings.manage"))
  );
}

function isMissingHolidaysTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("public_holidays") &&
      (msg.includes("does not exist") || msg.includes("schema cache"))
  );
}

async function getCurrentUserContext(): Promise<{
  userId: string;
  isAdminOrRep: boolean;
  authCtx: AuthContext | null;
} | null> {
  const authCtx = await getAuthContext();
  if (authCtx) {
    return {
      userId: authCtx.userId,
      isAdminOrRep: authCtx.isAdminOrRep || hasPermission(authCtx, "admin.access"),
      authCtx,
    };
  }

  const portalActor = await getPortalActor();
  if (portalActor) {
    return {
      userId: portalActor.userId,
      isAdminOrRep: portalActor.isAdminOrRep,
      authCtx: null,
    };
  }

  return null;
}

export async function GET(request: Request) {
  const userCtx = await getCurrentUserContext();
  if (!userCtx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-holidays:get:${userCtx.userId}:${getClientIp(request)}`,
    { limit: 60, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const url = new URL(request.url);
  const yearParam = url.searchParams.get("year")?.trim() ?? "";
  let filterYears: number[] | undefined;

  if (yearParam) {
    const parsedYear = Number(yearParam);
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      return NextResponse.json(
        { error: "Invalid year parameter. Provide a valid 4-digit year (2000–2100)." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    filterYears = [parsedYear];
  }

  const supabase = await createClient();
  let query = supabase
    .from("public_holidays")
    .select("*")
    .order("holiday_date", { ascending: true });

  if (filterYears && filterYears.length === 1) {
    query = query.eq("year", filterYears[0]);
  }

  const { data: dbRows, error } = await query;

  if (error && !isMissingHolidaysTableError(error)) {
    console.error("[admin/holidays] Failed to fetch holidays:", error.message);
    return NextResponse.json(
      { error: "Failed to load public holidays." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const merged = mergeHolidaysWithBuiltIn(
    (error ? [] : dbRows ?? []) as PublicHoliday[],
    filterYears,
    { onlyEnabled: !userCtx.isAdminOrRep }
  );

  return NextResponse.json(
    {
      ok: true,
      holidays: merged,
      dbSyncedCount: error ? 0 : (dbRows ?? []).length,
      usingFallbackOnly: Boolean(error) || (dbRows ?? []).length === 0,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!canManageHolidaysPermission(ctx)) {
    return NextResponse.json(
      { error: "Forbidden: events.manage or settings.manage permission is required." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-holidays:post:${ctx.userId}:${getClientIp(request)}`,
    { limit: 30, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action =
    rawBody && typeof rawBody === "object" && "action" in rawBody
      ? (rawBody as { action?: unknown }).action
      : undefined;

  if (action === "sync_year") {
    const parsed = syncYearSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const overwrite = Boolean(parsed.data.overwrite);
    let itemsToSync: ValidatedHolidayInput[] = [];
    let syncSourceLabel = "official_sl_gazette";
    let targetYearLabel: number | string = parsed.data.year ?? "custom";

    if (parsed.data.holidays !== undefined) {
      const validated = validateHolidayImportPayload(parsed.data.holidays);
      if (!validated.ok) {
        return NextResponse.json(
          { error: "Invalid holiday import payload", details: validated.errors },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      itemsToSync =
        parsed.data.year !== undefined
          ? validated.items.filter((h) => h.year === parsed.data.year)
          : validated.items;
      if (itemsToSync.length === 0) {
        return NextResponse.json(
          { error: "No holiday entries matched the requested year." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      syncSourceLabel = "custom_json_import";
    } else {
      const requestedYear = parsed.data.year;
      if (
        requestedYear === undefined ||
        !(SUPPORTED_OFFICIAL_HOLIDAY_YEARS as readonly number[]).includes(requestedYear)
      ) {
        return NextResponse.json(
          {
            error: `Official Gazette sync requires year to be one of ${SUPPORTED_OFFICIAL_HOLIDAY_YEARS.join(", ")}, or provide a custom holidays JSON array.`,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      targetYearLabel = requestedYear;
      itemsToSync = getBuiltInSriLankaHolidays([requestedYear]).map((h) => ({
        holiday_date: h.holiday_date,
        year: h.year,
        name_en: h.name_en,
        name_si: h.name_si,
        name_ta: h.name_ta,
        category: h.category,
        is_poya: h.is_poya,
        is_enabled: h.is_enabled,
        source: h.source,
        notes: h.notes,
      }));
    }

    const supabase = await createClient();
    const targetDates = Array.from(new Set(itemsToSync.map((h) => h.holiday_date)));

    // Fetch existing rows so admin `is_enabled` overrides are preserved unless `overwrite: true`.
    const existingEnabledByKey = new Map<string, boolean>();
    if (!overwrite && targetDates.length > 0) {
      const { data: existingRows, error: existingErr } = await supabase
        .from("public_holidays")
        .select("holiday_date, name_en, is_enabled")
        .in("holiday_date", targetDates);

      if (existingErr) {
        if (isMissingHolidaysTableError(existingErr)) {
          return NextResponse.json(
            {
              error:
                "Database migration 028 (public_holidays table) has not been applied yet. Built-in Sri Lankan holidays remain active automatically.",
            },
            { status: 503, headers: NO_STORE_HEADERS }
          );
        }
        console.error("[admin/holidays] Failed reading existing holidays:", existingErr.message);
        return NextResponse.json(
          { error: "Failed to check existing holidays before sync." },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      for (const row of existingRows ?? []) {
        existingEnabledByKey.set(
          makeHolidayLookupKey(row.holiday_date, row.name_en),
          row.is_enabled
        );
      }
    }

    const upsertRows: Database["public"]["Tables"]["public_holidays"]["Insert"][] =
      itemsToSync.map((item) => {
        const key = makeHolidayLookupKey(item.holiday_date, item.name_en);
        const preservedEnabled =
          !overwrite && existingEnabledByKey.has(key)
            ? existingEnabledByKey.get(key)!
            : item.is_enabled;

        return {
          holiday_date: item.holiday_date,
          year: item.year,
          name_en: item.name_en,
          name_si: item.name_si,
          name_ta: item.name_ta,
          category: item.category,
          is_poya: item.is_poya,
          is_enabled: preservedEnabled,
          source: item.source,
          notes: item.notes,
          created_by: ctx.userId,
        };
      });

    const { data: syncedRows, error: upsertErr } = await supabase
      .from("public_holidays")
      .upsert(upsertRows, { onConflict: "holiday_date,name_en" })
      .select("*");

    if (upsertErr) {
      if (isMissingHolidaysTableError(upsertErr)) {
        return NextResponse.json(
          {
            error:
              "Database migration 028 (public_holidays table) has not been applied yet. Built-in Sri Lankan holidays remain active automatically.",
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      console.error("[admin/holidays] Failed to sync holidays:", upsertErr.message);
      if (upsertErr.code === "42501") {
        return NextResponse.json(
          { error: "Forbidden" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Failed to sync Sri Lankan public holidays." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "SYNC_PUBLIC_HOLIDAYS",
      category: "events",
      entityType: "public_holiday",
      newValues: {
        year: targetYearLabel,
        synced_count: (syncedRows ?? upsertRows).length,
        overwrite,
        source: syncSourceLabel,
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      {
        ok: true,
        syncedCount: (syncedRows ?? upsertRows).length,
        holidays: syncedRows ?? [],
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (action === "create") {
    const parsed = createHolidaySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const derivedYear = Number(parsed.data.holiday_date.slice(0, 4));
    const isPoya =
      parsed.data.is_poya !== undefined
        ? parsed.data.is_poya
        : parsed.data.category === "poya";
    const category: HolidayCategory =
      parsed.data.category ?? (isPoya ? "poya" : "special");

    const insertPayload: Database["public"]["Tables"]["public_holidays"]["Insert"] = {
      holiday_date: parsed.data.holiday_date,
      year: derivedYear,
      name_en: parsed.data.name_en,
      name_si: parsed.data.name_si || null,
      name_ta: parsed.data.name_ta || null,
      category,
      is_poya: isPoya,
      is_enabled: parsed.data.is_enabled ?? true,
      source: "admin_custom",
      notes: parsed.data.notes || null,
      created_by: ctx.userId,
    };

    const supabase = await createClient();
    const { data: created, error } = await supabase
      .from("public_holidays")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error) {
      if (isMissingHolidaysTableError(error)) {
        return NextResponse.json(
          {
            error:
              "Database migration 028 (public_holidays table) has not been applied yet.",
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      console.error("[admin/holidays] Failed to create holiday:", error.message);
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "A holiday with this date and English name already exists." },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
      if (error.code === "42501") {
        return NextResponse.json(
          { error: "Forbidden" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Failed to create custom holiday." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_PUBLIC_HOLIDAY",
      category: "events",
      entityType: "public_holiday",
      entityId: created.id,
      newValues: insertPayload as Record<string, Json | undefined>,
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      { ok: true, holiday: created },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { error: 'Unsupported action. Expected "sync_year" or "create".' },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!canManageHolidaysPermission(ctx)) {
    return NextResponse.json(
      { error: "Forbidden: events.manage or settings.manage permission is required." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-holidays:patch:${ctx.userId}:${getClientIp(request)}`,
    { limit: 40, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = patchHolidaySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await createClient();

  // Support toggling/editing a built-in holiday directly by upserting its override row into DB
  if (parsed.data.id.startsWith("builtin:")) {
    const builtIn = getBuiltInSriLankaHolidays().find((h) => h.id === parsed.data.id);
    if (!builtIn) {
      return NextResponse.json(
        { error: "Built-in holiday entry not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const nextDate = parsed.data.holiday_date ?? builtIn.holiday_date;
    const nextCategory = parsed.data.category ?? builtIn.category;
    const nextIsPoya =
      parsed.data.is_poya !== undefined
        ? parsed.data.is_poya
        : parsed.data.category !== undefined
          ? parsed.data.category === "poya"
          : builtIn.is_poya;

    const upsertRow: Database["public"]["Tables"]["public_holidays"]["Insert"] = {
      holiday_date: nextDate,
      year: Number(nextDate.slice(0, 4)),
      name_en: parsed.data.name_en ?? builtIn.name_en,
      name_si: parsed.data.name_si !== undefined ? parsed.data.name_si || null : builtIn.name_si,
      name_ta: parsed.data.name_ta !== undefined ? parsed.data.name_ta || null : builtIn.name_ta,
      category: nextCategory,
      is_poya: nextIsPoya,
      is_enabled:
        parsed.data.is_enabled !== undefined ? parsed.data.is_enabled : builtIn.is_enabled,
      source: builtIn.source,
      notes: parsed.data.notes !== undefined ? parsed.data.notes || null : builtIn.notes,
      created_by: ctx.userId,
    };

    const { data: upserted, error: upsertErr } = await supabase
      .from("public_holidays")
      .upsert(upsertRow, { onConflict: "holiday_date,name_en" })
      .select("*")
      .single();

    if (upsertErr) {
      if (isMissingHolidaysTableError(upsertErr)) {
        return NextResponse.json(
          {
            error:
              "Database migration 028 (public_holidays table) has not been applied yet.",
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      console.error("[admin/holidays] Failed to upsert built-in holiday override:", upsertErr.message);
      return NextResponse.json(
        { error: "Failed to save holiday changes." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_PUBLIC_HOLIDAY",
      category: "events",
      entityType: "public_holiday",
      entityId: upserted.id,
      oldValues: {
        holiday_date: builtIn.holiday_date,
        name_en: builtIn.name_en,
        is_enabled: builtIn.is_enabled,
      },
      newValues: upsertRow as Record<string, Json | undefined>,
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      { ok: true, holiday: upserted },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (!z.string().uuid().safeParse(parsed.data.id).success) {
    return NextResponse.json(
      { error: "Valid holiday UUID is required." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: existing, error: readErr } = await supabase
    .from("public_holidays")
    .select("*")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/holidays] Failed to read holiday:", readErr.message);
    return NextResponse.json(
      { error: "Failed to load holiday." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!existing) {
    return NextResponse.json(
      { error: "Holiday not found." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const updateFields: Database["public"]["Tables"]["public_holidays"]["Update"] = {};
  if (parsed.data.holiday_date !== undefined) {
    updateFields.holiday_date = parsed.data.holiday_date;
    updateFields.year = Number(parsed.data.holiday_date.slice(0, 4));
  }
  if (parsed.data.name_en !== undefined) {
    updateFields.name_en = parsed.data.name_en;
  }
  if (parsed.data.name_si !== undefined) {
    updateFields.name_si = parsed.data.name_si || null;
  }
  if (parsed.data.name_ta !== undefined) {
    updateFields.name_ta = parsed.data.name_ta || null;
  }
  if (parsed.data.category !== undefined) {
    updateFields.category = parsed.data.category;
    if (parsed.data.is_poya === undefined && parsed.data.category === "poya") {
      updateFields.is_poya = true;
    }
  }
  if (parsed.data.is_poya !== undefined) {
    updateFields.is_poya = parsed.data.is_poya;
  }
  if (parsed.data.is_enabled !== undefined) {
    updateFields.is_enabled = parsed.data.is_enabled;
  }
  if (parsed.data.notes !== undefined) {
    updateFields.notes = parsed.data.notes || null;
  }

  if (Object.keys(updateFields).length === 0) {
    return NextResponse.json(
      { ok: true, holiday: existing },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const { data: updated, error: updateErr } = await supabase
    .from("public_holidays")
    .update(updateFields)
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (updateErr) {
    console.error("[admin/holidays] Failed to update holiday:", updateErr.message);
    if (updateErr.code === "23505") {
      return NextResponse.json(
        { error: "Another holiday with this date and English name already exists." },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    if (updateErr.code === "42501") {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Failed to update holiday." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const oldValues: Record<string, Json | undefined> = {};
  for (const key of Object.keys(updateFields)) {
    const val = existing[key as keyof typeof existing];
    oldValues[key] = (val === undefined ? null : val) as Json;
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_PUBLIC_HOLIDAY",
    category: "events",
    entityType: "public_holiday",
    entityId: updated.id,
    oldValues,
    newValues: updateFields as Record<string, Json | undefined>,
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json(
    { ok: true, holiday: updated },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!canManageHolidaysPermission(ctx)) {
    return NextResponse.json(
      { error: "Forbidden: events.manage or settings.manage permission is required." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-holidays:delete:${ctx.userId}:${getClientIp(request)}`,
    { limit: 30, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const url = new URL(request.url);
  let rawBody: unknown = { id: url.searchParams.get("id") ?? "" };
  const contentLength = request.headers.get("content-length");
  if ((contentLength && Number(contentLength) > 0) || !url.searchParams.get("id")) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (
    rawBody &&
    typeof rawBody === "object" &&
    "id" in rawBody &&
    typeof (rawBody as { id?: unknown }).id === "string" &&
    ((rawBody as { id: string }).id).startsWith("builtin:")
  ) {
    return NextResponse.json(
      {
        error:
          "Official Gazette holidays cannot be permanently deleted; toggle 'Enabled' off to hide them from the calendar.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = deleteHolidaySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("public_holidays")
    .select("id, holiday_date, name_en, category, source")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/holidays] Failed to read holiday for delete:", readErr.message);
    return NextResponse.json(
      { error: "Failed to load holiday." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!existing) {
    return NextResponse.json(
      { error: "Holiday not found." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { error: delErr } = await supabase
    .from("public_holidays")
    .delete()
    .eq("id", parsed.data.id);

  if (delErr) {
    console.error("[admin/holidays] Failed to delete holiday:", delErr.message);
    if (delErr.code === "42501") {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Failed to delete holiday." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_PUBLIC_HOLIDAY",
    category: "events",
    entityType: "public_holiday",
    entityId: existing.id,
    oldValues: {
      holiday_date: existing.holiday_date,
      name_en: existing.name_en,
      category: existing.category,
      source: existing.source,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json(
    { ok: true, id: existing.id },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
