import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import type { Database } from "@/types/supabase";

const customFieldTypeSchema = z.enum(["text", "number", "date", "boolean", "select"]);

const createCustomFieldSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(
        /^[a-z][a-z0-9_]{1,48}$/,
        "Key must start with a lowercase letter and contain only a-z, 0-9, and _"
      ),
    label: z.string().trim().min(1, "Label is required").max(80, "Label too long"),
    field_type: customFieldTypeSchema.default("text"),
    options: z.array(z.string().trim().min(1).max(100)).max(100).optional().default([]),
    is_searchable: z.boolean().optional().default(true),
    is_visible_to_student: z.boolean().optional().default(true),
    sort_order: z.number().int().min(0).max(10000).optional().default(0),
  })
  .strict();

const updateCustomFieldSchema = z
  .object({
    id: z.string().uuid("Valid custom field ID required"),
    label: z.string().trim().min(1).max(80).optional(),
    field_type: customFieldTypeSchema.optional(),
    options: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    is_searchable: z.boolean().optional(),
    is_visible_to_student: z.boolean().optional(),
    sort_order: z.number().int().min(0).max(10000).optional(),
  })
  .strict();

const deleteCustomFieldSchema = z
  .object({
    id: z.string().uuid("Valid custom field ID required"),
  })
  .strict();

function canReadCustomFields(ctx: NonNullable<Awaited<ReturnType<typeof getAuthContext>>>) {
  return (
    hasPermission(ctx, "students.view") ||
    hasPermission(ctx, "students.edit") ||
    hasPermission(ctx, "students.import_export")
  );
}

function canWriteCustomFields(ctx: NonNullable<Awaited<ReturnType<typeof getAuthContext>>>) {
  return (
    hasPermission(ctx, "students.edit") ||
    hasPermission(ctx, "students.import_export")
  );
}

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!canReadCustomFields(ctx)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_custom_field_definitions")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    console.error("[admin/custom-fields] Failed to load custom fields:", error.message);
    return NextResponse.json(
      { error: "Failed to load custom field definitions." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { customFields: data ?? [] },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!canWriteCustomFields(ctx)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = createCustomFieldSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid custom field payload" },
      { status: 400 }
    );
  }

  const payload = {
    key: parsed.data.key,
    label: parsed.data.label,
    field_type: parsed.data.field_type,
    options: parsed.data.field_type === "select" ? parsed.data.options : [],
    is_searchable: parsed.data.is_searchable,
    is_visible_to_student: parsed.data.is_visible_to_student,
    sort_order: parsed.data.sort_order,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_custom_field_definitions")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/custom-fields] Failed to create custom field:", error.message);
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "A custom field with that key already exists." },
        { status: 409 }
      );
    }
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Failed to create custom field definition." },
      { status: 500 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_CUSTOM_FIELD",
    category: "students",
    entityType: "student_custom_field",
    entityId: data.id,
    newValues: {
      key: data.key,
      label: data.label,
      field_type: data.field_type,
      is_searchable: data.is_searchable,
      is_visible_to_student: data.is_visible_to_student,
    },
  });

  return NextResponse.json({ ok: true, customField: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!canWriteCustomFields(ctx)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = updateCustomFieldSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid custom field update" },
      { status: 400 }
    );
  }

  const { id, ...fields } = parsed.data;
  const supabase = await createClient();

  const { data: existing, error: readErr } = await supabase
    .from("student_custom_field_definitions")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/custom-fields] Failed to read custom field:", readErr.message);
    return NextResponse.json(
      { error: "Failed to load custom field definition." },
      { status: 500 }
    );
  }
  if (!existing) {
    return NextResponse.json({ error: "Custom field not found" }, { status: 404 });
  }

  const updatePayload: Database["public"]["Tables"]["student_custom_field_definitions"]["Update"] = {};
  if (fields.label !== undefined) updatePayload.label = fields.label;
  if (fields.field_type !== undefined) updatePayload.field_type = fields.field_type;
  if (fields.options !== undefined) updatePayload.options = fields.options;
  if (fields.is_searchable !== undefined) updatePayload.is_searchable = fields.is_searchable;
  if (fields.is_visible_to_student !== undefined) {
    updatePayload.is_visible_to_student = fields.is_visible_to_student;
  }
  if (fields.sort_order !== undefined) updatePayload.sort_order = fields.sort_order;

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      { error: "At least one field must be provided to update." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("student_custom_field_definitions")
    .update(updatePayload)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    console.error("[admin/custom-fields] Failed to update custom field:", error.message);
    return NextResponse.json(
      { error: "Failed to update custom field definition." },
      { status: 500 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_CUSTOM_FIELD",
    category: "students",
    entityType: "student_custom_field",
    entityId: id,
    oldValues: {
      label: existing.label,
      field_type: existing.field_type,
      is_searchable: existing.is_searchable,
      is_visible_to_student: existing.is_visible_to_student,
      sort_order: existing.sort_order,
    },
    newValues: updatePayload as Record<string, string | number | boolean | undefined>,
  });

  return NextResponse.json({ ok: true, customField: data });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!canWriteCustomFields(ctx)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const queryId = url.searchParams.get("id");
  let rawBody: unknown = queryId ? { id: queryId } : null;

  if (!rawBody) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  }

  const parsed = deleteCustomFieldSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Valid custom field ID required" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: deleted, error } = await supabase
    .from("student_custom_field_definitions")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, key, label")
    .maybeSingle();

  if (error) {
    console.error("[admin/custom-fields] Failed to delete custom field:", error.message);
    return NextResponse.json(
      { error: "Failed to delete custom field definition." },
      { status: 500 }
    );
  }
  if (!deleted) {
    return NextResponse.json({ error: "Custom field not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_CUSTOM_FIELD",
    category: "students",
    entityType: "student_custom_field",
    entityId: deleted.id,
    oldValues: { key: deleted.key, label: deleted.label },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
