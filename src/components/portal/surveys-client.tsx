"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RoleSlug } from "@/types/database";
import type { Json } from "@/types/supabase";

interface SurveyItem {
  id: string;
  title: string;
  description: string;
  status: string;
  closes_at: string | null;
  allow_response_editing: boolean;
  editable_by_roles: RoleSlug[];
  survey_questions: Array<{ id: string; question_text: string; options: string[] }>;
}

interface ExistingResponse {
  survey_id: string;
  question_id: string;
  answer: Json;
  submitted_at: string;
  updated_at: string;
}

function normalizeAnswer(answer: Json): string {
  return typeof answer === "string" ? answer : JSON.stringify(answer);
}

export function PortalSurveysClient({
  userId,
  userRoles,
  surveys,
  existingResponses,
}: {
  userId: string;
  userRoles: RoleSlug[];
  surveys: SurveyItem[];
  existingResponses: ExistingResponse[];
}) {
  const router = useRouter();

  const initialAnswers = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const r of existingResponses) {
      map[r.question_id] = normalizeAnswer(r.answer);
    }
    return map;
  }, [existingResponses]);

  const [selected, setSelected] = React.useState<Record<string, string>>(initialAnswers);
  const [submittedAnswers, setSubmittedAnswers] = React.useState<Record<string, string>>(initialAnswers);
  const [busyQuestionId, setBusyQuestionId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSelected(initialAnswers);
    setSubmittedAnswers(initialAnswers);
  }, [initialAnswers]);

  const submitVote = async (survey: SurveyItem, questionId: string) => {
    const answer = selected[questionId];
    if (!answer) return toast.error("Please select an option");

    const isUpdate = Object.prototype.hasOwnProperty.call(submittedAnswers, questionId);
    setBusyQuestionId(questionId);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("survey_responses").upsert(
        {
          survey_id: survey.id,
          question_id: questionId,
          respondent_id: userId,
          answer,
        },
        { onConflict: "survey_id,question_id,respondent_id" }
      );

      if (error) {
        const isPolicyDenied =
          error.code === "42501" || error.message.toLowerCase().includes("row-level security");
        toast.error(
          isPolicyDenied
            ? "This survey is closed or response editing is not permitted for your role."
            : error.message
        );
        router.refresh();
        return;
      }

      setSubmittedAnswers((prev) => ({ ...prev, [questionId]: answer }));
      toast.success(isUpdate ? "Response updated" : "Response recorded");
      router.refresh();
    } finally {
      setBusyQuestionId(null);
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
          const isExpired = Boolean(s.closes_at && new Date(s.closes_at).getTime() <= Date.now());
          const isOpen = s.status === "active" && !isExpired;
          const roleAllowed =
            Array.isArray(s.editable_by_roles) &&
            s.editable_by_roles.some((r) => userRoles.includes(r));
          const canEditSubmitted = isOpen && Boolean(s.allow_response_editing) && roleAllowed;

          return (
            <Card key={s.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="text-base">{s.title}</CardTitle>
                  <CardDescription>{s.description}</CardDescription>
                </div>
                <Badge variant={s.allow_response_editing && roleAllowed ? "secondary" : "outline"}>
                  {!isOpen
                    ? "Closed"
                    : s.allow_response_editing && roleAllowed
                      ? "Editing enabled"
                      : "Single submission"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                {s.survey_questions?.map((q) => {
                  const hasSubmitted = Object.prototype.hasOwnProperty.call(submittedAnswers, q.id);
                  const locked = (hasSubmitted && !canEditSubmitted) || !isOpen;
                  const busy = busyQuestionId === q.id;

                  return (
                    <div key={q.id} className="space-y-2">
                      <p className="text-sm font-medium">{q.question_text}</p>
                      <div className="flex flex-wrap gap-2">
                        {(Array.isArray(q.options) ? q.options : []).map((opt) => (
                          <Button
                            key={opt}
                            type="button"
                            size="sm"
                            disabled={locked || busy}
                            variant={selected[q.id] === opt ? "default" : "outline"}
                            onClick={() => setSelected((prev) => ({ ...prev, [q.id]: opt }))}
                          >
                            {opt}
                          </Button>
                        ))}
                      </div>

                      {locked ? (
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Lock className="h-3.5 w-3.5" />
                          {!isOpen
                            ? "This survey is closed."
                            : !s.allow_response_editing
                              ? "Response submitted (editing is disabled for this survey)."
                              : "Response submitted (editing is not enabled for your role)."}
                        </p>
                      ) : (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void submitVote(s, q.id)}
                        >
                          {busy
                            ? "Saving..."
                            : hasSubmitted
                              ? "Update Response"
                              : "Submit Vote"}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
