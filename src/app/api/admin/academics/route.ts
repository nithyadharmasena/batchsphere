import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import {
  canAccessDepartmentResource,
  enforceDepartmentScope,
} from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { adminAcademicsMutationSchema } from "@/lib/validations/schemas";
import type { Database, Json } from "@/types/supabase";

type TableUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const DEPT_REP_GLOBAL_DENIED_MSG =
  "Department Representatives cannot manage global departments or academic years.";

const departmentPatchSchema = z
  .object({
    kind: z.literal("department"),
    id: z.string().uuid("Valid department ID is required"),
    code: z.string().trim().min(2).max(16).toUpperCase().optional(),
    name: z.string().trim().min(3).max(120).optional(),
    capacity: z.coerce.number().int().min(0).max(100000).optional(),
    hod_name: z.string().trim().max(160).optional().nullable(),
    description: z.string().max(2000).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

const modulePatchSchema = z
  .object({
    kind: z.literal("module"),
    id: z.string().uuid("Valid module ID is required"),
    code: z.string().trim().min(2).max(20).toUpperCase().optional(),
    title: z.string().trim().min(3).max(200).optional(),
    credits: z.coerce.number().positive().max(30).optional(),
    semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    is_core: z.boolean().optional(),
    description: z.string().max(2000).optional(),
  })
  .strict();

const academicYearPatchSchema = z
  .object({
    kind: z.literal("academic_year"),
    id: z.string().uuid("Valid academic year ID is required"),
    name: z.string().trim().min(3, "Academic year name is required").max(60).optional(),
    start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD")
      .optional(),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD")
      .optional(),
    is_current: z.boolean().optional(),
  })
  .strict();

const adminAcademicsPatchSchema = z
  .discriminatedUnion("kind", [
    departmentPatchSchema,
    modulePatchSchema,
    academicYearPatchSchema,
  ])
  .superRefine((data, ctx) => {
    const hasChanges = Object.entries(data).some(
      ([key, value]) => key !== "kind" && key !== "id" && value !== undefined
    );
    if (!hasChanges) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one field to update must be provided",
      });
    }
    if (
      data.kind === "academic_year" &&
      data.start_date &&
      data.end_date &&
      data.end_date < data.start_date
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

const adminAcademicsDeleteSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("department"),
      id: z.string().uuid("Valid department ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("module"),
      id: z.string().uuid("Valid module ID is required"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("academic_year"),
      id: z.string().uuid("Valid academic year ID is required"),
    })
    .strict(),
]);

function jsonResponse(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function mapAcademicsError(
  error: { code?: string; message?: string },
  entityLabel: string,
  verb: "save" | "update" | "delete" = "save"
): NextResponse {
  console.error(
    `[admin/academics] ${verb} ${entityLabel} error:`,
    error.code ?? "UNKNOWN",
    error.message ?? "Unknown error"
  );
  if (error.code === "23505") {
    return jsonResponse(
      { error: `A ${entityLabel} with that identifier already exists.` },
      409
    );
  }
  if (error.code === "42501") {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  if (error.code === "23503" && verb === "delete") {
    return jsonResponse(
      { error: `Cannot delete ${entityLabel} because other records reference it.` },
      409
    );
  }
  if (error.code === "23503" || error.code === "23514" || error.code === "22P02") {
    return jsonResponse(
      { error: `Invalid ${entityLabel} reference or constraint value.` },
      400
    );
  }
  if (error.code === "PGRST116") {
    return jsonResponse({ error: `${entityLabel} not found.` }, 404);
  }
  return jsonResponse({ error: `Failed to ${verb} ${entityLabel}.` }, 500);
}

async function hasAnyReference(
  check: PromiseLike<{ data: { id: string }[] | null; error: { message: string } | null }>
): Promise<{ ok: true; referenced: boolean } | { ok: false; message: string }> {
  const { data, error } = await check;
  if (error) {
    return { ok: false, message: error.message };
  }
  return { ok: true, referenced: (data?.length ?? 0) > 0 };
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS });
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

  const parsed = adminAcademicsMutationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const input = parsed.data;

  if (
    ctx.isDepartmentScoped &&
    (input.kind === "department" || input.kind === "academic_year")
  ) {
    await recordAuditLog({
      actorId: ctx.userId,
      action:
        input.kind === "department"
          ? "CREATE_DEPARTMENT_DENIED"
          : "CREATE_ACADEMIC_YEAR_DENIED",
      category: "academics",
      status: "denied",
      entityType: input.kind,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();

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
      return mapAcademicsError(error, "department", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: data.id,
      newValues: payload,
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.kind === "module") {
    const scope = enforceDepartmentScope(ctx, input.department_id);
    if (!scope.ok) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "CREATE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        metadata: { requested_department_id: input.department_id ?? null },
      });
      return jsonResponse({ error: scope.error }, scope.status);
    }

    const payload = {
      code: input.code,
      title: input.title,
      credits: input.credits,
      semester_id: input.semester_id || null,
      department_id: scope.departmentId,
      is_core: input.is_core,
      description: input.description,
    };

    const { data, error } = await supabase
      .from("modules")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "module", "save");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "CREATE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: data.id,
      newValues: payload,
    });

    return jsonResponse({ ok: true, data }, 201);
  }

  if (input.is_current) {
    const { error: clearErr } = await supabase
      .from("academic_years")
      .update({ is_current: false })
      .eq("is_current", true);

    if (clearErr) {
      return mapAcademicsError(clearErr, "academic year", "save");
    }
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
    return mapAcademicsError(error, "academic year", "save");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "CREATE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: data.id,
    newValues: payload,
  });

  return jsonResponse({ ok: true, data }, 201);
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return jsonResponse({ error: "Authentication required" }, 401);
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const parsed = adminAcademicsPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      { error: "Validation failed", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;

  if (
    ctx.isDepartmentScoped &&
    (input.kind === "department" || input.kind === "academic_year")
  ) {
    await recordAuditLog({
      actorId: ctx.userId,
      action:
        input.kind === "department"
          ? "UPDATE_DEPARTMENT_DENIED"
          : "UPDATE_ACADEMIC_YEAR_DENIED",
      category: "academics",
      status: "denied",
      entityType: input.kind,
      entityId: input.id,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();

  if (input.kind === "department") {
    const { data: existing, error: fetchErr } = await supabase
      .from("departments")
      .select("id, code, name, capacity, hod_name, description, is_active")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "department", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Department not found." }, 404);
    }

    const updatePayload: TableUpdate<"departments"> = {};
    if (input.code !== undefined) updatePayload.code = input.code;
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.capacity !== undefined) updatePayload.capacity = input.capacity;
    if (input.hod_name !== undefined) {
      updatePayload.hod_name = input.hod_name?.trim() || null;
    }
    if (input.description !== undefined) updatePayload.description = input.description;
    if (input.is_active !== undefined) updatePayload.is_active = input.is_active;

    const { data, error } = await supabase
      .from("departments")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "department", "update");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: data.id,
      oldValues: existing as unknown as Record<string, Json>,
      newValues: updatePayload as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  if (input.kind === "module") {
    if (ctx.isDepartmentScoped && !ctx.assignedDepartmentId) {
      const missingScope = enforceDepartmentScope(ctx, null);
      if (!missingScope.ok) {
        return jsonResponse({ error: missingScope.error }, missingScope.status);
      }
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("modules")
      .select("id, code, title, credits, semester_id, department_id, is_core, description")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "module", "update");
    }
    if (!existing) {
      return jsonResponse({ error: "Module not found." }, 404);
    }

    if (!canAccessDepartmentResource(ctx, existing.department_id)) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "UPDATE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        entityId: input.id,
        metadata: { existing_department_id: existing.department_id },
      });
      return jsonResponse(
        { error: "Department Representatives cannot target or modify another department." },
        403
      );
    }

    const updatePayload: TableUpdate<"modules"> = {};
    if (input.code !== undefined) updatePayload.code = input.code;
    if (input.title !== undefined) updatePayload.title = input.title;
    if (input.credits !== undefined) updatePayload.credits = input.credits;
    if (input.semester_id !== undefined) {
      updatePayload.semester_id = input.semester_id || null;
    }
    if (input.department_id !== undefined) {
      const targetScope = enforceDepartmentScope(ctx, input.department_id);
      if (!targetScope.ok) {
        await recordAuditLog({
          actorId: ctx.userId,
          action: "UPDATE_MODULE_DENIED",
          category: "academics",
          status: "denied",
          entityType: "module",
          entityId: input.id,
          metadata: { requested_department_id: input.department_id ?? null },
        });
        return jsonResponse({ error: targetScope.error }, targetScope.status);
      }
      updatePayload.department_id = targetScope.departmentId;
    }
    if (input.is_core !== undefined) updatePayload.is_core = input.is_core;
    if (input.description !== undefined) updatePayload.description = input.description;

    const { data, error } = await supabase
      .from("modules")
      .update(updatePayload)
      .eq("id", input.id)
      .select("*")
      .single();

    if (error) {
      return mapAcademicsError(error, "module", "update");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "UPDATE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: data.id,
      oldValues: existing as unknown as Record<string, Json>,
      newValues: updatePayload as Record<string, Json | undefined>,
    });

    return jsonResponse({ ok: true, data }, 200);
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("academic_years")
    .select("id, name, start_date, end_date, is_current")
    .eq("id", input.id)
    .maybeSingle();

  if (fetchErr) {
    return mapAcademicsError(fetchErr, "academic year", "update");
  }
  if (!existing) {
    return jsonResponse({ error: "Academic year not found." }, 404);
  }

  const effectiveStart = input.start_date ?? existing.start_date;
  const effectiveEnd = input.end_date ?? existing.end_date;
  if (effectiveEnd < effectiveStart) {
    return jsonResponse(
      { error: "End date must be on or after start date." },
      400
    );
  }

  if (input.is_current === true && !existing.is_current) {
    const { error: clearErr } = await supabase
      .from("academic_years")
      .update({ is_current: false })
      .neq("id", input.id)
      .eq("is_current", true);

    if (clearErr) {
      return mapAcademicsError(clearErr, "academic year", "update");
    }
  }

  const updatePayload: TableUpdate<"academic_years"> = {};
  if (input.name !== undefined) updatePayload.name = input.name;
  if (input.start_date !== undefined) updatePayload.start_date = input.start_date;
  if (input.end_date !== undefined) updatePayload.end_date = input.end_date;
  if (input.is_current !== undefined) updatePayload.is_current = input.is_current;

  const { data, error } = await supabase
    .from("academic_years")
    .update(updatePayload)
    .eq("id", input.id)
    .select("*")
    .single();

  if (error) {
    return mapAcademicsError(error, "academic year", "update");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "UPDATE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: data.id,
    oldValues: existing as unknown as Record<string, Json>,
    newValues: updatePayload as Record<string, Json | undefined>,
  });

  return jsonResponse({ ok: true, data }, 200);
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return jsonResponse({ error: "Authentication required" }, 401);
  }
  if (!hasPermission(ctx, "academics.manage")) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const parsed = adminAcademicsDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      { error: "Validation failed", details: parsed.error.flatten() },
      400
    );
  }

  const input = parsed.data;

  if (
    ctx.isDepartmentScoped &&
    (input.kind === "department" || input.kind === "academic_year")
  ) {
    await recordAuditLog({
      actorId: ctx.userId,
      action:
        input.kind === "department"
          ? "DELETE_DEPARTMENT_DENIED"
          : "DELETE_ACADEMIC_YEAR_DENIED",
      category: "academics",
      status: "denied",
      entityType: input.kind,
      entityId: input.id,
      metadata: { reason: "department_scoped_global_mutation" },
    });
    return jsonResponse({ error: DEPT_REP_GLOBAL_DENIED_MSG }, 403);
  }

  const supabase = await createClient();
  const admin = createAdminClient();

  if (input.kind === "department") {
    const { data: existing, error: fetchErr } = await supabase
      .from("departments")
      .select("id, code, name, capacity, hod_name, description, is_active")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "department", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Department not found." }, 404);
    }

    const refResults = await Promise.all([
      hasAnyReference(admin.from("students").select("id").eq("department_id", input.id).limit(1)),
      hasAnyReference(admin.from("modules").select("id").eq("department_id", input.id).limit(1)),
      hasAnyReference(admin.from("user_roles").select("id").eq("department_id", input.id).limit(1)),
      hasAnyReference(
        admin.from("department_preferences").select("id").eq("department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("department_allocations").select("id").eq("department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("announcements").select("id").eq("target_department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("events").select("id").eq("target_department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("tasks").select("id").eq("target_department_id", input.id).limit(1)
      ),
      hasAnyReference(
        admin.from("surveys").select("id").eq("target_department_id", input.id).limit(1)
      ),
    ]);

    for (const res of refResults) {
      if (!res.ok) {
        console.error("[admin/academics] department reference check failed:", res.message);
        return jsonResponse({ error: "Failed to verify department references." }, 500);
      }
      if (res.referenced) {
        return jsonResponse(
          {
            error:
              "Cannot delete department because existing student or academic records reference it. Mark it inactive instead.",
          },
          409
        );
      }
    }

    const { error: deleteErr } = await supabase
      .from("departments")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "department", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_DEPARTMENT",
      category: "academics",
      entityType: "department",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  if (input.kind === "module") {
    if (ctx.isDepartmentScoped && !ctx.assignedDepartmentId) {
      const missingScope = enforceDepartmentScope(ctx, null);
      if (!missingScope.ok) {
        return jsonResponse({ error: missingScope.error }, missingScope.status);
      }
    }

    const { data: existing, error: fetchErr } = await supabase
      .from("modules")
      .select("id, code, title, credits, semester_id, department_id, is_core, description")
      .eq("id", input.id)
      .maybeSingle();

    if (fetchErr) {
      return mapAcademicsError(fetchErr, "module", "delete");
    }
    if (!existing) {
      return jsonResponse({ error: "Module not found." }, 404);
    }

    if (!canAccessDepartmentResource(ctx, existing.department_id)) {
      await recordAuditLog({
        actorId: ctx.userId,
        action: "DELETE_MODULE_DENIED",
        category: "academics",
        status: "denied",
        entityType: "module",
        entityId: input.id,
        metadata: { existing_department_id: existing.department_id },
      });
      return jsonResponse(
        { error: "Department Representatives cannot target or modify another department." },
        403
      );
    }

    const refResults = await Promise.all([
      hasAnyReference(admin.from("enrolments").select("id").eq("module_id", input.id).limit(1)),
      hasAnyReference(admin.from("results").select("id").eq("module_id", input.id).limit(1)),
      hasAnyReference(admin.from("tasks").select("id").eq("module_id", input.id).limit(1)),
      hasAnyReference(admin.from("documents").select("id").eq("module_id", input.id).limit(1)),
    ]);

    for (const res of refResults) {
      if (!res.ok) {
        console.error("[admin/academics] module reference check failed:", res.message);
        return jsonResponse({ error: "Failed to verify module references." }, 500);
      }
      if (res.referenced) {
        return jsonResponse(
          {
            error:
              "Cannot delete module because existing enrolments, results, tasks, or documents reference it.",
          },
          409
        );
      }
    }

    const { error: deleteErr } = await supabase
      .from("modules")
      .delete()
      .eq("id", input.id);

    if (deleteErr) {
      return mapAcademicsError(deleteErr, "module", "delete");
    }

    await recordAuditLog({
      actorId: ctx.userId,
      action: "DELETE_MODULE",
      category: "academics",
      entityType: "module",
      entityId: input.id,
      oldValues: existing as unknown as Record<string, Json>,
    });

    return jsonResponse({ ok: true }, 200);
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("academic_years")
    .select("id, name, start_date, end_date, is_current")
    .eq("id", input.id)
    .maybeSingle();

  if (fetchErr) {
    return mapAcademicsError(fetchErr, "academic year", "delete");
  }
  if (!existing) {
    return jsonResponse({ error: "Academic year not found." }, 404);
  }

  const semesterRef = await hasAnyReference(
    admin.from("semesters").select("id").eq("academic_year_id", input.id).limit(1)
  );
  if (!semesterRef.ok) {
    console.error("[admin/academics] academic year reference check failed:", semesterRef.message);
    return jsonResponse({ error: "Failed to verify academic year references." }, 500);
  }
  if (semesterRef.referenced) {
    return jsonResponse(
      {
        error: "Cannot delete academic year because existing semesters reference it.",
      },
      409
    );
  }

  const { error: deleteErr } = await supabase
    .from("academic_years")
    .delete()
    .eq("id", input.id);

  if (deleteErr) {
    return mapAcademicsError(deleteErr, "academic year", "delete");
  }

  await recordAuditLog({
    actorId: ctx.userId,
    action: "DELETE_ACADEMIC_YEAR",
    category: "academics",
    entityType: "academic_year",
    entityId: input.id,
    oldValues: existing as unknown as Record<string, Json>,
  });

  return jsonResponse({ ok: true }, 200);
}
