"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

interface Props {
  studentId: string | null;
  cycles: Array<{ id: string; title: string; submission_deadline: string; status: string }>;
  departments: Array<{ id: string; code: string; name: string; capacity: number }>;
  publishedAllocation: {
    gpa_at_allocation: number;
    preference_matched: number | null;
    department?: { code: string; name: string } | null;
  } | null;
}

export function PortalDeptSelectionClient({
  studentId,
  cycles,
  departments,
  publishedAllocation,
}: Props) {
  const router = useRouter();
  const activeCycle = cycles.find((c) => c.status === "open");
  const [choice1, setChoice1] = React.useState(departments[0]?.id ?? "");
  const [choice2, setChoice2] = React.useState(departments[1]?.id ?? "");
  const [choice3, setChoice3] = React.useState(departments[2]?.id ?? "");
  const [saving, setSaving] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !activeCycle) return toast.error("No active student record or open cycle");
    const unique = Array.from(new Set([choice1, choice2, choice3].filter(Boolean)));
    if (unique.length === 0) return toast.error("Select at least one department");

    setSaving(true);
    try {
      const supabase = createClient();
      await supabase
        .from("department_preferences")
        .delete()
        .eq("cycle_id", activeCycle.id)
        .eq("student_id", studentId);

      const { error } = await supabase.from("department_preferences").insert(
        unique.map((deptId, idx) => ({
          cycle_id: activeCycle.id,
          student_id: studentId,
          department_id: deptId,
          preference_rank: idx + 1,
        }))
      );

      if (error) return toast.error(error.message);
      toast.success("Department preferences submitted");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {publishedAllocation && (
        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <CardHeader>
            <CardTitle className="text-base">Published Department Allocation</CardTitle>
            <CardDescription>
              Official result based on GPA {Number(publishedAllocation.gpa_at_allocation).toFixed(2)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-3">
            <Badge variant="success">
              {publishedAllocation.department?.code} — {publishedAllocation.department?.name}
            </Badge>
            {publishedAllocation.preference_matched && (
              <span className="text-xs text-muted-foreground">
                Matched Preference #{publishedAllocation.preference_matched}
              </span>
            )}
          </CardContent>
        </Card>
      )}

      {activeCycle ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{activeCycle.title}</CardTitle>
            <CardDescription>
              Deadline: {formatDateTime(activeCycle.submission_deadline)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3 max-w-md">
              {[
                { label: "1st Preference", value: choice1, setter: setChoice1 },
                { label: "2nd Preference", value: choice2, setter: setChoice2 },
                { label: "3rd Preference", value: choice3, setter: setChoice3 },
              ].map((pref) => (
                <div key={pref.label} className="space-y-1">
                  <label className="text-xs font-medium">{pref.label}</label>
                  <select
                    value={pref.value}
                    onChange={(e) => pref.setter(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">None</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name} (Cap: {d.capacity})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              <Button type="submit" disabled={saving || !studentId}>
                {saving ? "Submitting..." : "Save Preferences"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            There is no open department selection cycle at the moment.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
