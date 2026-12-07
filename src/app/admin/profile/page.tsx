import { requirePermission } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminProfileClient } from "@/components/admin/admin-profile-client";

export const dynamic = "force-dynamic";

export default async function AdminProfilePage() {
  const ctx = await requirePermission("admin.access");
  const supabase = await createClient();

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, avatar_url, theme_preference, created_at, updated_at")
    .eq("id", ctx.userId)
    .maybeSingle();

  if (error) {
    console.error("[admin/profile] Failed to load profile:", error.message);
  }

  return (
    <AdminProfileClient
      profile={{
        id: profile?.id ?? ctx.userId,
        email: profile?.email ?? ctx.email,
        fullName: profile?.full_name ?? ctx.fullName,
        avatarUrl: profile?.avatar_url ?? ctx.avatarUrl,
        themePreference: profile?.theme_preference ?? "system",
        createdAt: profile?.created_at ?? null,
        updatedAt: profile?.updated_at ?? null,
      }}
      roles={ctx.roles}
      permissions={Array.from(ctx.permissions)}
      assignedDepartment={ctx.assignedDepartment}
      isDepartmentScoped={ctx.isDepartmentScoped}
    />
  );
}
