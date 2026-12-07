import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const adminProfileUpdateSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, "Display name must be at least 2 characters.")
      .max(120, "Display name must be 120 characters or fewer."),
    theme_preference: z.enum(["light", "dark", "system"]).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasPermission(ctx, "admin.access")) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-profile:get:${ctx.userId}:${getClientIp(request)}`,
    { limit: 60, windowMs: 60_000 }
  );
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const supabase = await createClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, avatar_url, theme_preference, notification_preferences, created_at, updated_at"
    )
    .eq("id", ctx.userId)
    .maybeSingle();

  if (error) {
    console.error("[api/admin/profile] Failed to load profile:", error.message);
    return NextResponse.json(
      { error: "Failed to load admin profile." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!profile) {
    return NextResponse.json(
      { error: "Profile not found." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, profile },
    { status: 200, headers: NO_STORE_HEADERS }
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
  if (!hasPermission(ctx, "admin.access")) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rl = checkRateLimit(
    `admin-profile:patch:${ctx.userId}:${getClientIp(request)}`,
    { limit: 20, windowMs: 60_000 }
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

  const parsed = adminProfileUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("profiles")
    .select("id, full_name, theme_preference")
    .eq("id", ctx.userId)
    .maybeSingle();

  if (readError) {
    console.error("[api/admin/profile] Failed to read profile:", readError.message);
    return NextResponse.json(
      { error: "Failed to load admin profile." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!existing) {
    return NextResponse.json(
      { error: "Profile not found." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const updatePayload: {
    full_name: string;
    theme_preference?: "light" | "dark" | "system";
  } = {
    full_name: parsed.data.full_name,
  };
  if (parsed.data.theme_preference !== undefined) {
    updatePayload.theme_preference = parsed.data.theme_preference;
  }

  const { data: updated, error: updateError } = await supabase
    .from("profiles")
    .update(updatePayload)
    .eq("id", ctx.userId)
    .select(
      "id, email, full_name, avatar_url, theme_preference, notification_preferences, created_at, updated_at"
    )
    .single();

  if (updateError) {
    console.error("[api/admin/profile] Failed to update profile:", updateError.message);
    return NextResponse.json(
      { error: "Failed to update admin profile." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "UPDATE_ADMIN_PROFILE",
    category: "auth_admin",
    status: "success",
    entityType: "profile",
    entityId: ctx.userId,
    oldValues: {
      full_name: existing.full_name,
      theme_preference: existing.theme_preference,
    },
    newValues: {
      full_name: updated.full_name,
      theme_preference: updated.theme_preference,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json(
    { ok: true, profile: updated },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
