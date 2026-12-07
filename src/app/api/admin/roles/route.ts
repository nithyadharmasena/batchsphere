import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { isSuperAdmin } from "@/lib/auth/role-labels";
import { recordAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/security/rate-limit";

const RESERVED_ROLE_SLUGS = new Set(["batch_owner", "student"]);

const createRoleSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(2, "Role slug must be at least 2 characters")
      .max(48, "Role slug must be at most 48 characters")
      .regex(
        /^[a-z][a-z_]*$/,
        "Role slug must start with a lowercase letter and contain only lowercase letters and underscores"
      ),
    name: z.string().trim().min(2, "Role name must be at least 2 characters").max(80),
    description: z.string().trim().max(300).optional().default(""),
    hierarchy_level: z.coerce.number().int().min(2).max(99).optional().default(20),
    permission_ids: z.array(z.string().uuid()).max(100).optional().default([]),
  })
  .strict();

const updateRoleMetadataSchema = z
  .object({
    kind: z.literal("metadata"),
    id: z.string().uuid("Valid role ID is required"),
    name: z.string().trim().min(2, "Role name must be at least 2 characters").max(80).optional(),
    description: z.string().trim().max(300).optional(),
    hierarchy_level: z.coerce.number().int().min(2).max(99).optional(),
  })
  .strict();

const toggleRolePermissionSchema = z
  .object({
    kind: z.literal("toggle_permission"),
    role_id: z.string().uuid("Valid role ID is required"),
    permission_id: z.string().uuid("Valid permission ID is required"),
    enabled: z.boolean(),
  })
  .strict();

const setRolePermissionsSchema = z
  .object({
    kind: z.literal("set_permissions"),
    role_id: z.string().uuid("Valid role ID is required"),
    permission_ids: z.array(z.string().uuid()).max(100),
  })
  .strict();

const patchRoleSchema = z
  .discriminatedUnion("kind", [
    updateRoleMetadataSchema,
    toggleRolePermissionSchema,
    setRolePermissionsSchema,
  ])
  .superRefine((val, ctx) => {
    if (
      val.kind === "metadata" &&
      val.name === undefined &&
      val.description === undefined &&
      val.hierarchy_level === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one role field must be provided",
      });
    }
  });

const deleteRoleSchema = z
  .object({
    id: z.string().uuid("Valid role ID is required"),
  })
  .strict();

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [
    { data: roles, error: rolesErr },
    { data: permissions, error: permsErr },
    { data: rolePermissions, error: rpErr },
  ] = await Promise.all([
    admin
      .from("roles")
      .select("id, slug, name, description, hierarchy_level, is_system, created_at")
      .order("hierarchy_level", { ascending: true }),
    admin
      .from("permissions")
      .select("id, key, module, description")
      .order("module", { ascending: true }),
    admin.from("role_permissions").select("role_id, permission_id"),
  ]);

  if (rolesErr || permsErr || rpErr) {
    console.error("[admin/roles] Failed to load RBAC definitions:", {
      rolesErr: rolesErr?.message,
      permsErr: permsErr?.message,
      rpErr: rpErr?.message,
    });
    return NextResponse.json({ error: "Failed to load roles configuration." }, { status: 500 });
  }

  return NextResponse.json(
    {
      roles: roles ?? [],
      permissions: permissions ?? [],
      rolePermissions: rolePermissions ?? [],
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isSuperAdmin(ctx.roles)) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "CREATE_ROLE_DENIED",
      category: "security",
      status: "denied",
      entityType: "role",
      metadata: { reason: "requires_super_admin" },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Only Super Admin can create custom roles." },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = createRoleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { slug, name, description, hierarchy_level, permission_ids } = parsed.data;
  if (RESERVED_ROLE_SLUGS.has(slug)) {
    return NextResponse.json({ error: "This role slug is reserved." }, { status: 400 });
  }
  if (
    name.toLowerCase() === "super admin" ||
    name.toLowerCase() === "batch owner" ||
    name.toLowerCase() === "student"
  ) {
    return NextResponse.json({ error: "This role name is reserved." }, { status: 400 });
  }

  const admin = createAdminClient();
  const uniquePermIds = Array.from(new Set(permission_ids));

  if (uniquePermIds.length > 0) {
    const { data: validPerms, error: permLookupErr } = await admin
      .from("permissions")
      .select("id")
      .in("id", uniquePermIds);

    if (permLookupErr) {
      console.error("[admin/roles] Failed to validate permissions:", permLookupErr.message);
      return NextResponse.json({ error: "Failed to validate selected permissions." }, { status: 500 });
    }
    if ((validPerms ?? []).length !== uniquePermIds.length) {
      return NextResponse.json({ error: "One or more permissions are invalid." }, { status: 400 });
    }
  }

  const { data: createdRole, error: createErr } = await admin
    .from("roles")
    .insert({
      slug,
      name,
      description,
      hierarchy_level,
      is_system: false,
    })
    .select("id, slug, name, description, hierarchy_level, is_system, created_at")
    .single();

  if (createErr) {
    console.error("[admin/roles] Failed to create role:", createErr.message);
    if (createErr.code === "23505") {
      return NextResponse.json(
        { error: "A role with this slug or display name already exists." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Failed to create custom role." }, { status: 500 });
  }

  if (uniquePermIds.length > 0) {
    const { error: rpErr } = await admin
      .from("role_permissions")
      .insert(uniquePermIds.map((permission_id) => ({ role_id: createdRole.id, permission_id })));

    if (rpErr) {
      console.error("[admin/roles] Failed to attach initial role permissions:", rpErr.message);
      await admin.from("roles").delete().eq("id", createdRole.id);
      return NextResponse.json(
        { error: "Failed to assign initial permissions to custom role." },
        { status: 500 }
      );
    }
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "CREATE_ROLE",
    category: "rbac",
    status: "success",
    entityType: "role",
    entityId: createdRole.id,
    newValues: {
      slug: createdRole.slug,
      name: createdRole.name,
      description: createdRole.description,
      hierarchy_level: createdRole.hierarchy_level,
      is_system: false,
      permission_count: uniquePermIds.length,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, data: createdRole }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isSuperAdmin(ctx.roles)) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "MODIFY_ROLE_DENIED",
      category: "security",
      status: "denied",
      entityType: "role",
      metadata: { reason: "requires_super_admin" },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Only Super Admin can modify role definitions or permissions." },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = patchRoleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const input = parsed.data;

  if (input.kind === "metadata") {
    const { data: existing, error: readErr } = await admin
      .from("roles")
      .select("id, slug, name, description, hierarchy_level, is_system")
      .eq("id", input.id)
      .maybeSingle();

    if (readErr) {
      console.error("[admin/roles] Failed to load role for update:", readErr.message);
      return NextResponse.json({ error: "Failed to load role." }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "Role not found" }, { status: 404 });
    }
    if (RESERVED_ROLE_SLUGS.has(existing.slug)) {
      return NextResponse.json(
        { error: "Super Admin and Student base roles cannot be modified." },
        { status: 400 }
      );
    }

    const updatePayload: {
      name?: string;
      description?: string;
      hierarchy_level?: number;
    } = {};

    if (input.name !== undefined) {
      if (
        input.name.toLowerCase() === "super admin" ||
        input.name.toLowerCase() === "batch owner" ||
        input.name.toLowerCase() === "student"
      ) {
        return NextResponse.json({ error: "This role name is reserved." }, { status: 400 });
      }
      updatePayload.name = input.name;
    }
    if (input.description !== undefined) {
      updatePayload.description = input.description;
    }
    if (input.hierarchy_level !== undefined && !existing.is_system) {
      updatePayload.hierarchy_level = input.hierarchy_level;
    }

    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json(
        { error: "No editable fields provided for this role." },
        { status: 400 }
      );
    }

    const { data: updated, error: updateErr } = await admin
      .from("roles")
      .update(updatePayload)
      .eq("id", existing.id)
      .select("id, slug, name, description, hierarchy_level, is_system, created_at")
      .single();

    if (updateErr) {
      console.error("[admin/roles] Failed to update role:", updateErr.message);
      if (updateErr.code === "23505") {
        return NextResponse.json(
          { error: "A role with this display name already exists." },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: "Failed to update role." }, { status: 500 });
    }

    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "UPDATE_ROLE",
      category: "rbac",
      status: "success",
      entityType: "role",
      entityId: updated.id,
      oldValues: {
        name: existing.name,
        description: existing.description,
        hierarchy_level: existing.hierarchy_level,
      },
      newValues: {
        name: updated.name,
        description: updated.description,
        hierarchy_level: updated.hierarchy_level,
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json({ ok: true, data: updated });
  }

  if (input.kind === "toggle_permission") {
    const [{ data: role, error: roleErr }, { data: perm, error: permErr }] = await Promise.all([
      admin.from("roles").select("id, slug, name").eq("id", input.role_id).maybeSingle(),
      admin.from("permissions").select("id, key, module").eq("id", input.permission_id).maybeSingle(),
    ]);

    if (roleErr || permErr) {
      console.error("[admin/roles] Failed to load role/permission:", {
        roleErr: roleErr?.message,
        permErr: permErr?.message,
      });
      return NextResponse.json({ error: "Failed to load role or permission." }, { status: 500 });
    }
    if (!role || !perm) {
      return NextResponse.json({ error: "Role or permission not found" }, { status: 404 });
    }
    if (RESERVED_ROLE_SLUGS.has(role.slug)) {
      return NextResponse.json(
        { error: "Permissions for system base roles cannot be modified." },
        { status: 400 }
      );
    }

    if (input.enabled) {
      const { error } = await admin
        .from("role_permissions")
        .insert({ role_id: role.id, permission_id: perm.id });

      if (error) {
        console.error("[admin/roles] Failed to grant permission:", error.message);
        if (error.code === "23505") {
          return NextResponse.json(
            { error: "Permission is already assigned to this role." },
            { status: 409 }
          );
        }
        return NextResponse.json({ error: "Failed to grant permission." }, { status: 500 });
      }
    } else {
      const { error } = await admin
        .from("role_permissions")
        .delete()
        .eq("role_id", role.id)
        .eq("permission_id", perm.id);

      if (error) {
        console.error("[admin/roles] Failed to revoke permission:", error.message);
        return NextResponse.json({ error: "Failed to revoke permission." }, { status: 500 });
      }
    }

    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: input.enabled ? "GRANT_ROLE_PERMISSION" : "REVOKE_ROLE_PERMISSION",
      category: "rbac",
      status: "success",
      entityType: "role_permission",
      entityId: `${role.id}:${perm.id}`,
      newValues: {
        role_id: role.id,
        role_slug: role.slug,
        permission_id: perm.id,
        permission_key: perm.key,
        enabled: input.enabled,
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json({ ok: true, enabled: input.enabled });
  }

  // kind === "set_permissions"
  const { data: targetRole, error: targetRoleErr } = await admin
    .from("roles")
    .select("id, slug, name")
    .eq("id", input.role_id)
    .maybeSingle();

  if (targetRoleErr) {
    console.error("[admin/roles] Failed to load role for batch permission update:", targetRoleErr.message);
    return NextResponse.json({ error: "Failed to load role." }, { status: 500 });
  }
  if (!targetRole) {
    return NextResponse.json({ error: "Role not found" }, { status: 404 });
  }
  if (RESERVED_ROLE_SLUGS.has(targetRole.slug)) {
    return NextResponse.json(
      { error: "Permissions for system base roles cannot be modified." },
      { status: 400 }
    );
  }

  const nextPermIds = Array.from(new Set(input.permission_ids));
  if (nextPermIds.length > 0) {
    const { data: validPerms, error: validErr } = await admin
      .from("permissions")
      .select("id")
      .in("id", nextPermIds);

    if (validErr) {
      console.error("[admin/roles] Failed to verify permissions list:", validErr.message);
      return NextResponse.json({ error: "Failed to verify permissions." }, { status: 500 });
    }
    if ((validPerms ?? []).length !== nextPermIds.length) {
      return NextResponse.json({ error: "One or more permissions are invalid." }, { status: 400 });
    }
  }

  const { data: prevRows, error: prevErr } = await admin
    .from("role_permissions")
    .select("permission_id")
    .eq("role_id", targetRole.id);

  if (prevErr) {
    console.error("[admin/roles] Failed to read current role permissions:", prevErr.message);
    return NextResponse.json({ error: "Failed to load current role permissions." }, { status: 500 });
  }

  const prevIds = (prevRows ?? []).map((r) => r.permission_id);
  const { error: delErr } = await admin
    .from("role_permissions")
    .delete()
    .eq("role_id", targetRole.id);

  if (delErr) {
    console.error("[admin/roles] Failed to clear role permissions:", delErr.message);
    return NextResponse.json({ error: "Failed to update role permissions." }, { status: 500 });
  }

  if (nextPermIds.length > 0) {
    const { error: insErr } = await admin
      .from("role_permissions")
      .insert(nextPermIds.map((permission_id) => ({ role_id: targetRole.id, permission_id })));

    if (insErr) {
      console.error("[admin/roles] Failed to save updated role permissions:", insErr.message);
      if (prevIds.length > 0) {
        await admin
          .from("role_permissions")
          .insert(prevIds.map((permission_id) => ({ role_id: targetRole.id, permission_id })));
      }
      return NextResponse.json({ error: "Failed to update role permissions." }, { status: 500 });
    }
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "UPDATE_ROLE_PERMISSIONS",
    category: "rbac",
    status: "success",
    entityType: "role",
    entityId: targetRole.id,
    oldValues: { permission_ids: prevIds },
    newValues: { role_slug: targetRole.slug, permission_ids: nextPermIds },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, count: nextPermIds.length });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isSuperAdmin(ctx.roles)) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "DELETE_ROLE_DENIED",
      category: "security",
      status: "denied",
      entityType: "role",
      metadata: { reason: "requires_super_admin" },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Only Super Admin can delete custom roles." },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  let rawBody: unknown = { id: url.searchParams.get("id") ?? "" };
  const contentLength = request.headers.get("content-length");
  if ((contentLength && Number(contentLength) > 0) || !url.searchParams.get("id")) {
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  }

  const parsed = deleteRoleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: existing, error: readErr } = await admin
    .from("roles")
    .select("id, slug, name, description, hierarchy_level, is_system")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/roles] Failed to load role for deletion:", readErr.message);
    return NextResponse.json({ error: "Failed to load role." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Role not found" }, { status: 404 });
  }
  if (existing.is_system || RESERVED_ROLE_SLUGS.has(existing.slug)) {
    return NextResponse.json(
      { error: "System roles cannot be deleted." },
      { status: 400 }
    );
  }

  const { count: assignedCount } = await admin
    .from("user_roles")
    .select("*", { count: "exact", head: true })
    .eq("role_id", existing.id);

  const { error: deleteErr } = await admin
    .from("roles")
    .delete()
    .eq("id", existing.id);

  if (deleteErr) {
    console.error("[admin/roles] Failed to delete custom role:", deleteErr.message);
    return NextResponse.json({ error: "Failed to delete custom role." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "DELETE_ROLE",
    category: "rbac",
    status: "success",
    entityType: "role",
    entityId: existing.id,
    oldValues: {
      slug: existing.slug,
      name: existing.name,
      description: existing.description,
      hierarchy_level: existing.hierarchy_level,
      is_system: existing.is_system,
    },
    metadata: {
      affected_assignments: assignedCount ?? 0,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, id: existing.id });
}
