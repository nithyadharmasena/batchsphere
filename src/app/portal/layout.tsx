import { hasPermission, requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { getAppBranding, getPortalPolicy } from "@/lib/settings";
import { AppShell } from "@/components/layout/app-shell";
import { PortalMaintenanceView } from "@/components/portal/maintenance-view";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const [ctx, branding, portalPolicy] = await Promise.all([
    requireAuth(),
    getAppBranding(),
    getPortalPolicy(),
  ]);

  if (portalPolicy.portal_maintenance_mode && !hasPermission(ctx, "admin.access")) {
    return (
      <PortalMaintenanceView
        appName={branding.appName}
        message={portalPolicy.maintenance_message}
      />
    );
  }

  const supabase = await createClient();

  const { count } = await supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("recipient_id", ctx.userId)
    .eq("is_read", false);

  return (
    <AppShell
      mode="portal"
      appName={branding.appName}
      logoUrl={branding.logoUrl}
      user={{
        fullName: ctx.fullName,
        email: ctx.email,
        roles: ctx.roles,
        permissions: Array.from(ctx.permissions),
        isAdminOrRep: ctx.isAdminOrRep,
      }}
      unreadNotifications={count ?? 0}
    >
      {children}
    </AppShell>
  );
}
