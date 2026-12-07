"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BarChart3, Pencil, Plus, Save } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RoleSlug } from "@/types/database";

type SurveyStatus = "draft" | "active" | "closed";
type QuestionType = "single_choice" | "multiple_choice" | "rating" | "text";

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
  closes_at?: string | null;
  target_department_id?: string | null;
  allow_response_editing: boolean;
  editable_by_roles: RoleSlug[];
  survey_questions?: SurveyQuestionRecord[];
  survey_responses?: Array<{ id: string }>;
}

interface EditableQuestionDraft {
  id?: string;
  question_text: string;
  question_type: QuestionType;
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

const QUESTION_TYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: "single_choice", label: "Single Choice" },
  { value: "multiple_choice", label: "Multiple Choice" },
  { value: "rating", label: "Rating (1-5)" },
  { value: "text", label: "Free Text" },
];

function normalizeQuestionType(value: string | undefined): QuestionType {
  if (
    value === "single_choice" ||
    value === "multiple_choice" ||
    value === "rating" ||
    value === "text"
  ) {
    return value;
  }
  return "single_choice";
}

function questionNeedsOptions(type: QuestionType): boolean {
  return type === "single_choice" || type === "multiple_choice";
}

function parseOptions(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function parseOptionalCloseAt(value: string): { ok: true; iso: string | null } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, iso: null };
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "Please enter a valid closing date/time." };
  }
  return { ok: true, iso: parsed.toISOString() };
}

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
  departments: initialDepartments = [],
  isDepartmentScoped = false,
  assignedDepartment = null,
}: {
  userId: string;
  isBatchOwner?: boolean;
  canViewResponses?: boolean;
  surveys: SurveyRecord[];
  roles: Array<{ slug: RoleSlug; name: string }>;
  departments?: Array<{ id: string; code: string; name: string }>;
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}) {
  const router = useRouter();
  const assignedDepartmentId = assignedDepartment?.id ?? null;
  const scopeMissing = isDepartmentScoped && !assignedDepartmentId;
  const availableRoles = roles.length > 0 ? roles : DEFAULT_ROLES;
  const [departments, setDepartments] = React.useState(initialDepartments);

  React.useEffect(() => {
    if (initialDepartments.length > 0) {
      setDepartments(initialDepartments);
      return;
    }
    let cancelled = false;
    const supabase = createClient();
    void supabase
      .from("departments")
      .select("id, code, name")
      .order("code")
      .then(({ data }) => {
        if (!cancelled && data) {
          setDepartments(data);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialDepartments]);

  const deptById = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [questionText, setQuestionText] = React.useState("");
  const [questionType, setQuestionType] = React.useState<QuestionType>("single_choice");
  const [optionsText, setOptionsText] = React.useState("Yes, No, Neutral");
  const [status, setStatus] = React.useState<SurveyStatus>("draft");
  const [targetDeptId, setTargetDeptId] = React.useState(assignedDepartmentId ?? "");
  const [isAnonymous, setIsAnonymous] = React.useState(false);
  const [closesAt, setClosesAt] = React.useState("");
  const [allowEditing, setAllowEditing] = React.useState(false);
  const [editableRoles, setEditableRoles] = React.useState<RoleSlug[]>(["student"]);
  const [creating, setCreating] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const [editingSurvey, setEditingSurvey] = React.useState<SurveyRecord | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<SurveyStatus>("draft");
  const [editTargetDeptId, setEditTargetDeptId] = React.useState("");
  const [editIsAnonymous, setEditIsAnonymous] = React.useState(false);
  const [editClosesAt, setEditClosesAt] = React.useState("");
  const [editAllowEditing, setEditAllowEditing] = React.useState(false);
  const [editRoles, setEditRoles] = React.useState<RoleSlug[]>(["student"]);
  const [editQuestions, setEditQuestions] = React.useState<EditableQuestionDraft[]>([]);
  const [savingEdit, setSavingEdit] = React.useState(false);

  React.useEffect(() => {
    if (isDepartmentScoped) {
      setTargetDeptId(assignedDepartmentId ?? "");
    }
  }, [isDepartmentScoped, assignedDepartmentId]);

  const openEditDialog = (survey: SurveyRecord) => {
    setEditingSurvey(survey);
    setEditTitle(survey.title);
    setEditDescription(survey.description ?? "");
    setEditStatus((survey.status as SurveyStatus) || "draft");
    setEditTargetDeptId(
      isDepartmentScoped ? assignedDepartmentId ?? "" : survey.target_department_id ?? ""
    );
    setEditIsAnonymous(Boolean(survey.is_anonymous));
    setEditClosesAt(toDatetimeLocalValue(survey.closes_at));
    setEditAllowEditing(Boolean(survey.allow_response_editing) && !survey.is_anonymous);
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
        question_type: normalizeQuestionType(q.question_type),
        optionsText: Array.isArray(q.options) ? q.options.join(", ") : "",
        sort_order: q.sort_order,
      }))
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || scopeMissing) return;

    const trimmedTitle = title.trim();
    const trimmedQuestion = questionText.trim();
    if (!trimmedTitle) {
      return toast.error("Survey title is required.");
    }
    if (!trimmedQuestion) {
      return toast.error("Primary question is required.");
    }

    const options = questionNeedsOptions(questionType) ? parseOptions(optionsText) : [];
    if (questionNeedsOptions(questionType) && options.length === 0) {
      return toast.error("Choice questions require at least one option.");
    }

    const closesCheck = parseOptionalCloseAt(closesAt);
    if (!closesCheck.ok) {
      return toast.error(closesCheck.error);
    }

    const effectiveAllowEditing = !isAnonymous && allowEditing;
    if (effectiveAllowEditing && editableRoles.length === 0) {
      return toast.error("Select at least one role allowed to edit responses.");
    }

    setCreating(true);
    try {
      const effectiveTargetDeptId = isDepartmentScoped
        ? assignedDepartmentId
        : targetDeptId || null;
      const supabase = createClient();
      const { data: survey, error } = await supabase
        .from("surveys")
        .insert({
          title: trimmedTitle,
          description: description.trim(),
          status,
          target_department_id: effectiveTargetDeptId,
          is_anonymous: isAnonymous,
          closes_at: closesCheck.iso,
          allow_response_editing: effectiveAllowEditing,
          editable_by_roles: editableRoles.length > 0 ? editableRoles : ["student"],
          created_by: userId,
        })
        .select()
        .single();

      if (error || !survey) {
        return toast.error(error?.message ?? "Failed to create survey");
      }

      const { error: qErr } = await supabase.from("survey_questions").insert({
        survey_id: survey.id,
        question_text: trimmedQuestion,
        question_type: questionType,
        options,
        sort_order: 1,
      });

      if (qErr) {
        return toast.error(qErr.message);
      }

      toast.success(status === "active" ? "Survey created and published" : "Survey created");
      triggerSuccessFeedback({
        title: status === "active" ? "Survey Published" : "Survey Created",
        description: trimmedTitle,
      });
      setTitle("");
      setDescription("");
      setQuestionText("");
      setQuestionType("single_choice");
      setOptionsText("Yes, No, Neutral");
      setStatus("draft");
      setTargetDeptId(isDepartmentScoped ? assignedDepartmentId ?? "" : "");
      setIsAnonymous(false);
      setClosesAt("");
      setAllowEditing(false);
      setEditableRoles(["student"]);
      router.refresh();
    } catch {
      toast.error("Network error while creating survey");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSurvey || savingEdit) return;

    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      return toast.error("Survey title is required.");
    }

    const closesCheck = parseOptionalCloseAt(editClosesAt);
    if (!closesCheck.ok) {
      return toast.error(closesCheck.error);
    }

    const effectiveAllowEditing = !editIsAnonymous && editAllowEditing;
    if (effectiveAllowEditing && editRoles.length === 0) {
      return toast.error("Select at least one role allowed to edit responses.");
    }

    const validatedQuestions: Array<{
      id?: string;
      question_text: string;
      question_type: QuestionType;
      options: string[];
      sort_order: number;
    }> = [];

    for (let i = 0; i < editQuestions.length; i += 1) {
      const q = editQuestions[i];
      const trimmedText = q.question_text.trim();
      const parsedOptions = questionNeedsOptions(q.question_type) ? parseOptions(q.optionsText) : [];

      if (!trimmedText) {
        return toast.error(`Question ${i + 1} must have text.`);
      }
      if (questionNeedsOptions(q.question_type) && parsedOptions.length === 0) {
        return toast.error(`Question ${i + 1} requires at least one option.`);
      }

      validatedQuestions.push({
        id: q.id,
        question_text: trimmedText,
        question_type: q.question_type,
        options: parsedOptions,
        sort_order: i + 1,
      });
    }

    setSavingEdit(true);
    try {
      const effectiveEditTargetDeptId = isDepartmentScoped
        ? assignedDepartmentId
        : editTargetDeptId || null;
      const supabase = createClient();
      const { error: surveyErr } = await supabase
        .from("surveys")
        .update({
          title: trimmedTitle,
          description: editDescription.trim(),
          status: editStatus,
          target_department_id: effectiveEditTargetDeptId,
          is_anonymous: editIsAnonymous,
          closes_at: closesCheck.iso,
          allow_response_editing: effectiveAllowEditing,
          editable_by_roles: editRoles.length > 0 ? editRoles : ["student"],
        })
        .eq("id", editingSurvey.id);

      if (surveyErr) {
        return toast.error(surveyErr.message);
      }

      const origById = new Map(
        (editingSurvey.survey_questions ?? []).map((q) => [q.id, q])
      );

      for (const q of validatedQuestions) {
        if (q.id) {
          const orig = origById.get(q.id);
          const origOpts = Array.isArray(orig?.options) ? orig.options.join(", ") : "";
          const origType = normalizeQuestionType(orig?.question_type);
          if (
            orig &&
            (orig.question_text !== q.question_text ||
              origType !== q.question_type ||
              origOpts !== q.options.join(", "))
          ) {
            const { error: qUpdateErr } = await supabase
              .from("survey_questions")
              .update({
                question_text: q.question_text,
                question_type: q.question_type,
                options: q.options,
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
            question_text: q.question_text,
            question_type: q.question_type,
            options: q.options,
            sort_order: q.sort_order,
          });
          if (qInsertErr) {
            return toast.error(qInsertErr.message);
          }
        }
      }

      toast.success("Survey updated");
      triggerSuccessFeedback({
        title: "Survey Updated",
        description: trimmedTitle,
      });
      setEditingSurvey(null);
      router.refresh();
    } catch {
      toast.error("Network error while updating survey");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickPatch = async (
    id: string,
    patch: { status?: SurveyStatus; target_department_id?: string | null }
  ) => {
    if (busyId || scopeMissing) return;
    setBusyId(id);
    try {
      const safePatch =
        isDepartmentScoped && patch.target_department_id !== undefined
          ? { ...patch, target_department_id: assignedDepartmentId }
          : patch;
      const supabase = createClient();
      const { error } = await supabase.from("surveys").update(safePatch).eq("id", id);
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Survey settings updated");
      triggerSuccessFeedback({
        title: "Survey Updated",
        description: "Survey status and audience settings saved.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating survey");
    } finally {
      setBusyId(null);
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
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  required
                  placeholder="Primary Question"
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                />
              </div>
              <select
                aria-label="Primary question type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as QuestionType)}
                className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
              >
                {QUESTION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {questionNeedsOptions(questionType) ? (
              <Input
                required
                placeholder="Comma-separated options (e.g. Option A, Option B, Option C)"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                {questionType === "rating"
                  ? "Respondents will rate on a 1 to 5 scale."
                  : "Respondents will provide a free-text answer."}
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="new-survey-status" className="text-xs font-medium">
                  Initial Status
                </label>
                <select
                  id="new-survey-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SurveyStatus)}
                  className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="new-survey-department" className="text-xs font-medium">
                  Target Audience
                </label>
                {isDepartmentScoped ? (
                  <div
                    id="new-survey-department"
                    className="flex h-9 items-center rounded-md border border-border/70 bg-muted/40 px-3 text-xs font-medium text-foreground"
                  >
                    Scoped to:{" "}
                    {assignedDepartment
                      ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                      : "Unassigned Department"}
                  </div>
                ) : (
                  <select
                    id="new-survey-department"
                    value={targetDeptId}
                    onChange={(e) => setTargetDeptId(e.target.value)}
                    className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
                  >
                    <option value="">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="new-survey-closes-at" className="text-xs font-medium">
                  Closes At (optional)
                </label>
                <Input
                  id="new-survey-closes-at"
                  type="datetime-local"
                  value={closesAt}
                  onChange={(e) => setClosesAt(e.target.value)}
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Anonymous Survey</span>
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsAnonymous(checked);
                    if (checked) setAllowEditing(false);
                  }}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Allow Response Editing</span>
                <input
                  type="checkbox"
                  disabled={isAnonymous}
                  checked={!isAnonymous && allowEditing}
                  onChange={(e) => setAllowEditing(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>
            </div>

            {!isAnonymous && allowEditing && (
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

            <Button type="submit" disabled={creating || scopeMissing}>
              <Plus className="h-3.5 w-3.5" /> {creating ? "Creating..." : "Create Survey"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {surveys.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <BarChart3 className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No surveys created yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Create a quick poll or feedback survey above to gather batch responses.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {surveys.map((s) => {
            const targetDept = s.target_department_id
              ? deptById.get(s.target_department_id)
              : null;

            return (
              <Card key={s.id} className="glass-surface">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <CardTitle className="text-base">{s.title}</CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    {s.is_anonymous && <Badge variant="outline">Anonymous</Badge>}
                    <Badge variant={s.status === "active" ? "success" : "secondary"}>{s.status}</Badge>
                    <Badge variant="outline">
                      {targetDept ? targetDept.code : "All Departments"}
                    </Badge>
                    {(s.is_anonymous ? isBatchOwner : canViewResponses) && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/admin/surveys/${s.id}/responses`}>
                          <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> Responses
                        </Link>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEditDialog(s)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Open / Edit
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm text-muted-foreground">
                  <p>{s.description || "No description"}</p>
                  <p className="text-xs font-medium text-foreground">
                    {s.survey_responses?.length ?? 0} total responses ·{" "}
                    {s.survey_questions?.length ?? 0} question(s) ·{" "}
                    {s.is_anonymous
                      ? "Anonymous (editing disabled)"
                      : s.allow_response_editing
                        ? "Editing enabled"
                        : "Editing disabled"}
                  </p>
                  <div className="grid gap-2 border-t border-border/50 pt-2.5 sm:grid-cols-2">
                    <select
                      aria-label={`Status for ${s.title}`}
                      value={s.status}
                      disabled={busyId === s.id}
                      onChange={(e) =>
                        void handleQuickPatch(s.id, {
                          status: e.target.value as SurveyStatus,
                        })
                      }
                      className="h-8 w-full rounded-md border border-input/90 bg-background/85 px-2.5 text-xs shadow-sm aurora-ring"
                    >
                      <option value="draft">Draft</option>
                      <option value="active">Active</option>
                      <option value="closed">Closed</option>
                    </select>
                    {isDepartmentScoped ? (
                      <div className="flex h-8 items-center rounded-md border border-border/70 bg-muted/40 px-2.5 text-xs font-medium text-foreground">
                        Scoped to:{" "}
                        {assignedDepartment
                          ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                          : "Unassigned"}
                      </div>
                    ) : (
                      <select
                        aria-label={`Target department for ${s.title}`}
                        value={s.target_department_id ?? ""}
                        disabled={busyId === s.id}
                        onChange={(e) =>
                          void handleQuickPatch(s.id, {
                            target_department_id: e.target.value || null,
                          })
                        }
                        className="h-8 w-full rounded-md border border-input/90 bg-background/85 px-2.5 text-xs shadow-sm aurora-ring"
                      >
                        <option value="">All Departments</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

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

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="edit-survey-department" className="text-xs font-medium">
                  Target Audience
                </label>
                {isDepartmentScoped ? (
                  <div
                    id="edit-survey-department"
                    className="flex h-9 items-center rounded-md border border-border/70 bg-muted/40 px-3 text-xs font-medium text-foreground"
                  >
                    Scoped to:{" "}
                    {assignedDepartment
                      ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                      : "Unassigned Department"}
                  </div>
                ) : (
                  <select
                    id="edit-survey-department"
                    value={editTargetDeptId}
                    onChange={(e) => setEditTargetDeptId(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="edit-survey-closes-at" className="text-xs font-medium">
                  Closes At (optional)
                </label>
                <Input
                  id="edit-survey-closes-at"
                  type="datetime-local"
                  value={editClosesAt}
                  onChange={(e) => setEditClosesAt(e.target.value)}
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Anonymous Survey</span>
                <input
                  type="checkbox"
                  checked={editIsAnonymous}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEditIsAnonymous(checked);
                    if (checked) setEditAllowEditing(false);
                  }}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">Allow Response Editing</span>
                <input
                  type="checkbox"
                  disabled={editIsAnonymous}
                  checked={!editIsAnonymous && editAllowEditing}
                  onChange={(e) => setEditAllowEditing(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </label>
            </div>

            {!editIsAnonymous && editAllowEditing && (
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
                        question_type: "single_choice",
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
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="sm:col-span-2">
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
                    </div>
                    <select
                      aria-label={`Question ${idx + 1} type`}
                      value={q.question_type}
                      onChange={(e) =>
                        setEditQuestions((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, question_type: e.target.value as QuestionType }
                              : item
                          )
                        )
                      }
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      {QUESTION_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {questionNeedsOptions(q.question_type) && (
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
                  )}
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
