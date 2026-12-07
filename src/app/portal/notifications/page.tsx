import { Bell } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalNotificationsClient } from "@/components/portal/notifications-client";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
} from "@/components/portal/portal-empty-state";

export default async function PortalNotificationsPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "notifications");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Notifications"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const { data: notifications, error } = ctx.profileId
    ? await supabase
        .from("notifications")
        .select("*")
        .eq("recipient_id", ctx.profileId)
        .order("created_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Stay up to date with batch alerts and updates.</p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load notifications right now. Please refresh to try again.
        </div>
      )}
      {(notifications ?? []).length === 0 ? (
        <PortalEmptyState
          icon={Bell}
          title="You're all caught up!"
          description="You have no notifications right now. Important batch alerts will appear here."
        />
      ) : (
        <PortalNotificationsClient
          authSource={ctx.authSource}
          notifications={notifications ?? []}
        />
      )}
    </div>
  );
}
