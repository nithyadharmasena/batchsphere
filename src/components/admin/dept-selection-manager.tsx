"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Play, CheckCircle2, Globe, Plus } from "lucide-react";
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
  const [busy, setBusy] = React.useState(false);

  const createCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("department_selection_cycles").insert({
      title: title.trim(),
      submission_deadline: new Date(deadline).toISOString(),
      status: "open",
    });
    if (error) return toast.error(error.message);
    toast.success("Selection cycle opened");
    setTitle("");
    router.refresh();
  };

  const runAction = async (cycleId: string, action: "simulate" | "approve" | "publish") => {
    setBusy(true);
    try {
      const res = await fetch("/api/academics/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, action }),
      });
      const data = await res.json();
      if (!res.ok) return toast.error(data.error ?? "Operation failed");
      toast.success(
        action === "simulate"
          ? "Draft allocation simulated (not published)"
          : action === "approve"
          ? "Allocation approved for publishing"
          : "Department allocations published to students"
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create Selection Cycle</CardTitle>
          <CardDescription>Open a department preference submission window</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createCycle} className="flex flex-wrap gap-3">
            <Input
              required
              placeholder="Cycle Title (e.g. Batch 27 Specialization Selection)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 min-w-[240px]"
            />
            <Input
              required
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-56"
            />
            <Button type="submit">
              <Plus className="h-3.5 w-3.5" /> Open Cycle
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {cycles.map((c) => (
          <Card key={c.id}>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">{c.title}</CardTitle>
                  <Badge variant={c.status === "published" ? "success" : "secondary"}>
                    {c.status.replace(/_/g, " ")}
                  </Badge>
                </div>
                <CardDescription>
                  Deadline: {formatDateTime(c.submission_deadline)}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => runAction(c.id, "simulate")}
                >
                  <Play className="h-3.5 w-3.5" /> Simulate Draft
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || c.status === "open"}
                  onClick={() => runAction(c.id, "approve")}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                </Button>
                <Button
                  size="sm"
                  disabled={busy || !c.approved_at || c.status === "published"}
                  onClick={() => runAction(c.id, "publish")}
                >
                  <Globe className="h-3.5 w-3.5" /> Publish
                </Button>
              </div>
            </CardHeader>
          </Card>
        ))}
      </div>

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
                <TableCell className="font-mono text-xs">
                  {a.student?.registration_number} — {a.student?.full_name}
                </TableCell>
                <TableCell>{Number(a.gpa_at_allocation).toFixed(3)}</TableCell>
                <TableCell>{a.department ? `${a.department.code} — ${a.department.name}` : "Unallocated"}</TableCell>
                <TableCell>{a.preference_matched ? `#${a.preference_matched}` : "—"}</TableCell>
                <TableCell>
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
