import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { Card, CardContent } from "@/components/ui/card";
import {
  AnalyticsDashboardClient,
  type AnalyticsSummaryData,
} from "@/components/admin/analytics-dashboard-client";

export const dynamic = "force-dynamic";

type AnalyticsRpcClient = {
  rpc: (
    fn: "get_admin_analytics_summary"
  ) => Promise<{
    data: AnalyticsSummaryData | null;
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
      <div className="min-w-0 space-y-6">
        <div className="min-w-0 space-y-1">
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
            Analytics &amp; Reports
          </h1>
          <p className="break-words text-sm text-muted-foreground">
            Live breakdown of student status, department distribution, and published results.
          </p>
        </div>
        <Card className="glass-surface min-w-0 rounded-xl">
          <CardContent
            role="alert"
            className="break-words py-10 text-center text-sm text-destructive"
          >
            Failed to load analytics summary: {error?.message ?? "No analytics data available."}
          </CardContent>
        </Card>
      </div>
    );
  }

  const normalizedSummary: AnalyticsSummaryData = {
    total_students: Number(summary.total_students ?? 0),
    status_counts: summary.status_counts ?? {},
    verification_counts: summary.verification_counts ?? {},
    departments: summary.departments ?? [],
    results_summary: summary.results_summary ?? {
      published_count: 0,
      draft_count: 0,
      average_gpa: null,
      grade_distribution: {},
    },
  };

  return <AnalyticsDashboardClient summary={normalizedSummary} />;
}
