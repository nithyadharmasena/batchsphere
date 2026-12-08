import Link from "next/link";
import {
  Users,
  ShieldCheck,
  Calendar,
  Inbox,
  BookOpen,
  Megaphone,
  History,
  ArrowUpRight,
  AlertCircle,
  CalendarDays,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

export default async function AdminDashboardPage() {
  const supabase = await createClient();

  const [
    { count: totalStudents, error: studentsErr },
    { count: pendingVerifications, error: verificationErr },
    { count: upcomingEvents, error: eventsErr },
    { count: openRequests, error: requestsErr },
    { count: totalModules, error: modulesErr },
    { data: recentAnnouncements, error: announcementsErr },
    { data: recentAudit, error: auditErr },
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

  const loadErrors = [
    studentsErr?.message,
    verificationErr?.message,
    eventsErr?.message,
    requestsErr?.message,
    modulesErr?.message,
    announcementsErr?.message,
    auditErr?.message,
  ].filter((msg): msg is string => Boolean(msg));

  const pendingCount = pendingVerifications ?? 0;

  const stats = [
    {
      label: "Total Students",
      value: totalStudents ?? 0,
      icon: Users,
      href: "/admin/students",
      subtitle: "Batch directory",
      iconClass: "border-aurora-violet/25 bg-aurora-violet/15 text-aurora-text-violet",
      glowClass: "hover:border-aurora-violet/45",
    },
    {
      label: "Pending Verification",
      value: pendingCount,
      icon: ShieldCheck,
      href: "/admin/verification",
      subtitle: pendingCount > 0 ? "Needs review" : "Queue clear",
      iconClass:
        pendingCount > 0
          ? "border-amber-500/25 bg-amber-500/15 text-amber-700 dark:text-amber-300"
          : "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      glowClass:
        pendingCount > 0 ? "hover:border-amber-500/45" : "hover:border-emerald-500/45",
    },
    {
      label: "Upcoming Events",
      value: upcomingEvents ?? 0,
      icon: Calendar,
      href: "/admin/events",
      subtitle: "Scheduled activities",
      iconClass: "border-aurora-blue/25 bg-aurora-blue/15 text-aurora-text-blue",
      glowClass: "hover:border-aurora-blue/45",
    },
    {
      label: "Open Requests",
      value: openRequests ?? 0,
      icon: Inbox,
      href: "/admin/requests",
      subtitle: "Pending & in review",
      iconClass: "border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-text-cyan",
      glowClass: "hover:border-aurora-cyan/45",
    },
    {
      label: "Academic Modules",
      value: totalModules ?? 0,
      icon: BookOpen,
      href: "/admin/academics",
      subtitle: "Configured courses",
      iconClass: "border-primary/25 bg-primary/15 text-primary",
      glowClass: "hover:border-primary/45",
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      {/* Dashboard Hero Header */}
      <div className="glass-surface relative overflow-hidden rounded-xl border p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-violet/60 to-transparent"
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/25 bg-aurora-violet/10 px-2.5 py-0.5 text-xs font-medium text-aurora-text-violet dark:text-aurora-text-cyan">
              <Sparkles className="h-3 w-3 shrink-0" />
              Command Center
            </div>
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              Batch Admin Dashboard
            </h1>
            <p className="break-words text-sm text-muted-foreground">
              Real-time overview of your batch community, verification queue, and operations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/calendar"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-violet/40 hover:bg-accent/70 aurora-ring"
            >
              <CalendarDays className="h-3.5 w-3.5 text-aurora-text-violet dark:text-aurora-text-cyan" />
              Coordination Calendar
            </Link>
            <Link
              href="/admin/verification"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-blue/40 hover:bg-accent/70 aurora-ring"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-aurora-text-blue" />
              Verification Queue
            </Link>
          </div>
        </div>
      </div>

      {/* Partial Query Error Banner */}
      {loadErrors.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Some dashboard metrics could not be loaded.</p>
            <p className="text-xs opacity-90">{loadErrors[0]}</p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              href={stat.href}
              className="group block min-w-0 rounded-xl aurora-ring"
            >
              <Card
                className={cn(
                  "glass-surface flex h-full min-w-0 flex-col justify-between rounded-xl transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-elevated",
                  stat.glowClass
                )}
              >
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
                  <div className="min-w-0 space-y-1">
                    <CardDescription className="line-clamp-2 break-words text-xs font-medium text-muted-foreground">
                      {stat.label}
                    </CardDescription>
                    <div className="break-words text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-3xl">
                      {stat.value}
                    </div>
                  </div>
                  <div
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-transform duration-200 group-hover:scale-105",
                      stat.iconClass
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-2 pt-0 text-xs text-muted-foreground">
                  <span className="line-clamp-2 min-w-0 break-words">{stat.subtitle}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Activity Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="glass-surface min-w-0 rounded-xl">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-aurora-violet/25 bg-aurora-violet/15 text-aurora-text-violet">
                <Megaphone className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <CardTitle className="break-words text-base">Recent Announcements</CardTitle>
                <CardDescription className="break-words text-xs">
                  Latest notices published to the batch
                </CardDescription>
              </div>
            </div>
            <Link
              href="/admin/announcements"
              className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
            >
              View all
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-4">
            {(recentAnnouncements ?? []).length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-10 text-center">
                <Megaphone className="mb-2 h-6 w-6 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">No announcements yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Published batch notices will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {recentAnnouncements?.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="line-clamp-2 break-words text-sm font-medium text-foreground">
                        {a.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(a.published_at)}
                      </p>
                    </div>
                    <Badge
                      variant={
                        a.priority === "urgent"
                          ? "destructive"
                          : a.priority === "important"
                            ? "warning"
                            : "secondary"
                      }
                      className="shrink-0 capitalize"
                    >
                      {a.priority}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface min-w-0 rounded-xl">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-text-cyan">
                <History className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <CardTitle className="break-words text-base">Recent Audit Activity</CardTitle>
                <CardDescription className="break-words text-xs">
                  Latest administrative actions recorded
                </CardDescription>
              </div>
            </div>
            <Link
              href="/admin/audit-logs"
              className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
            >
              Audit logs
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-4">
            {(recentAudit ?? []).length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-10 text-center">
                <History className="mb-2 h-6 w-6 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">No audit activity yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Administrative events will be logged here automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {recentAudit?.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="break-words font-mono text-xs font-medium text-foreground">
                        {log.action}
                      </p>
                      <p className="break-words text-xs capitalize text-muted-foreground">
                        {log.entity_type.replace(/_/g, " ")}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
