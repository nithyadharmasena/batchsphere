"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BarChart3, Pencil, Plus, Save } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RoleSlug } from "@/types/database";

type SurveyStatus = "draft" | "active" | "closed";

interface SurveyQuestionRecord {
  id: string;
  question_text: string;
  question_type: string;
  options: string[];
  sort_order: number;
}

interface SurveyRecord {
  id: string;
  title: string;
  description: string;
  status: string;
  is_anonymous: boolean;
  allow_response_editing: boolean;
  editable_by_roles: RoleSlug[];
  survey_questions?: SurveyQuestionRecord[];
  survey_responses?: Array<{ id: string }>;
}

interface EditableQuestionDraft {
  id?: string;
  question_text: string;
  optionsText: string;
  sort_order: number;
}

const DEFAULT_ROLES: Array<{ slug: RoleSlug; name: string }> = [
  { slug: "student", name: "Student" },
  { slug: "department_representative", name: "Department Representative" },
  { slug: "academic_representative", name: "Academic Representative" },
  { slug: "event_coordinator", name: "Event Coordinator" },
  { slug: "finance_representative", name: "Finance Representative" },
  { slug: "assistant_representative", name: "Assistant Representative" },
  { slug: "main_representative", name: "Main Representative" },
  { slug: "batch_owner", name: "Batch Owner" },
];

function toggleRoleInList(list: RoleSlug[], role: RoleSlug, checked: boolean): RoleSlug[] {
  if (checked) {
    return list.includes(role) ? list : [...list, role];
  }
  return list.filter((r) => r !== role);
}

export function SurveysAdminManager({
  userId,
  isBatchOwner = false,
  canViewResponses = false,
  surveys,
  roles,
}: {
  userId: string;
  isBatchOwner?: boolean;
  canViewResponses?: boolean;
  surveys: SurveyRecord[];
  roles: Array<{ slug: RoleSlug; name: string }>;
}) {
  const router = useRouter();
  const availableRoles = roles.length > 0 ? roles : DEFAULT_ROLES;

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [questionText, setQuestionText] = React.useState("");
  const [optionsText, setOptionsText] = React.useState("Yes, No, Neutral");
  const [status, setStatus] = React.useState<SurveyStatus>("draft");
  const [allowEditing, setAllowEditing] = React.useState(false);
  const [editableRoles, setEditableRoles] = React.useState<RoleSlug[]>(["student"]);
  const [creating, setCreating] = React.useState(false);

  const [editingSurvey, setEditingSurvey] = React.useState<SurveyRecord | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<SurveyStatus>("draft");
  const [editAllowEditing, setEditAllowEditing] = React.useState(false);
  const [editRoles, setEditRoles] = React.useState<RoleSlug[]>(["student"]);
  const [editQuestions, setEditQuestions] = React.useState<EditableQuestionDraft[]>([]);
  const [savingEdit, setSavingEdit] = React.useState(false);

  const openEditDialog = (survey: SurveyRecord) => {
    setEditingSurvey(survey);
    setEditTitle(survey.title);
    setEditDescription(survey.description ?? "");
    setEditStatus((survey.status as SurveyStatus) || "draft");
    setEditAllowEditing(Boolean(survey.allow_response_editing));
    setEditRoles(
      Array.isArray(survey.editable_by_roles) && survey.editable_by_roles.length > 0
        ? survey.editable_by_roles
        : ["student"]
    );
    const sortedQuestions = [...(survey.survey_questions ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order
    );
    setEditQuestions(
      sortedQuestions.map((q) => ({
        id: q.id,
        question_text: q.question_text,
        optionsText: Array.isArray(q.options) ? q.options.join(", ") : "",
        sort_order: q.sort_order,
      }))
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (allowEditing && editableRoles.length === 0) {
      return toast.error("Select at least one role allowed to edit responses.");
    }

    setCreating(true);
    try {
      const supabase = createClient();
      const { data: survey, error } = await supabase
        .from("surveys")
        .insert({
          title: title.trim(),
          description: description.trim(),
          status,
          allow_response_editing: allowEditing,
          editable_by_roles: editableRoles.length > 0 ? editableRoles : ["student"],
          created_by: userId,
        })
        .select()
        .single();

      if (error || !survey) {
        return toast.error(error?.message ?? "Failed to create survey");
      }

      const options = optionsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const { error: qErr } = await supabase.from("survey_questions").insert({
        survey_id: survey.id,
        question_text: questionText.trim(),
        question_type: "single_choice",
        options,
        sort_order: 1,
      });

      if (qErr) {
        return toast.error(qErr.message);
      }

      toast.success(status === "active" ? "Survey created and published" : "Survey created");
      setTitle("");
      setDescription("");
      setQuestionText("");
      setStatus("draft");
      setAllowEditing(false);
      setEditableRoles(["student"]);
      router.refresh();
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSurvey) return;
    if (!editTitle.trim()) {
      return toast.error("Survey title is required.");
    }
    if (editAllowEditing && editRoles.length === 0) {
      return toast.error("Select at least one role allowed to edit responses.");
    }

    setSavingEdit(true);
    try {
      const supabase = createClient();
      const { error: surveyErr } = await supabase
        .from("surveys")
        .update({
          title: editTitle.trim(),
          description: editDescription.trim(),
          status: editStatus,
          allow_response_editing: editAllowEditing,
          editable_by_roles: editRoles.length > 0 ? editRoles : ["student"],
        })
        .eq("id", editingSurvey.id);

      if (surveyErr) {
        return toast.error(surveyErr.message);
      }

      const origById = new Map(
        (editingSurvey.survey_questions ?? []).map((q) => [q.id, q])
      );

      for (let i = 0; i < editQuestions.length; i += 1) {
        const q = editQuestions[i];
        const trimmedText = q.question_text.trim();
        const parsedOptions = q.optionsText
          .split(",")
          .map((opt) => opt.trim())
          .filter(Boolean);

        if (!trimmedText || parsedOptions.length === 0) {
          return toast.error("Each question must have text and at least one option.");
        }

        if (q.id) {
          const orig = origById.get(q.id);
          const origOpts = Array.isArray(orig?.options) ? orig.options.join(", ") : "";
          if (orig && (orig.question_text !== trimmedText || origOpts !== parsedOptions.join(", "))) {
            const { error: qUpdateErr } = await supabase
              .from("survey_questions")
              .update({
                question_text: trimmedText,
                options: parsedOptions,
              })
              .eq("id", q.id)
              .eq("survey_id", editingSurvey.id);

            if (qUpdateErr) {
              return toast.error(qUpdateErr.message);
            }
          }
        } else {
          const { error: qInsertErr } = await supabase.from("survey_questions").insert({
            survey_id: editingSurvey.id,
            question_text: trimmedText,
            question_type: "single_choice",
            options: parsedOptions,
            sort_order: i + 1,
          });
          if (qInsertErr) {
            return toast.error(qInsertErr.message);
          }
        }
      }

      toast.success("Survey updated");
      setEditingSurvey(null);
      router.refresh();
    } finally {
      setSavingEdit(false);
    }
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

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="new-survey-status" className="text-xs font-medium">
                  Initial Status
                </label>
                <select
                  id="new-survey-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SurveyStatus)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Allow Response Editing</span>
                <input
                  type="checkbox"
                  checked={allowEditing}
                  onChange={(e) => setAllowEditing(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>
            </div>

            {allowEditing && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-xs font-medium">Roles Allowed to Edit Responses</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {availableRoles.map((r) => (
                    <label key={r.slug} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={editableRoles.includes(r.slug)}
                        onChange={(e) =>
                          setEditableRoles((prev) => toggleRoleInList(prev, r.slug, e.target.checked))
                        }
                        className="h-3.5 w-3.5 rounded border-input accent-primary"
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <Button type="submit" disabled={creating}>
              <Plus className="h-3.5 w-3.5" /> {creating ? "Creating..." : "Create Survey"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {surveys.map((s) => (
          <Card key={s.id}>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-base">{s.title}</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={s.status === "active" ? "success" : "secondary"}>{s.status}</Badge>
                {(s.is_anonymous ? isBatchOwner : canViewResponses) && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/admin/surveys/${s.id}/responses`}>
                      <BarChart3 className="h-3.5 w-3.5" /> Responses
                    </Link>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEditDialog(s)}
                >
                  <Pencil className="h-3.5 w-3.5" /> Open / Edit
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>{s.description || "No description"}</p>
              <p className="text-xs font-medium text-foreground">
                {s.survey_responses?.length ?? 0} total responses ·{" "}
                {s.survey_questions?.length ?? 0} question(s) ·{" "}
                {s.allow_response_editing ? "Editing enabled" : "Editing disabled"}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={editingSurvey !== null} onOpenChange={(open) => !open && setEditingSurvey(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Survey</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="edit-survey-title" className="text-xs font-medium">
                Title
              </label>
              <Input
                id="edit-survey-title"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-survey-description" className="text-xs font-medium">
                Description
              </label>
              <Textarea
                id="edit-survey-description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="edit-survey-status" className="text-xs font-medium">
                  Status
                </label>
                <select
                  id="edit-survey-status"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as SurveyStatus)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Allow Response Editing</span>
                <input
                  type="checkbox"
                  checked={editAllowEditing}
                  onChange={(e) => setEditAllowEditing(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>
            </div>

            {editAllowEditing && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-xs font-medium">Roles Allowed to Edit Responses</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {availableRoles.map((r) => (
                    <label key={r.slug} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={editRoles.includes(r.slug)}
                        onChange={(e) =>
                          setEditRoles((prev) => toggleRoleInList(prev, r.slug, e.target.checked))
                        }
                        className="h-3.5 w-3.5 rounded border-input accent-primary"
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3 rounded-md border p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium">Questions</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setEditQuestions((prev) => [
                      ...prev,
                      {
                        question_text: "",
                        optionsText: "Yes, No, Neutral",
                        sort_order: prev.length + 1,
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Question
                </Button>
              </div>
              {editQuestions.map((q, idx) => (
                <div key={q.id ?? `new-${idx}`} className="space-y-2 rounded border p-2.5">
                  <Input
                    required
                    placeholder={`Question ${idx + 1}`}
                    value={q.question_text}
                    onChange={(e) =>
                      setEditQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, question_text: e.target.value } : item
                        )
                      )
                    }
                  />
                  <Input
                    required
                    placeholder="Comma-separated options"
                    value={q.optionsText}
                    onChange={(e) =>
                      setEditQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, optionsText: e.target.value } : item
                        )
                      )
                    }
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingSurvey(null)}
                disabled={savingEdit}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                <Save className="h-3.5 w-3.5" />
                {savingEdit ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
