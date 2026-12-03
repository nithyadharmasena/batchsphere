"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalTasksClient({
  studentId,
  tasks,
  submittedTaskIds,
}: {
  studentId: string | null;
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
  const submittedSet = new Set(submittedTaskIds);
  const [urls, setUrls] = React.useState<Record<string, string>>({});

  const submitTask = async (taskId: string) => {
    if (!studentId) return toast.error("Student record required");
    const supabase = createClient();
    const { error } = await supabase.from("task_submissions").upsert(
      {
        task_id: taskId,
        student_id: studentId,
        submission_url: urls[taskId]?.trim() || null,
        status: "submitted",
      },
      { onConflict: "task_id,student_id" }
    );
    if (error) return toast.error(error.message);
    toast.success("Task submitted");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {tasks.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No tasks assigned yet.
          </CardContent>
        </Card>
      ) : (
        tasks.map((t) => {
          const isSubmitted = submittedSet.has(t.id);
          return (
            <Card key={t.id}>
              <CardHeader className="flex flex-row items-start justify-between pb-2">
                <div>
                  <CardTitle className="text-base">{t.title}</CardTitle>
                  <CardDescription>
                    {t.module ? `${t.module.code} — ${t.module.title}` : "General"} · Due:{" "}
                    {formatDateTime(t.due_date)}
                  </CardDescription>
                </div>
                <Badge variant={isSubmitted ? "success" : "secondary"}>
                  {isSubmitted ? "Submitted" : t.priority}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">{t.description}</p>
                {t.allow_submissions && !isSubmitted && studentId && (
                  <div className="flex gap-2 max-w-lg">
                    <Input
                      placeholder="Submission URL (GitHub, Drive, etc.)"
                      value={urls[t.id] ?? ""}
                      onChange={(e) => setUrls((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    />
                    <Button size="sm" onClick={() => submitTask(t.id)}>
                      Submit
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
