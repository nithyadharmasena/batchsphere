import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { RepresentativesManager } from "@/components/admin/representatives-manager";

export default async function AdminRepresentativesPage() {
  const ctx = await requirePermission("roles.manage");
  const isBatchOwner = ctx.roles.includes("batch_owner");
  const supabase = await createClient();

  const [
    { data: profiles, error: profilesErr },
    { data: roles, error: rolesErr },
    { data: assignments, error: assignmentsErr },
    { data: departments, error: departmentsErr },
    { data: permissions, error: permsErr },
    { data: rolePermissions, error: rolePermsErr },
  ] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").order("full_name").limit(500),
    supabase
      .from("roles")
      .select("id, slug, name, description, hierarchy_level, is_system")
      .order("hierarchy_level"),
    supabase
      .from("user_roles")
      .select(
        "id, department_id, department:departments(id, code, name), profile:profiles!user_roles_profile_id_fkey(id, full_name, email), role:roles(id, slug, name, hierarchy_level)"
      )
      .limit(500),
    supabase.from("departments").select("id, code, name, is_active").order("code"),
    isBatchOwner
      ? supabase.from("permissions").select("id, key, module, description").order("module")
      : Promise.resolve({ data: [], error: null }),
    isBatchOwner
      ? supabase.from("role_permissions").select("role_id, permission_id")
      : Promise.resolve({ data: [], error: null }),
  ]);

  const hasError = Boolean(
    profilesErr || rolesErr || assignmentsErr || departmentsErr || permsErr || rolePermsErr
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Representative &amp; RBAC Management</h1>
        <p className="text-sm text-muted-foreground">
          Assign batch governance roles, manage custom roles, and configure granular permissions.
        </p>
      </div>

      {hasError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Some governance records could not be loaded right now. Please refresh to try again.
        </div>
      )}

      <RepresentativesManager
        actorId={ctx.userId}
        isBatchOwner={isBatchOwner}
        profiles={profiles ?? []}
        roles={roles ?? []}
        assignments={assignments ?? []}
        departments={departments ?? []}
        permissions={permissions ?? []}
        rolePermissions={rolePermissions ?? []}
      />
    </div>
  );
}
