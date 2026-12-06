import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { RepresentativesManager } from "@/components/admin/representatives-manager";

export default async function AdminRepresentativesPage() {
  const ctx = await requirePermission("roles.manage");
  const isBatchOwner = ctx.roles.includes("batch_owner");
  const supabase = await createClient();

  const [
    { data: profiles },
    { data: roles },
    { data: assignments },
    { data: permissions },
    { data: rolePermissions },
  ] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").order("full_name"),
    supabase.from("roles").select("id, slug, name, description").order("hierarchy_level"),
    supabase
      .from("user_roles")
      .select(
        "id, profile:profiles!user_roles_profile_id_fkey(id, full_name, email), role:roles(id, slug, name)"
      ),
    isBatchOwner
      ? supabase.from("permissions").select("id, key, module, description").order("module")
      : Promise.resolve({ data: [] }),
    isBatchOwner
      ? supabase.from("role_permissions").select("role_id, permission_id")
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Representative Management</h1>
        <p className="text-sm text-muted-foreground">
          Assign batch governance roles across the 8-tier RBAC permission matrix.
        </p>
      </div>

      <RepresentativesManager
        actorId={ctx.userId}
        isBatchOwner={isBatchOwner}
        profiles={profiles ?? []}
        roles={roles ?? []}
        assignments={assignments ?? []}
        permissions={permissions ?? []}
        rolePermissions={rolePermissions ?? []}
      />
    </div>
  );
}
