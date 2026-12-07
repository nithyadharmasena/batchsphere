import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface AnalyticsDepartment {
  id: string;
  code: string;
  name: string;
  capacity: number;
  student_count: number;
}

interface AnalyticsSummary {
  total_students: number;
  status_counts: Record<string, number>;
  verification_counts: Record<string, number>;
  departments: AnalyticsDepartment[];
  results_summary: {
    published_count: number;
    draft_count: number;
    average_gpa: number | null;
    grade_distribution: Record<string, number>;
  };
}

type AnalyticsRpcClient = {
  rpc: (
    fn: "get_admin_analytics_summary"
  ) => Promise<{
    data: AnalyticsSummary | null;
    error: { message: string } | null;
  }>;
};

export default async function AdminAnalyticsPage() {
  await requirePermission("analytics.view");
  const supabase = await createClient();

  const { data: summary, error } = await (supabase as unknown as AnalyticsRpcClient).rpc(
    "get_admin_analytics_summary"
  );

  if (error || !summary) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Analytics & Reports</h1>
          <p className="text-sm text-muted-foreground">
            Live breakdown of student status, department distribution, and published results.
          </p>
        </div>
        <Card className="glass-surface">
          <CardContent role="alert" className="py-10 text-center text-sm text-destructive">
            Failed to load analytics summary: {error?.message ?? "No analytics data available."}
          </CardContent>
        </Card>
      </div>
    );
  }

  const statusCounts = summary.status_counts ?? {};
  const verificationCounts = summary.verification_counts ?? {};
  const departments = summary.departments ?? [];
  const resultsSummary = summary.results_summary ?? {
    published_count: 0,
    draft_count: 0,
    average_gpa: null,
    grade_distribution: {},
  };
  const gradeEntries = Object.entries(resultsSummary.grade_distribution ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Analytics & Reports</h1>
        <p className="text-sm text-muted-foreground">
          Live breakdown of student status, department distribution, and published results.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Student Status Breakdown</CardTitle>
            <CardDescription>{summary.total_students} total students</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {Object.keys(statusCounts).length === 0 ? (
              <p className="text-xs text-muted-foreground">No student records yet.</p>
            ) : (
              Object.entries(statusCounts).map(([status, count]) => (
                <div key={status} className="flex justify-between">
                  <span className="capitalize text-muted-foreground">
                    {status.replace(/_/g, " ")}
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Verification Breakdown</CardTitle>
            <CardDescription>Portal registration status</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {Object.keys(verificationCounts).length === 0 ? (
              <p className="text-xs text-muted-foreground">No verification data yet.</p>
            ) : (
              Object.entries(verificationCounts).map(([status, count]) => (
                <div key={status} className="flex justify-between">
                  <span className="capitalize text-muted-foreground">
                    {status.replace(/_/g, " ")}
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Department Enrollment vs Capacity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {departments.length === 0 ? (
              <p className="text-xs text-muted-foreground">No departments configured.</p>
            ) : (
              departments.map((d) => {
                const pct =
                  d.capacity > 0 ? Math.min(100, Math.round((d.student_count / d.capacity) * 100)) : 0;
                return (
                  <div key={d.id} className="space-y-1">
                    <div className="flex justify-between gap-2 text-xs">
                      <span className="truncate text-muted-foreground">
                        {d.code} — {d.name}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {d.student_count} / {d.capacity}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-gradient-to-r from-aurora-violet to-aurora-cyan"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Results & GPA Summary</CardTitle>
            <CardDescription>
              Weighted Mean GPA:{" "}
              {resultsSummary.average_gpa !== null
                ? Number(resultsSummary.average_gpa).toFixed(2)
                : "—"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Published Records</span>
              <span className="font-semibold tabular-nums">{resultsSummary.published_count}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Draft Records</span>
              <span className="font-semibold tabular-nums">{resultsSummary.draft_count}</span>
            </div>
            {gradeEntries.length > 0 && (
              <div className="border-t pt-2">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Published Grades
                </p>
                <div className="grid grid-cols-3 gap-1.5 text-xs">
                  {gradeEntries.map(([grade, count]) => (
                    <div
                      key={grade}
                      className="flex items-center justify-between rounded border px-2 py-0.5"
                    >
                      <span className="font-medium">{grade}</span>
                      <span className="tabular-nums text-muted-foreground">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
