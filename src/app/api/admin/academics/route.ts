import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import { adminAcademicsMutationSchema } from "@/lib/validations/schemas";

function mapAcademicsError(
  error: { code?: string; message?: string },
  entityLabel: string
): NextResponse {
  console.error(`[admin/academics] ${entityLabel} error:`, error.message ?? "Unknown error");
  if (error.code === "23505") {
    return NextResponse.json(
      { error: `A ${entityLabel} with that identifier already exists.` },
      { status: 409 }
    );
  }
  if (error.code === "42501") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (error.code === "23503" || error.code === "23514") {
    return NextResponse.json(
      { error: `Invalid ${entityLabel} reference or constraint value.` },
      { status: 400 }
    );
  }
  return NextResponse.json(
    { error: `Failed to save ${entityLabel}.` },
    { status: 500 }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = adminAcademicsMutationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const input = parsed.data;

  if (input.kind === "department") {
    const payload = {
      code: input.code,
      name: input.name,
      capacity: input.capacity,
      hod_name: input.hod_name?.trim() || null,
      description: input.description,
    };

    const { data, error } = await supabase
      .from("departments")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "department");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_DEPARTMENT",
      entityType: "department",
      entityId: data.id,
      newValues: payload,
    });

    return NextResponse.json({ ok: true, data }, { status: 201 });
  }

  if (input.kind === "module") {
    const payload = {
      code: input.code,
      title: input.title,
      credits: input.credits,
      semester_id: input.semester_id || null,
      department_id: input.department_id || null,
      is_core: input.is_core,
      description: input.description,
    };

    const { data, error } = await supabase
      .from("modules")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "module");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_MODULE",
      entityType: "module",
      entityId: data.id,
      newValues: payload,
    });

    return NextResponse.json({ ok: true, data }, { status: 201 });
  }

  const payload = {
    name: input.name,
    start_date: input.start_date,
    end_date: input.end_date,
    is_current: input.is_current,
  };

  const { data, error } = await supabase
    .from("academic_years")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    return mapAcademicsError(error, "academic year");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_ACADEMIC_YEAR",
    entityType: "academic_year",
    entityId: data.id,
    newValues: payload,
  });

  return NextResponse.json({ ok: true, data }, { status: 201 });
}
