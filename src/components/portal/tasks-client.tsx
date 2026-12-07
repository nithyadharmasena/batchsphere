"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckSquare } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function PortalTasksClient({
  studentId,
  authSource = "supabase",
  tasks,
  submittedTaskIds,
}: {
  studentId: string | null;
  authSource?: "supabase" | "student_session";
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    due_date: string | null;
    priority: string;
    allow_submissions: boolean;
    module?: { code: string; title: string } | null;
  }>;
  submittedTaskIds: string[];
}) {
  const router = useRouter();
  const submittedSet = React.useMemo(() => new Set(submittedTaskIds), [submittedTaskIds]);
  const [urls, setUrls] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const submitTask = async (taskId: string) => {
    if (busyId) return;
    if (!studentId) return toast.error("Student record required");

    const trimmedUrl = urls[taskId]?.trim() || "";
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      return toast.error("Please enter a valid http:// or https:// submission link.");
    }

    setBusyId(taskId);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit_task",
            taskId,
            submissionUrl: trimmedUrl || null,
          }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(payload?.error ?? "Could not submit task.");
          return;
        }
        toast.success("Task submitted");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase.from("task_submissions").upsert(
        {
          task_id: taskId,
          student_id: studentId,
          submission_url: trimmedUrl || null,
          status: "submitted",
        },
        { onConflict: "task_id,student_id" }
      );
      if (error) {
        toast.error(error.message || "Could not submit task.");
        return;
      }
      toast.success("Task submitted");
      router.refresh();
    } catch {
      toast.error("Network error while submitting task.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {tasks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <CheckSquare className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No tasks assigned yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Module assignments and batch deadlines will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        tasks.map((t) => {
          const isSubmitted = submittedSet.has(t.id);
          const isBusy = busyId === t.id;
          return (
            <Card key={t.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">{t.title}</CardTitle>
                  <CardDescription>
                    {t.module ? `${t.module.code} — ${t.module.title}` : "General"} · Due:{" "}
                    {formatDateTime(t.due_date)}
                  </CardDescription>
                </div>
                <Badge
                  variant={
                    isSubmitted ? "success" : t.priority === "high" ? "destructive" : "secondary"
                  }
                  className="shrink-0 capitalize"
                >
                  {isSubmitted ? "Submitted" : t.priority}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">{t.description}</p>
                {t.allow_submissions && !isSubmitted && (
                  studentId ? (
                    <div className="flex max-w-lg flex-col gap-2 sm:flex-row">
                      <Input
                        type="url"
                        aria-label={`Submission URL for ${t.title}`}
                        placeholder="Submission URL (https://github.com/...)"
                        value={urls[t.id] ?? ""}
                        disabled={isBusy}
                        onChange={(e) => setUrls((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void submitTask(t.id)}
                      >
                        {isBusy ? "Submitting..." : "Submit"}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Link a student profile to submit links for this task.
                    </p>
                  )
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
