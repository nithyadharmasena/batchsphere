import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import {
  adminAnnouncementDeleteSchema,
  announcementSchema,
} from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "announcements.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = announcementSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = {
    title: parsed.data.title,
    content: parsed.data.content,
    category: parsed.data.category,
    priority: parsed.data.priority,
    is_pinned: parsed.data.is_pinned,
    target_department_id: parsed.data.target_department_id || null,
    author_id: ctx.userId,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("announcements")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/announcements] Failed to create announcement:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid target department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to create announcement." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_ANNOUNCEMENT",
    entityType: "announcement",
    entityId: data.id,
    newValues: payload,
  });

  return NextResponse.json({ ok: true, data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "announcements.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  let rawBody: unknown = { id: url.searchParams.get("id") ?? "" };
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > 0) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  } else if (!url.searchParams.get("id")) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Announcement ID is required" }, { status: 400 });
    }
  }

  const parsed = adminAnnouncementDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: deleted, error } = await supabase
    .from("announcements")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, title, priority")
    .maybeSingle();

  if (error) {
    console.error("[admin/announcements] Failed to delete announcement:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to delete announcement." }, { status: 500 });
  }

  if (!deleted) {
    return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_ANNOUNCEMENT",
    entityType: "announcement",
    entityId: deleted.id,
    oldValues: { title: deleted.title, priority: deleted.priority },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
