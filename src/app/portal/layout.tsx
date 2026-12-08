import { hasPermission } from "@/lib/auth/permissions";
import {
  createPortalDataClient,
  getHiddenPortalModules,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getAppBranding, getPortalPolicy } from "@/lib/settings";
import { AppShell } from "@/components/layout/app-shell";
import { PortalMaintenanceView } from "@/components/portal/maintenance-view";
import { PortalContentGuard } from "@/components/portal/portal-content-guard";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const [ctx, branding, portalPolicy] = await Promise.all([
    requirePortalActor(),
    getAppBranding(),
    getPortalPolicy(),
  ]);

  if (portalPolicy.portal_maintenance_mode && !hasPermission(ctx, "admin.access")) {
    return (
      <PortalMaintenanceView
        appName={branding.appName}
        message={portalPolicy.maintenance_message}
        authSource={ctx.authSource}
      />
    );
  }

  let unreadCount = 0;
  if (ctx.profileId) {
    const supabase = await createPortalDataClient(ctx);
    const { count } = await supabase
      .from("notifications")
      .select("*", { count: "exact", head: true })
      .eq("recipient_id", ctx.profileId)
      .eq("is_read", false);
    unreadCount = count ?? 0;
  }

  const hiddenPortalModules = getHiddenPortalModules(portalPolicy, ctx);

  return (
    <AppShell
      mode="portal"
      appName={branding.appName}
      logoUrl={branding.logoUrl}
      user={{
        fullName: ctx.fullName,
        email: ctx.email || ctx.registrationNumber || "",
        roles: ctx.roles,
        permissions: Array.from(ctx.permissions),
        isAdminOrRep: ctx.isAdminOrRep,
        avatarUrl: ctx.avatarUrl,
        authSource: ctx.authSource,
      }}
      hiddenPortalModules={hiddenPortalModules}
      portalModules={portalPolicy.portal_modules}
      unreadNotifications={unreadCount}
    >
      <PortalContentGuard enabled={Boolean(portalPolicy.enable_content_protection)}>
        {children}
      </PortalContentGuard>
    </AppShell>
  );
}
