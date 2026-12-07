import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";

const saveMappingSchema = z
  .object({
    name: z.string().trim().min(2, "Mapping name must be at least 2 characters").max(100),
    mapping_json: z.record(z.string().max(80)).refine(
      (obj) => Object.keys(obj).length > 0 && Object.keys(obj).length <= 80,
      "Mapping must contain between 1 and 80 column entries"
    ),
    custom_fields_json: z.array(z.string().max(64)).max(50).optional().default([]),
  })
  .strict();

const deleteMappingSchema = z
  .object({
    id: z.string().uuid("Valid mapping ID required"),
  })
  .strict();

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_import_mappings")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("[admin/import-mappings] Failed to load mappings:", error.message);
    return NextResponse.json(
      { error: "Failed to load saved import mappings." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { mappings: data ?? [] },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = saveMappingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid import mapping payload" },
      { status: 400 }
    );
  }

  const { name, mapping_json, custom_fields_json } = parsed.data;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("student_import_mappings")
    .upsert(
      {
        name,
        mapping_json,
        custom_fields_json,
        created_by: ctx.userId,
      },
      { onConflict: "name" }
    )
    .select("*")
    .single();

  if (error) {
    console.error("[admin/import-mappings] Failed to save mapping:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Failed to save import mapping." },
      { status: 500 }
    );
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "SAVE_IMPORT_MAPPING",
    category: "students",
    entityType: "student_import_mapping",
    entityId: data.id,
    newValues: {
      name: data.name,
      column_count: Object.keys(mapping_json).length,
      custom_field_count: custom_fields_json.length,
    },
  });

  return NextResponse.json({ ok: true, mapping: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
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

  const parsed = deleteMappingSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Valid mapping ID required" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: deleted, error } = await supabase
    .from("student_import_mappings")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, name")
    .maybeSingle();

  if (error) {
    console.error("[admin/import-mappings] Failed to delete mapping:", error.message);
    return NextResponse.json(
      { error: "Failed to delete import mapping." },
      { status: 500 }
    );
  }
  if (!deleted) {
    return NextResponse.json({ error: "Import mapping not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_IMPORT_MAPPING",
    category: "students",
    entityType: "student_import_mapping",
    entityId: deleted.id,
    oldValues: { name: deleted.name },
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
