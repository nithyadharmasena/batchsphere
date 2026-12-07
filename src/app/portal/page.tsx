import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  Calendar,
  CheckSquare,
  Megaphone,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { calculateGPA } from "@/lib/academics/gpa";
import { getGpaPolicy } from "@/lib/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn, formatDateTime } from "@/lib/utils";

export default async function PortalDashboardPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [
    { data: student, error: studentErr },
    { data: announcements, error: announcementsErr },
    { data: events, error: eventsErr },
    { data: tasks, error: tasksErr },
    { data: results, error: resultsErr },
    gpaPolicy,
  ] = await Promise.all([
    supabase
      .from("students")
      .select("*, department:departments(code, name)")
      .eq("profile_id", ctx.userId)
      .maybeSingle(),
    supabase
      .from("announcements")
      .select("id, title, priority, published_at")
      .order("is_pinned", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(4),
    supabase
      .from("events")
      .select("id, title, start_time, location")
      .eq("status", "upcoming")
      .order("start_time", { ascending: true })
      .limit(4),
    supabase
      .from("tasks")
      .select("id, title, due_date, priority")
      .order("due_date", { ascending: true })
      .limit(4),
    ctx.studentId
      ? supabase
          .from("results")
          .select(
            "module_id, semester_id, credits, grade_point, grade, created_at, updated_at, published_at, semester:semesters(semester_number)"
          )
          .eq("student_id", ctx.studentId)
          .eq("is_published", true)
      : Promise.resolve({ data: [], error: null }),
    getGpaPolicy(),
  ]);

  const hasLoadError = Boolean(
    studentErr || announcementsErr || eventsErr || tasksErr || resultsErr
  );

  const summary = calculateGPA(
    (results ?? []).map((r) => {
      const sem = r.semester as unknown as { semester_number?: number } | null;
      return {
        moduleId: r.module_id,
        semesterId: r.semester_id,
        credits: Number(r.credits),
        gradePoint: Number(r.grade_point),
        grade: r.grade,
        recordedAt: r.published_at ?? r.updated_at ?? r.created_at,
        semesterOrder: sem?.semester_number ?? null,
      };
    }),
    {
      decimalPlaces: gpaPolicy.decimal_places,
      repeatPolicy: gpaPolicy.repeat_grade_policy,
      includeFailed: gpaPolicy.include_failed_in_gpa,
    }
  );
  const gpaValue = summary.gpa;
  const totalCredits = summary.totalCredits;

  const stats = [
    {
      label: "Current GPA",
      value: gpaValue.toFixed(gpaPolicy.decimal_places),
      subtitle: `${totalCredits} published credits`,
      href: "/portal/academics",
      icon: Award,
      iconClass: "border-aurora-violet/25 bg-aurora-violet/15 text-aurora-violet",
      glowClass: "hover:border-aurora-violet/45",
    },
    {
      label: "Upcoming Events",
      value: events?.length ?? 0,
      subtitle: "Scheduled for batch",
      href: "/portal/events",
      icon: Calendar,
      iconClass: "border-aurora-blue/25 bg-aurora-blue/15 text-aurora-blue",
      glowClass: "hover:border-aurora-blue/45",
    },
    {
      label: "Active Tasks",
      value: tasks?.length ?? 0,
      subtitle: "Assignments & deadlines",
      href: "/portal/tasks",
      icon: CheckSquare,
      iconClass: "border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-cyan",
      glowClass: "hover:border-aurora-cyan/45",
    },
    {
      label: "Announcements",
      value: announcements?.length ?? 0,
      subtitle: "Recent notices",
      href: "/portal/announcements",
      icon: Megaphone,
      iconClass: "border-primary/25 bg-primary/15 text-primary",
      glowClass: "hover:border-primary/45",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="glass-surface relative overflow-hidden rounded-xl border p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-cyan/60 to-transparent"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/25 bg-aurora-violet/10 px-2.5 py-0.5 text-[11px] font-medium text-aurora-violet dark:text-aurora-cyan">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Student Portal
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Welcome back, {ctx.fullName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {student
                ? `${student.registration_number} · ${student.department?.name ?? "General Batch"}`
                : "Student Portal Overview"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/portal/academics"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-violet/40 hover:bg-accent/70 aurora-ring"
            >
              <Award className="h-3.5 w-3.5 text-aurora-violet dark:text-aurora-cyan" aria-hidden="true" />
              Academic Records
            </Link>
            <Link
              href="/portal/directory"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-blue/40 hover:bg-accent/70 aurora-ring"
            >
              Batch Directory
            </Link>
          </div>
        </div>
      </div>

      {hasLoadError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Some portal metrics could not be loaded right now. Refresh to try again.</p>
        </div>
      )}

      {student && student.verification_status !== "verified" && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <span>
            Your student profile is currently <strong>{student.verification_status}</strong>. A
            batch representative will verify your registration shortly.
          </span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link key={stat.label} href={stat.href} className="group block rounded-xl aurora-ring">
              <Card
                className={cn(
                  "glass-surface h-full rounded-xl transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-elevated",
                  stat.glowClass
                )}
              >
                <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
                  <div className="space-y-1">
                    <CardDescription className="text-xs font-medium text-muted-foreground">
                      {stat.label}
                    </CardDescription>
                    <div className="text-3xl font-bold tracking-tight tabular-nums text-foreground">
                      {stat.value}
                    </div>
                  </div>
                  <div
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-transform duration-200 group-hover:scale-105",
                      stat.iconClass
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between pt-0 text-xs text-muted-foreground">
                  <span>{stat.subtitle}</span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="glass-surface rounded-xl">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 pb-4">
            <CardTitle className="text-base">Latest Announcements</CardTitle>
            <Link
              href="/portal/announcements"
              className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
            >
              View all <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            {(announcements ?? []).length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 py-8 text-center">
                <Megaphone className="mb-2 h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">No announcements yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Official batch notices will appear here.
                </p>
              </div>
            ) : (
              announcements?.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 border-b border-border/60 pb-2.5 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(a.published_at)}</p>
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
              ))
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface rounded-xl">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 pb-4">
            <CardTitle className="text-base">Upcoming Events & Deadlines</CardTitle>
            <Link
              href="/portal/events"
              className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
            >
              View all <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            {(events ?? []).length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 py-8 text-center">
                <Calendar className="mb-2 h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">No upcoming events scheduled</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Check back later for workshops and batch meetings.
                </p>
              </div>
            ) : (
              events?.map((e) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between gap-3 border-b border-border/60 pb-2.5 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{e.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {e.location ?? "Online / TBA"}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatDateTime(e.start_time)}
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
