"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Shield } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RoleSlug } from "@/types/database";
import type { Json } from "@/types/supabase";

interface SurveyQuestionItem {
  id: string;
  question_text: string;
  question_type?: string;
  options: string[];
  is_required?: boolean;
  sort_order?: number;
}

interface SurveyItem {
  id: string;
  title: string;
  description: string;
  status: string;
  is_anonymous?: boolean;
  closes_at: string | null;
  allow_response_editing: boolean;
  editable_by_roles: RoleSlug[];
  survey_questions: SurveyQuestionItem[];
}

interface ExistingResponse {
  survey_id: string;
  question_id: string;
  answer: Json;
  submitted_at: string;
  updated_at: string;
}

type AnswerValue = string | string[] | number;

type SubmissionsRpcClient = {
  from: (table: "survey_submissions") => {
    select: (cols: "survey_id") => {
      eq: (col: "respondent_id", val: string) => Promise<{
        data: Array<{ survey_id: string }> | null;
        error: { message: string } | null;
      }>;
    };
  };
  rpc: (
    fn: "submit_survey_responses",
    args: {
      p_survey_id: string;
      p_answers: Array<{ question_id: string; answer: Json }>;
    }
  ) => Promise<{
    data: Json | null;
    error: { code?: string; message: string } | null;
  }>;
};

function parseInitialAnswer(questionType: string | undefined, answer: Json): AnswerValue {
  if (questionType === "multiple_choice") {
    if (Array.isArray(answer)) {
      return answer.map((v) => String(v));
    }
    return typeof answer === "string" && answer ? [answer] : [];
  }
  if (questionType === "rating") {
    const num = typeof answer === "number" ? answer : Number(answer);
    return Number.isFinite(num) ? num : 0;
  }
  return typeof answer === "string" ? answer : JSON.stringify(answer);
}

function isAnswerProvided(questionType: string | undefined, value: AnswerValue | undefined): boolean {
  if (value === undefined) return false;
  if (questionType === "multiple_choice") {
    return Array.isArray(value) && value.length > 0;
  }
  if (questionType === "rating") {
    return typeof value === "number" && value >= 1 && value <= 5;
  }
  return typeof value === "string" && value.trim().length > 0;
}

export function PortalSurveysClient({
  userId,
  authSource = "supabase",
  userRoles,
  surveys,
  existingResponses,
  submittedSurveyIds = [],
}: {
  userId: string;
  authSource?: "supabase" | "student_session";
  userRoles: RoleSlug[];
  surveys: SurveyItem[];
  existingResponses: ExistingResponse[];
  submittedSurveyIds?: string[];
}) {
  const router = useRouter();
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());

  React.useEffect(() => {
    setNowMs(Date.now());
  }, [surveys]);

  const questionTypeById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const s of surveys) {
      for (const q of s.survey_questions ?? []) {
        map.set(q.id, q.question_type ?? "single_choice");
      }
    }
    return map;
  }, [surveys]);

  const initialAnswers = React.useMemo(() => {
    const map: Record<string, AnswerValue> = {};
    for (const r of existingResponses) {
      map[r.question_id] = parseInitialAnswer(questionTypeById.get(r.question_id), r.answer);
    }
    return map;
  }, [existingResponses, questionTypeById]);

  const initialSubmittedSurveys = React.useMemo(() => {
    const set = new Set<string>(submittedSurveyIds);
    for (const r of existingResponses) {
      set.add(r.survey_id);
    }
    return set;
  }, [existingResponses, submittedSurveyIds]);

  const [answers, setAnswers] = React.useState<Record<string, AnswerValue>>(initialAnswers);
  const [submittedSurveys, setSubmittedSurveys] = React.useState<Set<string>>(
    initialSubmittedSurveys
  );
  const [busySurveyId, setBusySurveyId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setAnswers(initialAnswers);
  }, [initialAnswers]);

  React.useEffect(() => {
    if (authSource === "student_session") return;
    let active = true;
    const supabase = createClient() as unknown as SubmissionsRpcClient;
    supabase
      .from("survey_submissions")
      .select("survey_id")
      .eq("respondent_id", userId)
      .then(({ data, error }) => {
        if (!active || error || !data) return;
        setSubmittedSurveys((prev) => {
          const next = new Set(prev);
          for (const id of initialSubmittedSurveys) next.add(id);
          for (const row of data) next.add(row.survey_id);
          return next;
        });
      });
    return () => {
      active = false;
    };
  }, [authSource, userId, initialSubmittedSurveys]);

  const toggleMultiChoice = (questionId: string, option: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[questionId]) ? (prev[questionId] as string[]) : [];
      const exists = current.includes(option);
      const next = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [questionId]: next };
    });
  };

  const submitSurvey = async (survey: SurveyItem) => {
    if (busySurveyId) return;

    const sortedQuestions = [...(survey.survey_questions ?? [])].sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
    );
    if (sortedQuestions.length === 0) {
      return toast.error("This survey has no questions to answer.");
    }

    const payload: Array<{ question_id: string; answer: Json }> = [];
    for (const q of sortedQuestions) {
      const qType = q.question_type ?? "single_choice";
      const val = answers[q.id];
      const provided = isAnswerProvided(qType, val);
      if (q.is_required !== false && !provided) {
        return toast.error(`Please answer: "${q.question_text}"`);
      }
      if (provided && val !== undefined) {
        payload.push({
          question_id: q.id,
          answer: typeof val === "string" ? val.trim() : val,
        });
      }
    }

    if (payload.length === 0) {
      return toast.error("Please answer at least one question before submitting.");
    }

    const isUpdate = submittedSurveys.has(survey.id);
    setBusySurveyId(survey.id);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit_survey",
            surveyId: survey.id,
            answers: payload,
          }),
        });
        const resBody = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(resBody?.error ?? "Unable to save your survey response.");
          router.refresh();
          return;
        }
        setSubmittedSurveys((prev) => {
          const next = new Set(prev);
          next.add(survey.id);
          return next;
        });
        toast.success(isUpdate ? "Response updated" : "Response recorded");
        router.refresh();
        return;
      }

      const supabase = createClient() as unknown as SubmissionsRpcClient;
      const { error } = await supabase.rpc("submit_survey_responses", {
        p_survey_id: survey.id,
        p_answers: payload,
      });

      if (error) {
        const msg = error.message.toLowerCase();
        const isPolicyDenied =
          error.code === "42501" ||
          msg.includes("row-level security") ||
          msg.includes("not permitted") ||
          msg.includes("closed");
        toast.error(
          isPolicyDenied
            ? "This survey is closed or response editing is not permitted for your role."
            : error.message
        );
        router.refresh();
        return;
      }

      setSubmittedSurveys((prev) => {
        const next = new Set(prev);
        next.add(survey.id);
        return next;
      });
      toast.success(isUpdate ? "Response updated" : "Response recorded");
      router.refresh();
    } catch {
      toast.error("Network error while saving your survey response. Please try again.");
    } finally {
      setBusySurveyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {surveys.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No active surveys right now.
          </CardContent>
        </Card>
      ) : (
        surveys.map((s) => {
          const isExpired = Boolean(s.closes_at && new Date(s.closes_at).getTime() <= nowMs);
          const isOpen = s.status === "active" && !isExpired;
          const isAnonymous = Boolean(s.is_anonymous);
          const roleAllowed =
            Array.isArray(s.editable_by_roles) &&
            s.editable_by_roles.some((r) => userRoles.includes(r));
          const canEditSubmitted =
            isOpen && !isAnonymous && Boolean(s.allow_response_editing) && roleAllowed;
          const hasSubmitted = submittedSurveys.has(s.id);
          const locked = (hasSubmitted && !canEditSubmitted) || !isOpen;
          const busy = busySurveyId === s.id;
          const sortedQuestions = [...(s.survey_questions ?? [])].sort(
            (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
          );

          return (
            <Card key={s.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">{s.title}</CardTitle>
                    {isAnonymous && (
                      <Badge variant="outline" className="gap-1 text-xs">
                        <Shield className="h-3 w-3" /> Anonymous
                      </Badge>
                    )}
                  </div>
                  <CardDescription>{s.description}</CardDescription>
                </div>
                <Badge variant={canEditSubmitted ? "secondary" : "outline"}>
                  {!isOpen
                    ? "Closed"
                    : canEditSubmitted
                      ? "Editing enabled"
                      : "Single submission"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                {sortedQuestions.map((q) => {
                  const qType = q.question_type ?? "single_choice";
                  const currentVal = answers[q.id];

                  return (
                    <div key={q.id} className="space-y-2">
                      <p className="text-sm font-medium">
                        {q.question_text}
                        {q.is_required !== false && (
                          <span className="ml-1 text-destructive" aria-hidden="true">
                            *
                          </span>
                        )}
                      </p>

                      {qType === "single_choice" && (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={q.question_text}>
                          {(Array.isArray(q.options) ? q.options : []).map((opt) => (
                            <Button
                              key={opt}
                              type="button"
                              size="sm"
                              aria-pressed={currentVal === opt}
                              disabled={locked || busy}
                              variant={currentVal === opt ? "default" : "outline"}
                              onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                            >
                              {opt}
                            </Button>
                          ))}
                        </div>
                      )}

                      {qType === "multiple_choice" && (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={q.question_text}>
                          {(Array.isArray(q.options) ? q.options : []).map((opt) => {
                            const selectedList = Array.isArray(currentVal) ? currentVal : [];
                            const isSelected = selectedList.includes(opt);
                            return (
                              <Button
                                key={opt}
                                type="button"
                                size="sm"
                                aria-pressed={isSelected}
                                disabled={locked || busy}
                                variant={isSelected ? "default" : "outline"}
                                onClick={() => toggleMultiChoice(q.id, opt)}
                              >
                                {opt}
                              </Button>
                            );
                          })}
                        </div>
                      )}

                      {qType === "rating" && (
                        <div className="flex flex-wrap gap-2" role="group" aria-label={q.question_text}>
                          {[1, 2, 3, 4, 5].map((score) => (
                            <Button
                              key={score}
                              type="button"
                              size="sm"
                              aria-pressed={currentVal === score}
                              disabled={locked || busy}
                              variant={currentVal === score ? "default" : "outline"}
                              onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: score }))}
                            >
                              {score} / 5
                            </Button>
                          ))}
                        </div>
                      )}

                      {qType === "text" && (
                        <Textarea
                          aria-label={q.question_text}
                          disabled={locked || busy}
                          placeholder="Enter your response..."
                          value={typeof currentVal === "string" ? currentVal : ""}
                          onChange={(e) =>
                            setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                        />
                      )}
                    </div>
                  );
                })}

                {locked ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" />
                    {!isOpen
                      ? "This survey is closed."
                      : isAnonymous
                        ? "Anonymous response submitted (cannot be edited after submission)."
                        : !s.allow_response_editing
                          ? "Response submitted (editing is disabled for this survey)."
                          : "Response submitted (editing is not enabled for your role)."}
                  </p>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void submitSurvey(s)}
                  >
                    {busy
                      ? "Saving..."
                      : hasSubmitted
                        ? "Update Response"
                        : "Submit Vote"}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
