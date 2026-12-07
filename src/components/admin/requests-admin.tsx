"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";

export function RequestsAdminManager({
  requests,
  isDepartmentScoped = false,
  assignedDepartment = null,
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
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const updateStatus = async (id: string, status: "approved" | "rejected" | "in_review") => {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "Failed to update request status");
        return;
      }
      const statusLabel = status.replace(/_/g, " ");
      toast.success(`Request marked as ${statusLabel}`);
      triggerSuccessFeedback({
        title: "Request Updated",
        description: `Student request marked as ${statusLabel}.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating request status");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      {isDepartmentScoped && (
        <div className="flex items-center">
          <Badge variant="outline">
            Scoped to:{" "}
            {assignedDepartment
              ? `${assignedDepartment.code} — ${assignedDepartment.name}`
              : "Unassigned Department"}
          </Badge>
        </div>
      )}
      {requests.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Inbox className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No student requests in the queue</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Incoming transcript, verification, and leave requests will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        requests.map((req) => (
          <Card key={req.id} className="glass-surface">
            <CardHeader className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">{req.subject}</CardTitle>
                  <Badge variant="outline" className="capitalize">
                    {req.request_type.replace(/_/g, " ")}
                  </Badge>
                  <Badge
                    variant={
                      req.status === "approved"
                        ? "success"
                        : req.status === "rejected"
                          ? "destructive"
                          : "warning"
                    }
                    className="capitalize"
                  >
                    {req.status.replace(/_/g, " ")}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {req.student?.registration_number} — {req.student?.full_name} ·{" "}
                  {formatDateTime(req.created_at)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {req.status === "pending" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === req.id}
                    onClick={() => void updateStatus(req.id, "in_review")}
                  >
                    In Review
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId === req.id || req.status === "rejected"}
                  onClick={() => void updateStatus(req.id, "rejected")}
                >
                  Reject
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === req.id || req.status === "approved"}
                  onClick={() => void updateStatus(req.id, "approved")}
                >
                  Approve
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{req.description}</p>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
