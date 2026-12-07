"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Inbox, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalRequestsClient({
  studentId,
  authSource = "supabase",
  requests,
}: {
  studentId: string | null;
  authSource?: "supabase" | "student_session";
  requests: Array<{
    id: string;
    request_type: string;
    subject: string;
    description: string;
    status: string;
    created_at: string;
  }>;
}) {
  const router = useRouter();
  const [requestType, setRequestType] = React.useState("general");
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!studentId) return toast.error("Student profile required");

    const trimmedSubject = subject.trim();
    const trimmedDesc = description.trim();
    if (!trimmedSubject || !trimmedDesc) {
      return toast.error("Subject and description are required.");
    }

    setSubmitting(true);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit_request",
            requestType,
            subject: trimmedSubject,
            description: trimmedDesc,
          }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(payload?.error ?? "Could not submit request.");
          return;
        }
        toast.success("Request submitted");
        setSubject("");
        setDescription("");
        setRequestType("general");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase.from("student_requests").insert({
        student_id: studentId,
        request_type: requestType,
        subject: trimmedSubject,
        description: trimmedDesc,
      });
      if (error) {
        toast.error(error.message || "Could not submit request.");
        return;
      }
      toast.success("Request submitted");
      setSubject("");
      setDescription("");
      setRequestType("general");
      router.refresh();
    } catch {
      toast.error("Network error while submitting request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">New Request</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="space-y-1 sm:w-52">
                <label htmlFor="portal-request-type" className="block text-xs font-medium text-muted-foreground">
                  Request Type
                </label>
                <select
                  id="portal-request-type"
                  value={requestType}
                  disabled={submitting}
                  onChange={(e) => setRequestType(e.target.value)}
                  className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm text-foreground shadow-sm aurora-ring"
                >
                  <option value="general">General</option>
                  <option value="verification">Verification</option>
                  <option value="transcript">Transcript</option>
                  <option value="department_change">Department Change</option>
                  <option value="leave">Leave</option>
                </select>
              </div>
              <div className="flex-1 space-y-1">
                <label htmlFor="portal-request-subject" className="block text-xs font-medium text-muted-foreground">
                  Subject
                </label>
                <Input
                  id="portal-request-subject"
                  required
                  maxLength={200}
                  disabled={submitting}
                  placeholder="Subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="portal-request-description" className="block text-xs font-medium text-muted-foreground">
                Description
              </label>
              <Textarea
                id="portal-request-description"
                required
                maxLength={2000}
                disabled={submitting}
                placeholder="Describe your request..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            {!studentId && (
              <p className="text-xs text-muted-foreground">
                Link a student profile to submit requests.
              </p>
            )}
            <Button type="submit" disabled={!studentId || submitting}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {submitting ? "Submitting..." : "Submit Request"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {requests.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Inbox className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No requests submitted yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your submitted requests and their review status will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <Card key={r.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">{r.subject}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    {r.request_type.replace(/_/g, " ")} · {formatDateTime(r.created_at)}
                  </p>
                </div>
                <Badge
                  variant={
                    r.status === "approved"
                      ? "success"
                      : r.status === "rejected"
                        ? "destructive"
                        : "warning"
                  }
                  className="shrink-0 capitalize"
                >
                  {r.status.replace(/_/g, " ")}
                </Badge>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{r.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
