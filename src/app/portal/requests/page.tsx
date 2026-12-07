import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalRequestsClient } from "@/components/portal/requests-client";
import {
  PortalAdminPreviewBanner,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";

export default async function PortalRequestsPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "requests");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Student Requests"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const { data: requests, error } = ctx.studentId
    ? await supabase
        .from("student_requests")
        .select("*")
        .eq("student_id", ctx.studentId)
        .order("created_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Requests</h1>
        <p className="text-sm text-muted-foreground">
          Submit official requests to batch representatives and track resolution status.
        </p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Student Requests" />}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load your requests right now. Please refresh to try again.
        </div>
      )}
      <PortalRequestsClient
        studentId={moduleState.isReadOnly && !adminBypass ? null : ctx.studentId}
        authSource={ctx.authSource}
        requests={requests ?? []}
      />
    </div>
  );
}
