import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const PROFILE_CHUNK_SIZE = 500;

const broadcastSchema = z
  .object({
    title: z.string().trim().min(1, "Notification title is required").max(200),
    body: z.string().trim().min(1, "Notification message is required").max(2000),
    type: z
      .enum(["info", "success", "warning", "urgent", "academic", "event"])
      .default("info"),
    linkUrl: z
      .string()
      .trim()
      .max(300)
      .refine((v) => v.startsWith("/") && !v.startsWith("//"), "Invalid link URL")
      .optional()
      .default("/portal/notifications"),
  })
  .strict();

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "notifications.send")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rateLimit = checkRateLimit(`notifications-broadcast:${ctx.userId}:${getClientIp(request)}`, {
    limit: 5,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(
      rateLimit,
      "Too many broadcast notifications sent. Please wait a minute before sending another."
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = broadcastSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid notification payload" },
      { status: 400 }
    );
  }

  const { title, body, type, linkUrl } = parsed.data;
  const admin = createAdminClient();
  let sentCount = 0;

  for (let from = 0; ; from += PROFILE_CHUNK_SIZE) {
    const { data: profiles, error: profilesError } = await admin
      .from("profiles")
      .select("id")
      .order("id", { ascending: true })
      .range(from, from + PROFILE_CHUNK_SIZE - 1);

    if (profilesError) {
      console.error("[notifications/broadcast] Failed to load recipients:", profilesError.message);
      return NextResponse.json(
        { error: "Failed to load notification recipients." },
        { status: 500 }
      );
    }

    const batch = profiles ?? [];
    if (batch.length === 0) {
      break;
    }

    const rows = batch.map((p) => ({
      recipient_id: p.id,
      title,
      body,
      type,
      link_url: linkUrl,
    }));

    const { error: insertError } = await admin.from("notifications").insert(rows);
    if (insertError) {
      console.error("[notifications/broadcast] Failed to insert notifications:", insertError.message);
      return NextResponse.json(
        { error: "Failed to deliver broadcast notifications." },
        { status: 500 }
      );
    }

    sentCount += rows.length;
    if (batch.length < PROFILE_CHUNK_SIZE) {
      break;
    }
  }

  if (sentCount === 0) {
    return NextResponse.json(
      { error: "No registered user profiles to notify." },
      { status: 400 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "BROADCAST_NOTIFICATION",
    entityType: "notification",
    newValues: {
      title,
      type,
      recipient_count: sentCount,
    },
  });

  return NextResponse.json({ ok: true, sentCount });
}
