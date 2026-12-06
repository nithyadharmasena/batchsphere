import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { hasPermission, requireAuth } from "@/lib/auth/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SurveyResponsesViewer } from "@/components/admin/survey-responses-viewer";
import {
  buildRespondentSubmissions,
  computeSurveyStatistics,
  type RawSurveyResponseRow,
  type StudentIdentity,
  type SurveyQuestionItem,
} from "@/lib/surveys/responses";

export default async function AdminSurveyResponsesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireAuth();
  const isBatchOwner = ctx.roles.includes("batch_owner");
  const canViewNonAnon = isBatchOwner || hasPermission(ctx, "surveys.responses.view");

  if (!canViewNonAnon) {
    redirect("/admin/surveys?error=unauthorized");
  }

  const { id } = await params;
  const supabase = await createClient();

  const { data: survey, error: surveyErr } = await supabase
    .from("surveys")
    .select("id, title, description, status, is_anonymous")
    .eq("id", id)
    .maybeSingle();

  if (!survey && !surveyErr) {
    notFound();
  }

  if (survey?.is_anonymous && !isBatchOwner) {
    redirect("/admin/surveys?error=unauthorized");
  }

  const [{ data: questions, error: qErr }, { data: responses, error: rErr }] = await Promise.all([
    supabase
      .from("survey_questions")
      .select("id, question_text, question_type, options, is_required, sort_order")
      .eq("survey_id", id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("survey_responses")
      .select("id, survey_id, question_id, respondent_id, answer, submitted_at, updated_at")
      .eq("survey_id", id)
      .order("submitted_at", { ascending: false }),
  ]);

  const loadError = surveyErr?.message ?? qErr?.message ?? rErr?.message ?? null;
  const questionList = (questions ?? []) as SurveyQuestionItem[];
  const responseList = (responses ?? []) as RawSurveyResponseRow[];
  const isAnonymous = Boolean(survey?.is_anonymous);

  const identitiesByProfileId = new Map<string, StudentIdentity>();

  if (!loadError && responseList.length > 0 && (!isAnonymous || isBatchOwner)) {
    const profileIds = Array.from(
      new Set(
        responseList
          .map((r) => r.respondent_id)
          .filter((pid): pid is string => typeof pid === "string" && pid.length > 0)
      )
    );

    if (profileIds.length > 0) {
      const [{ data: students }, { data: profiles }] = await Promise.all([
        supabase
          .from("students")
          .select("profile_id, registration_number, full_name")
          .in("profile_id", profileIds),
        supabase.from("profiles").select("id, full_name").in("id", profileIds),
      ]);

      for (const p of profiles ?? []) {
        identitiesByProfileId.set(p.id, {
          profile_id: p.id,
          registration_number: null,
          full_name: p.full_name || "Registered User",
        });
      }

      for (const s of students ?? []) {
        if (s.profile_id) {
          identitiesByProfileId.set(s.profile_id, {
            profile_id: s.profile_id,
            registration_number: s.registration_number,
            full_name: s.full_name,
          });
        }
      }
    }
  }

  // Batch Owner sees respondent identities even on anonymous surveys; all other roles are blocked above.
  const submissions = buildRespondentSubmissions({
    isAnonymous: isAnonymous && !isBatchOwner,
    questions: questionList,
    responses: responseList,
    identitiesByProfileId,
  });

  const statistics = computeSurveyStatistics(questionList, responseList);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/surveys">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Surveys
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                {survey?.title ?? "Survey Responses"}
              </h1>
              {survey?.status && (
                <Badge variant={survey.status === "active" ? "success" : "secondary"}>
                  {survey.status}
                </Badge>
              )}
              {isAnonymous && <Badge variant="outline">Anonymous (Batch Owner View)</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">
              {survey?.description || "Review submitted responses and question analytics."}
            </p>
          </div>
        </div>
      </div>

      <SurveyResponsesViewer
        surveyTitle={survey?.title ?? "Survey"}
        isAnonymous={isAnonymous && !isBatchOwner}
        anonymousAuditMode={isAnonymous && isBatchOwner}
        totalRawResponses={responseList.length}
        questions={questionList}
        submissions={submissions}
        statistics={statistics}
        loadError={loadError}
      />
    </div>
  );
}
