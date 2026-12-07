import { Megaphone } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isPortalContentVisible,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
} from "@/components/portal/portal-empty-state";
import { formatDateTime } from "@/lib/utils";

export default async function PortalAnnouncementsPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "announcements");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Announcements"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const canViewUnverified =
    adminBypass ||
    ctx.verificationStatus === "verified" ||
    portalPolicy.allow_unverified_announcements;

  const { data: rawAnnouncements, error } = canViewUnverified
    ? await supabase
        .from("announcements")
        .select("*")
        .order("is_pinned", { ascending: false })
        .order("published_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };

  const announcements = (rawAnnouncements ?? []).filter((a) => isPortalContentVisible(a, ctx));

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
        <p className="text-sm text-muted-foreground">Official batch notices and updates.</p>
      </div>

      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load announcements right now. Please refresh to try again.
        </div>
      )}

      {!canViewUnverified && (
        <PortalEmptyState
          icon={Megaphone}
          title="Announcements available after verification"
          description="Your student profile is pending verification. Announcements will become visible once verified by a batch coordinator."
        />
      )}

      {canViewUnverified && (
        <div className="space-y-3">
          {announcements.length === 0 ? (
            <PortalEmptyState
              icon={Megaphone}
              title="You're all caught up!"
              description="No published announcements are active right now. Check back later for batch updates."
            />
          ) : (
            announcements.map((a) => (
              <Card key={a.id} className="glass-surface">
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                  <div className="min-w-0">
                    <CardTitle className="text-base">{a.title}</CardTitle>
                    <CardDescription>{formatDateTime(a.published_at)}</CardDescription>
                  </div>
                  <Badge
                    variant={
                      a.priority === "urgent"
                        ? "destructive"
                        : a.priority === "important"
                          ? "warning"
                          : "secondary"
                    }
                    className="shrink-0 capitalize"
                  >
                    {a.priority}
                  </Badge>
                </CardHeader>
                <CardContent>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                    {a.content}
                  </p>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
