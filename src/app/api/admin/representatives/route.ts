import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { enforceDepartmentScope } from "@/lib/auth/department-scope";
import { recordAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  representativeAssignSchema,
  representativeRevokeSchema,
  representativeTogglePermissionSchema,
} from "@/lib/validations/schemas";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = representativeAssignSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: role, error: roleErr } = await supabase
    .from("roles")
    .select("id, slug, name")
    .eq("id", parsed.data.role_id)
    .maybeSingle();

  if (roleErr) {
    console.error("[admin/representatives] Failed to load role:", roleErr.message);
    return NextResponse.json({ error: "Failed to load role details." }, { status: 500 });
  }
  if (!role) {
    return NextResponse.json({ error: "Role not found" }, { status: 404 });
  }

  if (role.slug === "batch_owner" && !ctx.roles.includes("batch_owner")) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "ASSIGN_ROLE_DENIED",
      category: "security",
      status: "denied",
      entityType: "user_role",
      metadata: {
        target_profile_id: parsed.data.profile_id,
        role_slug: role.slug,
        reason: "requires_super_admin",
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Only Super Admin can assign the Super Admin role" },
      { status: 403 }
    );
  }

  const requestedDeptId =
    typeof parsed.data.department_id === "string"
      ? parsed.data.department_id.trim() || null
      : null;

  if (ctx.isDepartmentScoped) {
    const scope = enforceDepartmentScope(ctx, requestedDeptId);
    if (!scope.ok) {
      return NextResponse.json({ error: scope.error }, { status: scope.status });
    }
  }

  if (role.slug === "department_representative" && !requestedDeptId) {
    return NextResponse.json(
      { error: "A valid active department is required for Department Representative assignments." },
      { status: 400 }
    );
  }

  if (requestedDeptId) {
    const { data: dept, error: deptErr } = await supabase
      .from("departments")
      .select("id, is_active")
      .eq("id", requestedDeptId)
      .maybeSingle();

    if (deptErr) {
      console.error("[admin/representatives] Failed to validate department:", deptErr.message);
      return NextResponse.json({ error: "Failed to validate department." }, { status: 500 });
    }
    if (!dept || !dept.is_active) {
      return NextResponse.json(
        { error: "Selected department does not exist or is inactive." },
        { status: 400 }
      );
    }
  }

  const payload = {
    profile_id: parsed.data.profile_id,
    role_id: parsed.data.role_id,
    department_id: requestedDeptId,
    assigned_by: ctx.userId,
  };

  const { data, error } = await supabase
    .from("user_roles")
    .upsert(payload, { onConflict: "profile_id,role_id" })
    .select("*")
    .single();

  if (error) {
    console.error("[admin/representatives] Failed to assign role:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "Invalid profile, role, or department." }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to assign role." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "ASSIGN_ROLE",
    category: "rbac",
    status: "success",
    entityType: "user_role",
    entityId: data.id,
    newValues: { ...payload, role_slug: role.slug, role_name: role.name },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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

  const parsed = representativeRevokeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("user_roles")
    .select("id, profile_id, role_id, department_id, role:roles(slug, name, hierarchy_level)")
    .eq("id", parsed.data.id)
    .maybeSingle();

  if (readErr) {
    console.error("[admin/representatives] Failed to read assignment:", readErr.message);
    return NextResponse.json({ error: "Failed to load role assignment." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Role assignment not found" }, { status: 404 });
  }

  const roleObj = existing.role as unknown as {
    slug?: string;
    name?: string;
    hierarchy_level?: number;
  } | null;

  if (roleObj?.slug === "batch_owner") {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "REVOKE_ROLE_DENIED",
      category: "security",
      status: "denied",
      entityType: "user_role",
      entityId: existing.id,
      metadata: {
        target_profile_id: existing.profile_id,
        role_slug: roleObj.slug,
        reason: "super_admin_protected",
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Super Admin role assignments are protected and cannot be deleted from role management." },
      { status: 403 }
    );
  }

  if (existing.profile_id === ctx.userId) {
    const { data: ownRoles, error: ownRolesErr } = await supabase
      .from("user_roles")
      .select("id, role:roles(slug, hierarchy_level)")
      .eq("profile_id", ctx.userId);

    if (ownRolesErr) {
      console.error("[admin/representatives] Failed to check self governance roles:", ownRolesErr.message);
      return NextResponse.json({ error: "Failed to verify role assignment." }, { status: 500 });
    }

    const governanceLevels = (ownRoles ?? [])
      .map((row) => {
        const r = row.role as unknown as { slug?: string; hierarchy_level?: number } | null;
        if (!r || r.slug === "student") return null;
        return typeof r.hierarchy_level === "number" ? r.hierarchy_level : 100;
      })
      .filter((lvl): lvl is number => lvl !== null);

    const highestGovernanceLevel =
      governanceLevels.length > 0 ? Math.min(...governanceLevels) : null;
    const targetLevel =
      typeof roleObj?.hierarchy_level === "number" ? roleObj.hierarchy_level : 100;

    if (highestGovernanceLevel !== null && targetLevel <= highestGovernanceLevel) {
      await recordAuditLog({
        actorId: ctx.userId,
        actorType: "admin",
        action: "REVOKE_ROLE_DENIED",
        category: "security",
        status: "denied",
        entityType: "user_role",
        entityId: existing.id,
        metadata: {
          target_profile_id: existing.profile_id,
          role_slug: roleObj?.slug ?? null,
          reason: "self_highest_governance_protected",
        },
        ipAddress: getClientIp(request),
        userAgent: request.headers.get("user-agent"),
      });
      return NextResponse.json(
        { error: "You cannot revoke your own highest-level governance role assignment." },
        { status: 403 }
      );
    }
  }

  const { error } = await supabase
    .from("user_roles")
    .delete()
    .eq("id", parsed.data.id);

  if (error) {
    console.error("[admin/representatives] Failed to revoke role:", error.message);
    if (error.code === "42501") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to revoke role." }, { status: 500 });
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: "REVOKE_ROLE",
    category: "rbac",
    status: "success",
    entityType: "user_role",
    entityId: existing.id,
    oldValues: {
      profile_id: existing.profile_id,
      role_id: existing.role_id,
      role_slug: roleObj?.slug ?? null,
      role_name: roleObj?.name ?? null,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, id: existing.id });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "roles.manage") || !ctx.roles.includes("batch_owner")) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: "admin",
      action: "TOGGLE_ROLE_PERMISSION_DENIED",
      category: "security",
      status: "denied",
      entityType: "role_permission",
      metadata: { reason: "requires_super_admin" },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(
      { error: "Only Super Admin can modify role permissions" },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = representativeTogglePermissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { role_id, permission_id, enabled } = parsed.data;
  const supabase = await createClient();

  const [{ data: role, error: roleErr }, { data: perm, error: permErr }] = await Promise.all([
    supabase.from("roles").select("id, slug, name").eq("id", role_id).maybeSingle(),
    supabase.from("permissions").select("id, key").eq("id", permission_id).maybeSingle(),
  ]);

  if (roleErr || permErr) {
    console.error("[admin/representatives] Failed to load role/permission:", {
      roleErr: roleErr?.message,
      permErr: permErr?.message,
    });
    return NextResponse.json({ error: "Failed to load role details." }, { status: 500 });
  }
  if (!role || !perm) {
    return NextResponse.json({ error: "Role or permission not found" }, { status: 404 });
  }
  if (role.slug === "batch_owner" || role.slug === "student") {
    return NextResponse.json(
      { error: "Permissions for system base roles cannot be modified" },
      { status: 400 }
    );
  }

  if (enabled) {
    const { error } = await supabase
      .from("role_permissions")
      .insert({ role_id, permission_id });
    if (error) {
      console.error("[admin/representatives] Failed to grant role permission:", error.message);
      if (error.code === "23505") {
        return NextResponse.json({ error: "Permission is already granted to this role." }, { status: 409 });
      }
      if (error.code === "42501") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (error.code === "23503") {
        return NextResponse.json({ error: "Invalid role or permission." }, { status: 400 });
      }
      return NextResponse.json({ error: "Failed to grant permission." }, { status: 500 });
    }
  } else {
    const { error } = await supabase
      .from("role_permissions")
      .delete()
      .eq("role_id", role_id)
      .eq("permission_id", permission_id);
    if (error) {
      console.error("[admin/representatives] Failed to revoke role permission:", error.message);
      if (error.code === "42501") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      return NextResponse.json({ error: "Failed to revoke permission." }, { status: 500 });
    }
  }

  await recordAuditLog({
    actorId: ctx.userId,
    actorType: "admin",
    action: enabled ? "GRANT_ROLE_PERMISSION" : "REVOKE_ROLE_PERMISSION",
    category: "rbac",
    status: "success",
    entityType: "role_permission",
    entityId: `${role_id}:${permission_id}`,
    newValues: {
      role_id,
      role_slug: role.slug,
      permission_id,
      permission_key: perm.key,
      enabled,
    },
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true, enabled });
}
