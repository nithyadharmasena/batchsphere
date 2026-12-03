"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function RequestsAdminManager({
  userId,
  requests,
}: {
  userId: string;
  requests: Array<{
    id: string;
    request_type: string;
    subject: string;
    description: string;
    status: string;
    created_at: string;
    student?: { registration_number: string; full_name: string } | null;
  }>;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const updateStatus = async (id: string, status: "approved" | "rejected" | "in_review") => {
    setBusyId(id);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("student_requests")
        .update({ status, handled_by: userId, handled_at: new Date().toISOString() })
        .eq("id", id);
      if (error) return toast.error(error.message);
      toast.success(`Request marked as ${status}`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      {requests.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No student requests in the queue.
          </CardContent>
        </Card>
      ) : (
        requests.map((req) => (
          <Card key={req.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">{req.subject}</CardTitle>
                  <Badge variant="outline">{req.request_type}</Badge>
                  <Badge
                    variant={
                      req.status === "approved"
                        ? "success"
                        : req.status === "rejected"
                        ? "destructive"
                        : "warning"
                    }
                  >
                    {req.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {req.student?.registration_number} — {req.student?.full_name} ·{" "}
                  {formatDateTime(req.created_at)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === req.id}
                  onClick={() => updateStatus(req.id, "rejected")}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  disabled={busyId === req.id}
                  onClick={() => updateStatus(req.id, "approved")}
                >
                  Approve
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{req.description}</p>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
