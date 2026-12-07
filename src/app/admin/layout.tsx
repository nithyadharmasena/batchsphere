import { requirePermission } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { getAppBranding } from "@/lib/settings";
import { AppShell } from "@/components/layout/app-shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [ctx, branding] = await Promise.all([
    requirePermission("admin.access"),
    getAppBranding(),
  ]);
  const supabase = await createClient();

  const { count } = await supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("recipient_id", ctx.userId)
    .eq("is_read", false);

  return (
    <AppShell
      mode="admin"
      appName={branding.appName}
      logoUrl={branding.logoUrl}
      user={{
        fullName: ctx.fullName,
        email: ctx.email,
        avatarUrl: ctx.avatarUrl,
        authSource: "supabase",
        roles: ctx.roles,
        permissions: Array.from(ctx.permissions),
        isAdminOrRep: ctx.isAdminOrRep,
        assignedDepartment: ctx.assignedDepartment,
      }}
      unreadNotifications={count ?? 0}
    >
      {children}
    </AppShell>
  );
}
