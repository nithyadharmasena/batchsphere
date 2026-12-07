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

export function TasksAdminManager({
  tasks,
  modules,
}: {
  userId: string;
  tasks: Array<{
    id: string;
    title: string;
    due_date: string | null;
    priority: string;
    module?: { code: string; title: string } | null;
    task_submissions?: Array<{ id: string }>;
  }>;
  modules: Array<{ id: string; code: string; title: string }>;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [moduleId, setModuleId] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [priority, setPriority] = React.useState("medium");
  const [submitting, setSubmitting] = React.useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          module_id: moduleId || null,
          due_date: dueDate ? new Date(dueDate).toISOString() : null,
          priority,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to create task");
        return;
      }
      toast.success("Task created");
      setTitle("");
      setDescription("");
      setModuleId("");
      setDueDate("");
      setPriority("medium");
      router.refresh();
    } catch {
      toast.error("Network error while creating task");
    } finally {
      setSubmitting(false);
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
            <div className="flex flex-col justify-between gap-2">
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
              <Button type="submit" disabled={submitting}>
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
          {tasks.map((t) => (
            <Card key={t.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <CardTitle className="text-base">{t.title}</CardTitle>
                <Badge variant={t.priority === "high" ? "destructive" : "secondary"} className="capitalize">
                  {t.priority}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                <p>{t.module ? `${t.module.code} — ${t.module.title}` : "General Batch Task"}</p>
                <p>Due: {formatDateTime(t.due_date)}</p>
                <p className="font-medium text-foreground">
                  {t.task_submissions?.length ?? 0} submissions
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
