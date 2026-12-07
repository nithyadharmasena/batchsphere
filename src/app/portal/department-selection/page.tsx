import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalDeptSelectionClient } from "@/components/portal/dept-selection-client";
import {
  PortalAdminPreviewBanner,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";

export default async function PortalDepartmentSelectionPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "department_selection");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Department Selection"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const [
    { data: cycles, error: cyclesError },
    { data: departments, error: departmentsError },
    { data: allocation, error: allocationError },
  ] = await Promise.all([
    supabase
      .from("department_selection_cycles")
      .select("*")
      .neq("status", "draft")
      .order("created_at", { ascending: false }),
    supabase.from("departments").select("*").eq("is_active", true).order("code"),
    ctx.studentId
      ? supabase
          .from("department_allocations")
          .select("*, department:departments(code, name)")
          .eq("student_id", ctx.studentId)
          .eq("status", "published")
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const activeCycle = (cycles ?? []).find((c) => c.status === "open") ?? null;

  const { data: savedPreferences, error: preferencesError } =
    activeCycle && ctx.studentId
      ? await supabase
          .from("department_preferences")
          .select("department_id, preference_rank")
          .eq("cycle_id", activeCycle.id)
          .eq("student_id", ctx.studentId)
          .order("preference_rank", { ascending: true })
      : { data: [], error: null };

  const loadError =
    cyclesError?.message ??
    departmentsError?.message ??
    allocationError?.message ??
    preferencesError?.message ??
    null;

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Department Selection</h1>
        <p className="text-sm text-muted-foreground">
          Submit your ranked department preferences before the cycle deadline.
        </p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Department Selection" />}
      {loadError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load complete department selection data: {loadError}
        </div>
      )}
      <PortalDeptSelectionClient
        studentId={moduleState.isReadOnly && !adminBypass ? null : ctx.studentId}
        authSource={ctx.authSource}
        cycles={cycles ?? []}
        departments={departments ?? []}
        savedPreferences={savedPreferences ?? []}
        publishedAllocation={allocation}
      />
    </div>
  );
}
