"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  triggerFailureFeedback,
  triggerSuccessFeedback,
} from "@/components/ui/success-feedback";
import { CheckCircle2, GitBranch, Globe, Play, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";

interface Props {
  cycles: Array<{
    id: string;
    title: string;
    submission_deadline: string;
    status: string;
    approved_at: string | null;
    published_at: string | null;
  }>;
  allocations: Array<{
    id: string;
    cycle_id: string;
    gpa_at_allocation: number;
    preference_matched: number | null;
    status: string;
    student?: { registration_number: string; full_name: string } | null;
    department?: { code: string; name: string } | null;
  }>;
}

export function DeptSelectionManager({ cycles, allocations }: Props) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [deadline, setDeadline] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const createCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || busy) return;
    const trimmedTitle = title.trim();
    const deadlineMs = new Date(deadline).getTime();
    if (!trimmedTitle || !Number.isFinite(deadlineMs)) {
      triggerFailureFeedback({
        title: "Invalid selection cycle",
        description: "Please enter a valid cycle title and deadline.",
      });
      return;
    }
    setCreating(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("department_selection_cycles").insert({
        title: trimmedTitle,
        submission_deadline: new Date(deadlineMs).toISOString(),
        status: "open",
      });
      if (error) {
        triggerFailureFeedback({
          title: "Failed to open cycle",
          description: error.message || "Could not create selection cycle.",
        });
        return;
      }
      triggerSuccessFeedback({
        title: "Selection cycle opened",
        description: `${trimmedTitle} is now open for preferences.`,
      });
      setTitle("");
      setDeadline("");
      router.refresh();
    } catch {
      triggerFailureFeedback({
        title: "Network error",
        description: "Network error while opening selection cycle.",
      });
    } finally {
      setCreating(false);
    }
  };

  const runAction = async (cycleId: string, action: "simulate" | "approve" | "publish") => {
    if (busy || creating) return;
    setBusy(true);
    try {
      const res = await fetch("/api/academics/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, action }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        triggerFailureFeedback({
          title: "Allocation action failed",
          description: data.error ?? "Operation failed.",
        });
        return;
      }
      triggerSuccessFeedback({
        title:
          action === "simulate"
            ? "Draft allocation simulated"
            : action === "approve"
              ? "Allocation approved"
              : "Allocations published",
        description:
          action === "simulate"
            ? "Draft allocation simulated (not published)."
            : action === "approve"
              ? "Allocation approved for publishing."
              : "Department allocations published to students.",
      });
      router.refresh();
    } catch {
      triggerFailureFeedback({
        title: "Network error",
        description: "Network error while running allocation action.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">Create Selection Cycle</CardTitle>
          <CardDescription>Open a department preference submission window</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createCycle} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Input
              required
              aria-label="Selection cycle title"
              placeholder="Cycle Title (e.g. Batch 27 Specialization Selection)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-w-0 w-full sm:min-w-[220px] sm:flex-1"
            />
            <Input
              required
              type="datetime-local"
              aria-label="Submission deadline"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full sm:w-56"
            />
            <Button type="submit" disabled={creating || busy}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {creating ? "Opening..." : "Open Cycle"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {cycles.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <GitBranch className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No selection cycles yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Open a selection cycle above so students can submit ranked department preferences.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {cycles.map((c) => (
            <Card key={c.id} className="glass-surface">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="break-words text-base">{c.title}</CardTitle>
                    <Badge
                      variant={c.status === "published" ? "success" : "secondary"}
                      className="capitalize"
                    >
                      {c.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <CardDescription>
                    Deadline: {formatDateTime(c.submission_deadline)}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || creating}
                    onClick={() => void runAction(c.id, "simulate")}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" /> Simulate Draft
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || creating || c.status === "open"}
                    onClick={() => void runAction(c.id, "approve")}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || creating || !c.approved_at || c.status === "published"}
                    onClick={() => void runAction(c.id, "publish")}
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" /> Publish
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}

      {allocations.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>GPA</TableHead>
              <TableHead>Allocated Dept</TableHead>
              <TableHead>Pref Matched</TableHead>
              <TableHead>State</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {allocations.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                  {a.student?.registration_number} — {a.student?.full_name}
                </TableCell>
                <TableCell className="tabular-nums">{Number(a.gpa_at_allocation).toFixed(3)}</TableCell>
                <TableCell>
                  {a.department ? `${a.department.code} — ${a.department.name}` : "Unallocated"}
                </TableCell>
                <TableCell>{a.preference_matched ? `#${a.preference_matched}` : "—"}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge variant={a.status === "published" ? "success" : "warning"}>
                    {a.status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
