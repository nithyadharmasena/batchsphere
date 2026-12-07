import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalSurveysClient } from "@/components/portal/surveys-client";

export default async function PortalSurveysPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [{ data: surveys, error: surveysErr }, { data: existingResponses, error: respErr }] =
    await Promise.all([
      supabase
        .from("surveys")
        .select("*, survey_questions(*)")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("survey_responses")
        .select("survey_id, question_id, answer, submitted_at, updated_at")
        .eq("respondent_id", ctx.userId),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">Vote on active batch polls and feedback forms.</p>
      </div>
      {(surveysErr || respErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load surveys right now. Please refresh to try again.
        </div>
      )}
      <PortalSurveysClient
        userId={ctx.userId}
        userRoles={ctx.roles}
        surveys={surveys ?? []}
        existingResponses={existingResponses ?? []}
      />
    </div>
  );
}
