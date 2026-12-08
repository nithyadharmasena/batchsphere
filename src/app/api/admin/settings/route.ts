import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  DEFAULT_SYSTEM_SETTINGS,
  getSystemSettings,
  mergeAndValidateSetting,
} from "@/lib/settings";
import { systemSettingUpdateSchema } from "@/lib/validations/schemas";
import type { Json } from "@/types/supabase";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "settings.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const settings = await getSystemSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    console.error(
      "[admin/settings] Failed to load system settings:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json({ error: "Failed to load system settings." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "settings.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = systemSettingUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { key, value: partialValue } = parsed.data;
  const supabase = await createClient();

  const { data: existingRow, error: readError } = await supabase
    .from("system_settings")
    .select("key, value, updated_at")
    .eq("key", key)
    .maybeSingle();

  if (readError) {
    console.error("[admin/settings] Failed to read setting:", readError.message);
    if (readError.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load setting." }, { status: 500 });
  }

  const baseRaw = existingRow?.value ?? DEFAULT_SYSTEM_SETTINGS[key];
  const baseResolved = mergeAndValidateSetting(key, baseRaw);
  const baseObj = baseResolved.value as unknown as Record<string, unknown>;
  const patchObj = partialValue as Record<string, unknown>;

  let mergedCandidate: Record<string, unknown>;
  if (key === "system_preferences") {
    const baseChannels =
      (baseObj.default_notification_channels as Record<string, unknown> | undefined) ?? {};
    const patchChannels =
      (patchObj.default_notification_channels as Record<string, unknown> | undefined) ?? {};
    mergedCandidate = {
      ...baseObj,
      ...patchObj,
      default_notification_channels: {
        ...baseChannels,
        ...patchChannels,
      },
    };
  } else if (key === "portal_policy" && patchObj.portal_modules) {
    const baseModules =
      (baseObj.portal_modules as Record<string, unknown> | undefined) ?? {};
    const patchModules =
      (patchObj.portal_modules as Record<string, unknown> | undefined) ?? {};
    mergedCandidate = {
      ...baseObj,
      ...patchObj,
      portal_modules: {
        ...baseModules,
        ...patchModules,
      },
    };
  } else {
    mergedCandidate = {
      ...baseObj,
      ...patchObj,
    };
  }

  const validatedMerged = mergeAndValidateSetting(key, mergedCandidate);
  if (!validatedMerged.valid) {
    return NextResponse.json(
      {
        error: "Merged settings validation failed",
        details: validatedMerged.errorDetails,
      },
      { status: 400 }
    );
  }

  if (existingRow) {
    const { data, error } = await supabase
      .from("system_settings")
      .update({
        value: validatedMerged.value as unknown as Json,
        updated_by: ctx.userId,
      })
      .eq("key", key)
      .eq("updated_at", existingRow.updated_at)
      .select("key, value, description, updated_at, updated_by")
      .maybeSingle();

    if (error) {
      console.error("[admin/settings] Failed to update setting:", error.message);
      if (error.code === "42501") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.json({ error: "Failed to update setting." }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json(
        { error: "Settings were modified concurrently. Please reload and try again." },
        { status: 409 }
      );
    }

    try {
      revalidatePath("/", "layout");
      revalidatePath("/portal", "layout");
      revalidatePath("/admin", "layout");
    } catch {
      // Safe no-op outside Next.js static generation store (e.g. isolated unit tests).
    }

    return NextResponse.json({ ok: true, setting: data });
  }

  const { data, error } = await supabase
    .from("system_settings")
    .insert({
      key,
      value: validatedMerged.value as unknown as Json,
      updated_by: ctx.userId,
    })
    .select("key, value, description, updated_at, updated_by")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "Settings were created concurrently. Please reload and try again." },
        { status: 409 }
      );
    }
    console.error("[admin/settings] Failed to insert setting:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to save setting." }, { status: 500 });
  }

  try {
    revalidatePath("/", "layout");
    revalidatePath("/portal", "layout");
    revalidatePath("/admin", "layout");
  } catch {
    // Safe no-op outside Next.js static generation store (e.g. isolated unit tests).
  }

  return NextResponse.json({ ok: true, setting: data });
}
