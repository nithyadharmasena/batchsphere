"use client";

import * as React from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function PortalSurveysClient({
  userId,
  surveys,
}: {
  userId: string;
  surveys: Array<{
    id: string;
    title: string;
    description: string;
    survey_questions: Array<{ id: string; question_text: string; options: string[] }>;
  }>;
}) {
  const [selected, setSelected] = React.useState<Record<string, string>>({});

  const submitVote = async (surveyId: string, questionId: string) => {
    const answer = selected[questionId];
    if (!answer) return toast.error("Please select an option");
    const supabase = createClient();
    const { error } = await supabase.from("survey_responses").upsert(
      {
        survey_id: surveyId,
        question_id: questionId,
        respondent_id: userId,
        answer,
      },
      { onConflict: "survey_id,question_id,respondent_id" }
    );
    if (error) return toast.error(error.message);
    toast.success("Response recorded");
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
        surveys.map((s) => (
          <Card key={s.id}>
            <CardHeader>
              <CardTitle className="text-base">{s.title}</CardTitle>
              <CardDescription>{s.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {s.survey_questions?.map((q) => (
                <div key={q.id} className="space-y-2">
                  <p className="text-sm font-medium">{q.question_text}</p>
                  <div className="flex flex-wrap gap-2">
                    {(Array.isArray(q.options) ? q.options : []).map((opt) => (
                      <Button
                        key={opt}
                        type="button"
                        size="sm"
                        variant={selected[q.id] === opt ? "default" : "outline"}
                        onClick={() => setSelected((prev) => ({ ...prev, [q.id]: opt }))}
                      >
                        {opt}
                      </Button>
                    ))}
                  </div>
                  <Button size="sm" onClick={() => submitVote(s.id, q.id)}>
                    Submit Vote
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
