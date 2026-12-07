"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckSquare, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import type { ContentVisibilityStatus } from "@/types/database";

const VISIBILITY_OPTIONS: Array<{ value: ContentVisibilityStatus; label: string }> = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "hidden", label: "Hidden" },
  { value: "archived", label: "Archived" },
];

function visibilityBadgeVariant(status: ContentVisibilityStatus) {
  switch (status) {
    case "published":
      return "success" as const;
    case "hidden":
      return "warning" as const;
    case "archived":
      return "outline" as const;
    case "draft":
    default:
      return "secondary" as const;
  }
}

export function TasksAdminManager({
  tasks,
  modules,
  departments = [],
  isDepartmentScoped = false,
  assignedDepartment = null,
}: {
  userId: string;
  tasks: Array<{
    id: string;
    title: string;
    due_date: string | null;
    priority: string;
    visibility_status?: ContentVisibilityStatus;
    target_department_id?: string | null;
    module?: { code: string; title: string } | null;
    task_submissions?: Array<{ id: string }>;
  }>;
  modules: Array<{ id: string; code: string; title: string }>;
  departments?: Array<{ id: string; code: string; name: string }>;
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}) {
  const router = useRouter();
  const assignedDepartmentId = assignedDepartment?.id ?? null;
  const scopeMissing = isDepartmentScoped && !assignedDepartmentId;
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [moduleId, setModuleId] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [priority, setPriority] = React.useState("medium");
  const [visibilityStatus, setVisibilityStatus] =
    React.useState<ContentVisibilityStatus>("published");
  const [targetDeptId, setTargetDeptId] = React.useState(assignedDepartmentId ?? "");
  const [submitting, setSubmitting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isDepartmentScoped) {
      setTargetDeptId(assignedDepartmentId ?? "");
    }
  }, [isDepartmentScoped, assignedDepartmentId]);

  const deptById = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || scopeMissing) return;
    setSubmitting(true);
    try {
      const effectiveDeptId = isDepartmentScoped ? assignedDepartmentId : targetDeptId || null;
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          module_id: moduleId || null,
          due_date: dueDate ? new Date(dueDate).toISOString() : null,
          priority,
          visibility_status: visibilityStatus,
          target_department_id: effectiveDeptId,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to create task");
        return;
      }
      toast.success(visibilityStatus === "published" ? "Task created" : "Task saved");
      triggerSuccessFeedback({
        title: visibilityStatus === "published" ? "Task Created" : "Task Saved",
        description: title.trim(),
      });
      setTitle("");
      setDescription("");
      setModuleId("");
      setDueDate("");
      setPriority("medium");
      setVisibilityStatus("published");
      setTargetDeptId(isDepartmentScoped ? assignedDepartmentId ?? "" : "");
      router.refresh();
    } catch {
      toast.error("Network error while creating task");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatch = async (
    id: string,
    patch: {
      visibility_status?: ContentVisibilityStatus;
      target_department_id?: string | null;
    }
  ) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to update task");
        return;
      }
      toast.success("Task visibility updated");
      triggerSuccessFeedback({
        title: "Task Updated",
        description: "Visibility and targeting settings saved.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating task");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">Create Task / Assignment</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="admin-task-title" className="block text-xs font-medium text-muted-foreground">
                Task Title
              </label>
              <Input
                id="admin-task-title"
                required
                placeholder="Task Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="admin-task-module" className="block text-xs font-medium text-muted-foreground">
                Module
              </label>
              <select
                id="admin-task-module"
                value={moduleId}
                onChange={(e) => setModuleId(e.target.value)}
                className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
              >
                <option value="">General Batch Task</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="admin-task-due" className="block text-xs font-medium text-muted-foreground">
                Due Date (optional)
              </label>
              <Input
                id="admin-task-due"
                type="datetime-local"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="admin-task-visibility" className="block text-xs font-medium text-muted-foreground">
                Visibility
              </label>
              <select
                id="admin-task-visibility"
                value={visibilityStatus}
                onChange={(e) =>
                  setVisibilityStatus(e.target.value as ContentVisibilityStatus)
                }
                className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
              >
                {VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="admin-task-department" className="block text-xs font-medium text-muted-foreground">
                Target Audience
              </label>
              {isDepartmentScoped ? (
                <div
                  id="admin-task-department"
                  className="flex h-9 items-center rounded-md border border-border/70 bg-muted/40 px-3 text-xs font-medium text-foreground"
                >
                  Scoped to:{" "}
                  {assignedDepartment
                    ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                    : "Unassigned Department"}
                </div>
              ) : (
                <select
                  id="admin-task-department"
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
              <label htmlFor="admin-task-priority" className="block text-xs font-medium text-muted-foreground">
                Priority
              </label>
              <select
                id="admin-task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
              </select>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="admin-task-instructions" className="block text-xs font-medium text-muted-foreground">
                Instructions
              </label>
              <Textarea
                id="admin-task-instructions"
                placeholder="Instructions..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full" disabled={submitting || scopeMissing}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                {submitting ? "Creating..." : "Create Task"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {tasks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <CheckSquare className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No tasks created yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Create an assignment or batch task above to track deadlines and submissions.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {tasks.map((t) => {
            const currentVisibility: ContentVisibilityStatus =
              t.visibility_status ?? "published";
            const targetDept = t.target_department_id
              ? deptById.get(t.target_department_id)
              : null;

            return (
              <Card key={t.id} className="glass-surface">
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base">{t.title}</CardTitle>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={visibilityBadgeVariant(currentVisibility)}
                        className="capitalize"
                      >
                        {currentVisibility}
                      </Badge>
                      <Badge variant="outline">
                        {targetDept ? targetDept.code : "All Departments"}
                      </Badge>
                    </div>
                  </div>
                  <Badge variant={t.priority === "high" ? "destructive" : "secondary"} className="capitalize">
                    {t.priority}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2 text-xs text-muted-foreground">
                  <p>{t.module ? `${t.module.code} — ${t.module.title}` : "General Batch Task"}</p>
                  <p>Due: {formatDateTime(t.due_date)}</p>
                  <p className="font-medium text-foreground">
                    {t.task_submissions?.length ?? 0} submissions
                  </p>

                  <div className="grid gap-2 border-t border-border/50 pt-2.5 sm:grid-cols-2">
                    <select
                      aria-label={`Visibility for ${t.title}`}
                      value={currentVisibility}
                      disabled={busyId === t.id}
                      onChange={(e) =>
                        void handlePatch(t.id, {
                          visibility_status: e.target.value as ContentVisibilityStatus,
                        })
                      }
                      className="h-8 w-full rounded-md border border-input/90 bg-background/85 px-2.5 text-xs shadow-sm aurora-ring"
                    >
                      {VISIBILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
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
                        aria-label={`Target department for ${t.title}`}
                        value={t.target_department_id ?? ""}
                        disabled={busyId === t.id}
                        onChange={(e) =>
                          void handlePatch(t.id, {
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
    </div>
  );
}
