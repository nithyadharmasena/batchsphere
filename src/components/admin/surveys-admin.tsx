"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function SurveysAdminManager({
  userId,
  surveys,
}: {
  userId: string;
  surveys: Array<{
    id: string;
    title: string;
    description: string;
    status: string;
    is_anonymous: boolean;
    survey_responses?: Array<{ id: string }>;
  }>;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [questionText, setQuestionText] = React.useState("");
  const [optionsText, setOptionsText] = React.useState("Yes, No, Neutral");

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { data: survey, error } = await supabase
      .from("surveys")
      .insert({
        title: title.trim(),
        description: description.trim(),
        status: "active",
        created_by: userId,
      })
      .select()
      .single();

    if (error || !survey) return toast.error(error?.message ?? "Failed to create survey");

    const options = optionsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    await supabase.from("survey_questions").insert({
      survey_id: survey.id,
      question_text: questionText.trim(),
      question_type: "single_choice",
      options,
      sort_order: 1,
    });

    toast.success("Survey created and published");
    setTitle("");
    setDescription("");
    setQuestionText("");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create Quick Poll / Survey</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            <Input
              required
              placeholder="Survey Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              placeholder="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Input
              required
              placeholder="Primary Question"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
            />
            <Input
              required
              placeholder="Comma-separated options (e.g. Option A, Option B, Option C)"
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
            />
            <Button type="submit">
              <Plus className="h-3.5 w-3.5" /> Launch Survey
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {surveys.map((s) => (
          <Card key={s.id}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">{s.title}</CardTitle>
              <Badge variant={s.status === "active" ? "success" : "secondary"}>{s.status}</Badge>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-1">
              <p>{s.description || "No description"}</p>
              <p className="text-xs font-medium text-foreground">
                {s.survey_responses?.length ?? 0} total responses
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
