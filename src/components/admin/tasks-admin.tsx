"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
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
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create Task / Assignment</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-3">
            <Input required placeholder="Task Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <select
              value={moduleId}
              onChange={(e) => setModuleId(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">General Batch Task</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.title}
                </option>
              ))}
            </select>
            <Input type="datetime-local" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <Textarea
              className="sm:col-span-2"
              placeholder="Instructions..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className="flex flex-col gap-2">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
              </select>
              <Button type="submit" disabled={submitting}>
                <Plus className="h-3.5 w-3.5" /> {submitting ? "Creating..." : "Create Task"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {tasks.map((t) => (
          <Card key={t.id}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">{t.title}</CardTitle>
              <Badge variant={t.priority === "high" ? "destructive" : "secondary"}>
                {t.priority}
              </Badge>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground space-y-1">
              <p>{t.module ? `${t.module.code} — ${t.module.title}` : "General Batch Task"}</p>
              <p>Due: {formatDateTime(t.due_date)}</p>
              <p className="font-medium text-foreground">
                {t.task_submissions?.length ?? 0} submissions
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
