import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  Calendar,
  CalendarDays,
  CheckSquare,
  Megaphone,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { calculateGPA } from "@/lib/academics/gpa";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isPortalContentVisible,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getGpaPolicy, getPortalPolicy } from "@/lib/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PortalEmptyState } from "@/components/portal/portal-empty-state";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

export default async function PortalDashboardPage() {
  const ctx = await requirePortalActor();
  const [supabase, gpaPolicy, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getGpaPolicy(),
    getPortalPolicy(),
  ]);

  const adminBypass = hasPortalAdminBypass(ctx);
  const academicsState = getPortalModuleState(portalPolicy, "academics");
  const announcementsState = getPortalModuleState(portalPolicy, "announcements");
  const eventsState = getPortalModuleState(portalPolicy, "events");
  const tasksState = getPortalModuleState(portalPolicy, "tasks");
  const directoryState = getPortalModuleState(portalPolicy, "directory");

  const showAcademics = adminBypass || (!academicsState.isHidden && !academicsState.isMaintenance);
  const showAnnouncements =
    adminBypass || (!announcementsState.isHidden && !announcementsState.isMaintenance);
  const showEvents = adminBypass || (!eventsState.isHidden && !eventsState.isMaintenance);
  const showTasks = adminBypass || (!tasksState.isHidden && !tasksState.isMaintenance);
  const showDirectory = adminBypass || (!directoryState.isHidden && !directoryState.isMaintenance);

  const [
    { data: student, error: studentErr },
    { data: rawAnnouncements, error: announcementsErr },
    { data: rawEvents, error: eventsErr },
    { data: rawTasks, error: tasksErr },
    { data: results, error: resultsErr },
    { data: currentYear },
    { data: currentSemesters },
  ] = await Promise.all([
    ctx.studentId
      ? supabase
          .from("students")
          .select(
            "id, registration_number, student_id, full_name, status, verification_status, department_id, department:departments(code, name)"
          )
          .eq("id", ctx.studentId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    showAnnouncements
      ? supabase
          .from("announcements")
          .select(
            "id, title, priority, published_at, expires_at, visibility_status, target_department_id"
          )
          .order("is_pinned", { ascending: false })
          .order("published_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    showEvents
      ? supabase
          .from("events")
          .select(
            "id, title, event_type, start_time, end_time, location, visibility_status, target_department_id"
          )
          .eq("status", "upcoming")
          .order("start_time", { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    showTasks
      ? supabase
          .from("tasks")
          .select("id, title, due_date, priority, visibility_status, target_department_id")
          .order("due_date", { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    showAcademics && ctx.studentId
      ? supabase
          .from("results")
          .select(
            "module_id, semester_id, credits, grade_point, grade, created_at, updated_at, published_at, semester:semesters(semester_number)"
          )
          .eq("student_id", ctx.studentId)
          .eq("is_published", true)
      : Promise.resolve({ data: [], error: null }),
    showAcademics
      ? supabase
          .from("academic_years")
          .select("id, name, start_date, end_date")
          .eq("is_current", true)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    showAcademics
      ? supabase
          .from("semesters")
          .select("id, name, semester_number, start_date, end_date, is_current")
          .order("semester_number", { ascending: true })
          .limit(8)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const nowMs = Date.now();
  const canSeeUnverifiedAnnouncements =
    adminBypass ||
    ctx.verificationStatus === "verified" ||
    portalPolicy.allow_unverified_announcements;

  const announcements = canSeeUnverifiedAnnouncements
    ? (rawAnnouncements ?? []).filter((a) => isPortalContentVisible(a, ctx, nowMs)).slice(0, 4)
    : [];
  const events = (rawEvents ?? []).filter((e) => isPortalContentVisible(e, ctx, nowMs)).slice(0, 4);
  const tasks = (rawTasks ?? []).filter((t) => isPortalContentVisible(t, ctx, nowMs)).slice(0, 4);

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
    showAcademics
      ? {
          label: "Current GPA",
          value: gpaValue.toFixed(gpaPolicy.decimal_places),
          subtitle: `${totalCredits} published credits`,
          href: "/portal/academics",
          icon: Award,
          iconClass: "border-aurora-violet/25 bg-aurora-violet/15 text-aurora-text-violet",
          glowClass: "hover:border-aurora-violet/45",
        }
      : null,
    showEvents
      ? {
          label: "Upcoming Events",
          value: events.length,
          subtitle: "Scheduled for your batch",
          href: "/portal/events",
          icon: Calendar,
          iconClass: "border-aurora-blue/25 bg-aurora-blue/15 text-aurora-text-blue",
          glowClass: "hover:border-aurora-blue/45",
        }
      : null,
    showTasks
      ? {
          label: "Active Tasks",
          value: tasks.length,
          subtitle: "Assignments & deadlines",
          href: "/portal/tasks",
          icon: CheckSquare,
          iconClass: "border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-text-cyan",
          glowClass: "hover:border-aurora-cyan/45",
        }
      : null,
    showAnnouncements
      ? {
          label: "Announcements",
          value: announcements.length,
          subtitle: "Recent published notices",
          href: "/portal/announcements",
          icon: Megaphone,
          iconClass: "border-primary/25 bg-primary/15 text-primary",
          glowClass: "hover:border-primary/45",
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  const activeSemester =
    (currentSemesters ?? []).find((s) => s.is_current) ?? (currentSemesters ?? [])[0] ?? null;

  const scheduleEvents = events.slice(0, 3);
  const scheduleTasks = tasks.slice(0, 3);
  const studentDept = student?.department as unknown as { code?: string; name?: string } | null;

  return (
    <div className="aurora-page-enter min-w-0 space-y-6">
      <div className="glass-surface relative overflow-hidden rounded-xl border p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-cyan/60 to-transparent"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/25 bg-aurora-violet/10 px-2.5 py-0.5 text-xs font-medium text-aurora-text-violet dark:text-aurora-text-cyan">
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              Student Portal
            </div>
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              Welcome back, {ctx.fullName}
            </h1>
            <p className="break-words text-sm text-muted-foreground">
              {student
                ? `${student.registration_number} · ${studentDept?.name ?? "General Batch"}`
                : "Student Portal Overview"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showAcademics && (
              <Link
                href="/portal/academics"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-violet/40 hover:bg-accent/70 aurora-ring"
              >
                <Award
                  className="h-3.5 w-3.5 text-aurora-text-violet dark:text-aurora-text-cyan"
                  aria-hidden="true"
                />
                Academic Records
              </Link>
            )}
            {showDirectory && (
              <Link
                href="/portal/directory"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-blue/40 hover:bg-accent/70 aurora-ring"
              >
                Batch Directory
              </Link>
            )}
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
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
            aria-hidden="true"
          />
          <span>
            Your student profile is currently <strong>{student.verification_status}</strong>. A
            batch representative will verify your registration shortly.
          </span>
        </div>
      )}

      {stats.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-2 pt-0 text-xs text-muted-foreground">
                    <span className="line-clamp-2 min-w-0 break-words">{stat.subtitle}</span>
                    <ArrowUpRight
                      className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                      aria-hidden="true"
                    />
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      {showAcademics && (currentYear || activeSemester || scheduleEvents.length > 0 || scheduleTasks.length > 0) && (
        <Card className="glass-surface min-w-0 rounded-xl">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-4">
            <div className="flex min-w-0 items-start gap-2.5">
              <CalendarDays
                className="mt-0.5 h-4 w-4 shrink-0 text-aurora-text-violet dark:text-aurora-text-cyan"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <CardTitle className="break-words text-base">
                  Academic Calendar &amp; Schedule
                  {studentDept?.code ? ` · ${studentDept.code}` : ""}
                </CardTitle>
                <CardDescription className="break-words">
                  {currentYear
                    ? `${currentYear.name}${activeSemester ? ` — ${activeSemester.name}` : ""}`
                    : activeSemester
                      ? activeSemester.name
                      : "Upcoming departmental schedule and key academic milestones"}
                </CardDescription>
              </div>
            </div>
            <Link
              href="/portal/academics"
              className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
            >
              Full Schedule <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 pt-4 md:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Term Window
              </p>
              {activeSemester ? (
                <div className="min-w-0 rounded-lg border border-border/70 bg-background/50 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words font-medium">{activeSemester.name}</span>
                    <Badge variant="secondary" className="shrink-0">
                      Semester {activeSemester.semester_number}
                    </Badge>
                  </div>
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {formatDate(activeSemester.start_date)} — {formatDate(activeSemester.end_date)}
                  </p>
                </div>
              ) : currentYear ? (
                <div className="min-w-0 rounded-lg border border-border/70 bg-background/50 p-3 text-sm">
                  <p className="break-words font-medium">{currentYear.name}</p>
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {formatDate(currentYear.start_date)} — {formatDate(currentYear.end_date)}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No active academic term configured yet.
                </p>
              )}
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Next Deadlines &amp; Sessions
              </p>
              {scheduleEvents.length === 0 && scheduleTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  You&apos;re all caught up — no upcoming deadlines right now.
                </p>
              ) : (
                <div className="space-y-2">
                  {scheduleEvents.map((ev) => (
                    <div
                      key={`sched-ev-${ev.id}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-xs"
                    >
                      <span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">
                        {ev.title}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatDateTime(ev.start_time)}
                      </span>
                    </div>
                  ))}
                  {scheduleTasks.map((t) => (
                    <div
                      key={`sched-task-${t.id}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-xs"
                    >
                      <span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">
                        {t.title}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {t.due_date ? formatDateTime(t.due_date) : "Open deadline"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {(showAnnouncements || showEvents) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {showAnnouncements && (
            <Card className="glass-surface min-w-0 rounded-xl">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-4">
                <CardTitle className="break-words text-base">Latest Announcements</CardTitle>
                <Link
                  href="/portal/announcements"
                  className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
                >
                  View all <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-3 pt-4">
                {announcements.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-8 text-center">
                    <Megaphone className="mb-2 h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">You&apos;re all caught up!</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Official batch notices will appear here once published.
                    </p>
                  </div>
                ) : (
                  announcements.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between gap-3 border-b border-border/60 pb-2.5 last:border-0 last:pb-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="line-clamp-2 break-words text-sm font-medium">{a.title}</p>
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
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {showEvents && (
            <Card className="glass-surface min-w-0 rounded-xl">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-4">
                <CardTitle className="break-words text-base">
                  Upcoming Events &amp; Deadlines
                </CardTitle>
                <Link
                  href="/portal/events"
                  className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-medium text-primary hover:underline aurora-ring"
                >
                  View all <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-3 pt-4">
                {events.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-8 text-center">
                    <Calendar className="mb-2 h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">No upcoming events scheduled</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Check back later for workshops and batch meetings.
                    </p>
                  </div>
                ) : (
                  events.map((e) => (
                    <div
                      key={e.id}
                      className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border/60 pb-2.5 last:border-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="line-clamp-2 break-words text-sm font-medium">{e.title}</p>
                        <p className="line-clamp-2 break-words text-xs text-muted-foreground">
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
          )}
        </div>
      )}

      {!showAnnouncements && !showEvents && !showAcademics && (
        <PortalEmptyState
          title="Portal sections are currently hidden"
          description="Batch administrators have temporarily hidden student portal modules. Check back soon."
        />
      )}
    </div>
  );
}
