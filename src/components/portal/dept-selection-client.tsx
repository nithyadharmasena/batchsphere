"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

interface SavedPreference {
  department_id: string;
  preference_rank: number;
}

interface Props {
  studentId: string | null;
  authSource?: "supabase" | "student_session";
  cycles: Array<{ id: string; title: string; submission_deadline: string; status: string }>;
  departments: Array<{ id: string; code: string; name: string; capacity: number }>;
  savedPreferences?: SavedPreference[];
  publishedAllocation: {
    gpa_at_allocation: number;
    preference_matched: number | null;
    department?: { code: string; name: string } | null;
  } | null;
}

function resolveInitialChoices(savedPreferences: SavedPreference[]): [string, string, string] {
  const byRank = new Map<number, string>();
  for (const pref of savedPreferences) {
    byRank.set(pref.preference_rank, pref.department_id);
  }
  return [byRank.get(1) ?? "", byRank.get(2) ?? "", byRank.get(3) ?? ""];
}

export function PortalDeptSelectionClient({
  studentId,
  authSource = "supabase",
  cycles,
  departments,
  savedPreferences = [],
  publishedAllocation,
}: Props) {
  const router = useRouter();
  const activeCycle = cycles.find((c) => c.status === "open");
  const [initial1, initial2, initial3] = resolveInitialChoices(savedPreferences);
  const [choice1, setChoice1] = React.useState(initial1);
  const [choice2, setChoice2] = React.useState(initial2);
  const [choice3, setChoice3] = React.useState(initial3);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    const [c1, c2, c3] = resolveInitialChoices(savedPreferences);
    setChoice1(c1);
    setChoice2(c2);
    setChoice3(c3);
  }, [savedPreferences]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMessage(null);

    if (!studentId || !activeCycle) {
      const msg = "No active student record or open cycle";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    const selected = [choice1, choice2, choice3].filter(Boolean);
    if (selected.length === 0) {
      const msg = "Select at least one department";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    if (new Set(selected).size !== selected.length) {
      const msg = "Duplicate department selections are not allowed. Please choose distinct departments.";
      setErrorMessage(msg);
      return toast.error(msg);
    }

    setSaving(true);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "replace_department_preferences",
            cycleId: activeCycle.id,
            departmentIds: selected,
          }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          const msg = payload?.error ?? "Failed to save department preferences.";
          setErrorMessage(msg);
          return toast.error(msg);
        }
        toast.success("Department preferences submitted");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const rpc = supabase.rpc.bind(supabase) as unknown as (
        fn: "replace_department_preferences",
        args: { p_cycle_id: string; p_department_ids: string[] }
      ) => Promise<{ error: { message: string } | null }>;

      const { error } = await rpc("replace_department_preferences", {
        p_cycle_id: activeCycle.id,
        p_department_ids: selected,
      });

      if (error) {
        setErrorMessage(error.message);
        return toast.error(error.message);
      }

      toast.success("Department preferences submitted");
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save department preferences.";
      setErrorMessage(msg);
      toast.error(msg);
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
              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {errorMessage}
                </div>
              )}
              {[
                { id: "dept-pref-1", label: "1st Preference", value: choice1, setter: setChoice1 },
                { id: "dept-pref-2", label: "2nd Preference", value: choice2, setter: setChoice2 },
                { id: "dept-pref-3", label: "3rd Preference", value: choice3, setter: setChoice3 },
              ].map((pref) => (
                <div key={pref.label} className="space-y-1">
                  <label htmlFor={pref.id} className="text-xs font-medium">
                    {pref.label}
                  </label>
                  <select
                    id={pref.id}
                    value={pref.value}
                    onChange={(e) => {
                      setErrorMessage(null);
                      pref.setter(e.target.value);
                    }}
                    disabled={saving}
                    className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm text-foreground shadow-sm aurora-ring"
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
