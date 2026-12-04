import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { RepresentativesManager } from "@/components/admin/representatives-manager";

export default async function AdminRepresentativesPage() {
  const ctx = await requirePermission("roles.manage");
  const supabase = await createClient();

  const [{ data: profiles }, { data: roles }, { data: assignments }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").order("full_name"),
    supabase.from("roles").select("id, slug, name, description").order("hierarchy_level"),
    supabase
      .from("user_roles")
      .select(
        "id, profile:profiles!user_roles_profile_id_fkey(id, full_name, email), role:roles(id, slug, name)"
      ),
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
        profiles={profiles ?? []}
        roles={roles ?? []}
        assignments={assignments ?? []}
      />
    </div>
  );
}
