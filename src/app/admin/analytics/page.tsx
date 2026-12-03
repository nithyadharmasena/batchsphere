import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function AdminAnalyticsPage() {
  await requirePermission("analytics.view");
  const supabase = await createClient();

  const [{ data: students }, { data: departments }, { data: results }] = await Promise.all([
    supabase.from("students").select("status, verification_status, department_id"),
    supabase.from("departments").select("id, code, name, capacity"),
    supabase.from("results").select("grade, is_published"),
  ]);

  const statusCounts = (students ?? []).reduce<Record<string, number>>((acc, s) => {
    acc[s.status] = (acc[s.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Analytics & Reports</h1>
        <p className="text-sm text-muted-foreground">
          Live breakdown of student status, department distribution, and published results.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Student Status Breakdown</CardTitle>
            <CardDescription>{students?.length ?? 0} total students</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {Object.entries(statusCounts).map(([status, count]) => (
              <div key={status} className="flex justify-between">
                <span className="capitalize text-muted-foreground">{status.replace(/_/g, " ")}</span>
                <span className="font-semibold">{count}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Department Enrollment vs Capacity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(departments ?? []).map((d) => {
              const count = (students ?? []).filter((s) => s.department_id === d.id).length;
              return (
                <div key={d.id} className="flex justify-between">
                  <span className="text-muted-foreground">{d.code} — {d.name}</span>
                  <span className="font-semibold">{count} / {d.capacity}</span>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Results Publication</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Published Records</span>
              <span className="font-semibold">
                {(results ?? []).filter((r) => r.is_published).length}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Draft Records</span>
              <span className="font-semibold">
                {(results ?? []).filter((r) => !r.is_published).length}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
