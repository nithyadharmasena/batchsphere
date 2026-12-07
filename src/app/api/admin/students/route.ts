import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import {
  adminStudentDeleteSchema,
  adminStudentUpdateSchema,
  studentSchema,
} from "@/lib/validations/schemas";
import type { Database } from "@/types/supabase";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .select("*, department:departments(*)")
    .order("registration_number", { ascending: true });

  if (error) {
    const status = error.code === "42501" ? 403 : 500;
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ students: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = studentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = {
    registration_number: parsed.data.registration_number.toUpperCase(),
    index_number: parsed.data.index_number?.trim() || null,
    full_name: parsed.data.full_name,
    email: parsed.data.email.toLowerCase(),
    phone: parsed.data.phone?.trim() || null,
    personal_email: parsed.data.personal_email?.trim() || null,
    department_id: parsed.data.department_id || null,
    status: parsed.data.status,
    verification_status: parsed.data.verification_status ?? "verified",
    bio: parsed.data.bio,
    address: parsed.data.address?.trim() || null,
    emergency_contact: parsed.data.emergency_contact?.trim() || null,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("students")
    .insert(payload)
    .select("*, department:departments(*)")
    .single();

  if (error) {
    const status =
      error.code === "23505"
        ? 409
        : error.code === "42501"
          ? 403
          : error.code === "23503"
            ? 400
            : 500;
    return NextResponse.json({ error: error.message }, { status });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_STUDENT",
    entityType: "student",
    entityId: data.id,
    newValues: payload,
  });

  return NextResponse.json({ ok: true, student: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminStudentUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { id, ...fields } = parsed.data;
  const admin = createAdminClient();

  const { data: existing, error: readErr } = await admin
    .from("students")
    .select("id, registration_number, full_name, email, phone, department_id, status")
    .eq("id", id)
    .maybeSingle();

  if (readErr) {
    return NextResponse.json({ error: readErr.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const updatePayload: Database["public"]["Tables"]["students"]["Update"] = {};
  if (fields.registration_number !== undefined) {
    updatePayload.registration_number = fields.registration_number.toUpperCase();
  }
  if (fields.index_number !== undefined) {
    updatePayload.index_number = fields.index_number?.trim() || null;
  }
  if (fields.full_name !== undefined) {
    updatePayload.full_name = fields.full_name;
  }
  if (fields.email !== undefined) {
    updatePayload.email = fields.email.toLowerCase();
  }
  if (fields.phone !== undefined) {
    updatePayload.phone = fields.phone?.trim() || null;
  }
  if (fields.personal_email !== undefined) {
    updatePayload.personal_email = fields.personal_email?.trim() || null;
  }
  if (fields.department_id !== undefined) {
    updatePayload.department_id = fields.department_id || null;
  }
  if (fields.status !== undefined) {
    updatePayload.status = fields.status;
  }
  if (fields.bio !== undefined) {
    updatePayload.bio = fields.bio;
  }
  if (fields.address !== undefined) {
    updatePayload.address = fields.address?.trim() || null;
  }
  if (fields.emergency_contact !== undefined) {
    updatePayload.emergency_contact = fields.emergency_contact?.trim() || null;
  }

  const { data, error } = await admin
    .from("students")
    .update(updatePayload)
    .eq("id", id)
    .select("*, department:departments(*)")
    .single();

  if (error) {
    const status = error.code === "23505" ? 409 : error.code === "23503" ? 400 : 500;
    return NextResponse.json({ error: error.message }, { status });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_STUDENT",
    entityType: "student",
    entityId: id,
    oldValues: existing,
    newValues: updatePayload,
  });

  return NextResponse.json({ ok: true, student: data });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminStudentDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: deleted, error } = await admin
    .from("students")
    .delete()
    .eq("id", parsed.data.id)
    .select("id, registration_number, email")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_STUDENT",
    entityType: "student",
    entityId: deleted.id,
    oldValues: deleted,
  });

  return NextResponse.json({ ok: true, id: deleted.id });
}
