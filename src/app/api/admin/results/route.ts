import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import { DEFAULT_GRADING_SCALE, resolveGradeFromMarks } from "@/lib/academics/gpa";
import { getGpaPolicy } from "@/lib/settings";
import { resultPublishSchema, resultUpsertSchema } from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "results.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = resultUpsertSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { student_id, module_id, semester_id, marks } = parsed.data;

  const [{ data: mod, error: modErr }, { data: scaleRow }, gpaPolicy] = await Promise.all([
    supabase.from("modules").select("id, credits").eq("id", module_id).maybeSingle(),
    supabase.from("grading_scales").select("scale_rules").eq("is_default", true).maybeSingle(),
    getGpaPolicy(),
  ]);

  if (modErr) {
    console.error("[admin/results] Failed to load module:", modErr.message);
    return NextResponse.json({ error: "Failed to load selected module." }, { status: 500 });
  }
  if (!mod) {
    return NextResponse.json({ error: "Selected module not found" }, { status: 404 });
  }

  const scale = scaleRow?.scale_rules ?? DEFAULT_GRADING_SCALE;
  const resolved = resolveGradeFromMarks(marks, scale);
  const autoPublish = Boolean(gpaPolicy.auto_publish_results);

  const payload = {
    student_id,
    module_id,
    semester_id,
    marks,
    grade: resolved.grade,
    grade_point: resolved.gradePoint,
    credits: Number(mod.credits),
    is_published: autoPublish,
    published_at: autoPublish ? new Date().toISOString() : null,
    entered_by: ctx.userId,
  };

  const { data, error } = await supabase
    .from("results")
    .upsert(payload, { onConflict: "student_id,module_id,semester_id" })
    .select("*")
    .single();

  if (error) {
    console.error("[admin/results] Failed to upsert result:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json(
        { error: "Invalid student, module, or semester reference." },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Failed to save result." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPSERT_RESULT",
    entityType: "result",
    entityId: data.id,
    newValues: payload,
  });

  return NextResponse.json({ ok: true, data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "results.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = resultPublishSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("results")
    .select("id, is_published, published_at")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/results] Failed to load result:", readErr.message);
    return NextResponse.json({ error: "Failed to load result." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Result not found" }, { status: 404 });
  }

  const nextPublished = parsed.data.is_published;
  const updatePayload = {
    is_published: nextPublished,
    published_at: nextPublished ? new Date().toISOString() : null,
  };

  const { data, error } = await supabase
    .from("results")
    .update(updatePayload)
    .eq("id", parsed.data.id)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/results] Failed to update publish state:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to update result status." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: nextPublished ? "PUBLISH_RESULT" : "UNPUBLISH_RESULT",
    entityType: "result",
    entityId: data.id,
    oldValues: { is_published: existing.is_published, published_at: existing.published_at },
    newValues: updatePayload,
  });

  return NextResponse.json({ ok: true, data });
}
