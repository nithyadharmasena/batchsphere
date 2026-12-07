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

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawLimit = Number(searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("students")
    .select("*, department:departments(*)", { count: "exact" })
    .order("registration_number", { ascending: true })
    .range(from, to);

  if (error) {
    console.error("[admin/students] Failed to list students:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to load students." }, { status: 500 });
  }

  return NextResponse.json({
    students: data ?? [],
    pagination: { page, limit, total: count ?? 0 },
  });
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
    verification_status:
      parsed.data.verification_status ??
      (parsed.data.status === "pending_verification" ? "pending" : "verified"),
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
    console.error("[admin/students] Failed to create student:", error.message);
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "A student with that registration number, email, or index already exists." },
        { status: 409 }
      );
    }
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid department selection." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to register student." }, { status: 500 });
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
    console.error("[admin/students] Failed to read student for update:", readErr.message);
    return NextResponse.json({ error: "Failed to load student record." }, { status: 500 });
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
    console.error("[admin/students] Failed to update student:", error.message);
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "A student with that registration number, email, or index already exists." },
        { status: 409 }
      );
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid department selection." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update student." }, { status: 500 });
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
    console.error("[admin/students] Failed to delete student:", error.message);
    return NextResponse.json({ error: "Failed to delete student." }, { status: 500 });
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
