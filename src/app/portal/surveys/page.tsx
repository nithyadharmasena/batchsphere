import { BarChart3 } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isDepartmentTargetMatch,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalSurveysClient } from "@/components/portal/surveys-client";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";

export default async function PortalSurveysPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "surveys");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Surveys & Polls"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const [
    { data: rawSurveys, error: surveysErr },
    { data: existingResponses, error: respErr },
    { data: submittedRows },
  ] = await Promise.all([
    supabase
      .from("surveys")
      .select("*, survey_questions(*)")
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(50),
    ctx.profileId
      ? supabase
          .from("survey_responses")
          .select("survey_id, question_id, answer, submitted_at, updated_at")
          .eq("respondent_id", ctx.profileId)
      : Promise.resolve({ data: [], error: null }),
    ctx.profileId
      ? supabase
          .from("survey_submissions")
          .select("survey_id")
          .eq("respondent_id", ctx.profileId)
      : Promise.resolve({ data: [] }),
  ]);

  const surveys = (rawSurveys ?? []).filter((s) =>
    isDepartmentTargetMatch(s.target_department_id, ctx.departmentId, adminBypass)
  );

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">Vote on active batch polls and feedback forms.</p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Surveys & Polls" />}
      {(surveysErr || respErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load surveys right now. Please refresh to try again.
        </div>
      )}
      {surveys.length === 0 ? (
        <PortalEmptyState
          icon={BarChart3}
          title="You're all caught up!"
          description="No active surveys or polls are open right now. Check back later for batch feedback forms."
        />
      ) : (
        <PortalSurveysClient
          userId={ctx.profileId ?? ctx.userId}
          authSource={ctx.authSource}
          userRoles={ctx.roles}
          surveys={surveys}
          existingResponses={existingResponses ?? []}
          submittedSurveyIds={(submittedRows ?? []).map((r) => r.survey_id)}
        />
      )}
    </div>
  );
}
