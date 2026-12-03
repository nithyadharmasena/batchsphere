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
import { formatDateTime } from "@/lib/utils";

export function PortalRequestsClient({
  studentId,
  requests,
}: {
  studentId: string | null;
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) return toast.error("Student profile required");
    const supabase = createClient();
    const { error } = await supabase.from("student_requests").insert({
      student_id: studentId,
      request_type: requestType,
      subject: subject.trim(),
      description: description.trim(),
    });
    if (error) return toast.error(error.message);
    toast.success("Request submitted");
    setSubject("");
    setDescription("");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">New Request</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="general">General</option>
                <option value="verification">Verification</option>
                <option value="transcript">Transcript</option>
                <option value="department_change">Department Change</option>
                <option value="leave">Leave</option>
              </select>
              <Input
                required
                className="flex-1"
                placeholder="Subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <Textarea
              required
              placeholder="Describe your request..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Button type="submit" disabled={!studentId}>
              <Plus className="h-3.5 w-3.5" /> Submit Request
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {requests.map((r) => (
          <Card key={r.id}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-base">{r.subject}</CardTitle>
                <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}</p>
              </div>
              <Badge
                variant={
                  r.status === "approved"
                    ? "success"
                    : r.status === "rejected"
                    ? "destructive"
                    : "warning"
                }
              >
                {r.status}
              </Badge>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{r.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
