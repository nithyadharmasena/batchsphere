import Link from "next/link";
import { Users, ShieldCheck, Calendar, Inbox, BookOpen, Megaphone } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";

export default async function AdminDashboardPage() {
  const supabase = await createClient();

  const [
    { count: totalStudents },
    { count: pendingVerifications },
    { count: upcomingEvents },
    { count: openRequests },
    { count: totalModules },
    { data: recentAnnouncements },
    { data: recentAudit },
  ] = await Promise.all([
    supabase.from("students").select("*", { count: "exact", head: true }),
    supabase
      .from("students")
      .select("*", { count: "exact", head: true })
      .eq("verification_status", "pending"),
    supabase
      .from("events")
      .select("*", { count: "exact", head: true })
      .eq("status", "upcoming"),
    supabase
      .from("student_requests")
      .select("*", { count: "exact", head: true })
      .in("status", ["pending", "in_review"]),
    supabase.from("modules").select("*", { count: "exact", head: true }),
    supabase
      .from("announcements")
      .select("id, title, priority, published_at")
      .order("published_at", { ascending: false })
      .limit(5),
    supabase
      .from("audit_logs")
      .select("id, action, entity_type, created_at")
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const stats = [
    { label: "Total Students", value: totalStudents ?? 0, icon: Users, href: "/admin/students" },
    {
      label: "Pending Verification",
      value: pendingVerifications ?? 0,
      icon: ShieldCheck,
      href: "/admin/verification",
    },
    { label: "Upcoming Events", value: upcomingEvents ?? 0, icon: Calendar, href: "/admin/events" },
    { label: "Open Requests", value: openRequests ?? 0, icon: Inbox, href: "/admin/requests" },
    { label: "Academic Modules", value: totalModules ?? 0, icon: BookOpen, href: "/admin/academics" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Batch Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Real-time overview of your batch community, verification queue, and operations.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link key={stat.label} href={stat.href}>
              <Card className="transition-colors hover:bg-muted/30">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription className="text-xs font-medium">{stat.label}</CardDescription>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{stat.value}</div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Announcements</CardTitle>
              <CardDescription>Latest notices published to the batch</CardDescription>
            </div>
            <Megaphone className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-3">
            {(recentAnnouncements ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No announcements published yet.</p>
            ) : (
              recentAnnouncements?.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between border-b pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(a.published_at)}
                    </p>
                  </div>
                  <Badge variant={a.priority === "urgent" ? "destructive" : "secondary"}>
                    {a.priority}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Audit Activity</CardTitle>
            <CardDescription>Latest administrative actions recorded</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(recentAudit ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No audit events recorded yet.</p>
            ) : (
              recentAudit?.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between border-b pb-2 last:border-0 last:pb-0"
                >
                  <div>
                    <p className="font-mono text-xs font-medium">{log.action}</p>
                    <p className="text-xs text-muted-foreground capitalize">{log.entity_type}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(log.created_at)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
