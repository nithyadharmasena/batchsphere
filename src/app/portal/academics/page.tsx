import { BookOpen, CalendarDays, GraduationCap } from "lucide-react";
import { calculateGPA } from "@/lib/academics/gpa";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isDepartmentTargetMatch,
  isPortalContentVisible,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getGpaPolicy, getPortalPolicy } from "@/lib/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
} from "@/components/portal/portal-empty-state";
import { formatDate, formatDateTime } from "@/lib/utils";

export default async function PortalAcademicsPage() {
  const ctx = await requirePortalActor();
  const [supabase, gpaPolicy, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getGpaPolicy(),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "academics");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Academic Records & GPA"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const [
    { data: results, error },
    { data: semesters },
    { data: rawModules },
    { data: rawEvents },
  ] = await Promise.all([
    ctx.studentId
      ? supabase
          .from("results")
          .select("*, module:modules(code, title), semester:semesters(name, semester_number)")
          .eq("student_id", ctx.studentId)
          .eq("is_published", true)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("semesters")
      .select("id, name, semester_number, start_date, end_date, is_current, academic_year:academic_years(name)")
      .order("semester_number", { ascending: true })
      .limit(12),
    supabase
      .from("modules")
      .select("id, code, title, credits, is_core, department_id, semester_id")
      .order("code", { ascending: true })
      .limit(100),
    supabase
      .from("events")
      .select("id, title, event_type, start_time, location, visibility_status, target_department_id")
      .in("event_type", ["exam", "deadline", "seminar", "workshop"])
      .eq("status", "upcoming")
      .order("start_time", { ascending: true })
      .limit(20),
  ]);

  const departmentModules = (rawModules ?? []).filter((m) =>
    isDepartmentTargetMatch(m.department_id, ctx.departmentId, adminBypass)
  );
  const academicEvents = (rawEvents ?? [])
    .filter((e) => isPortalContentVisible(e, ctx))
    .slice(0, 6);

  const summary = calculateGPA(
    (results ?? []).map((r) => {
      const sem = r.semester as unknown as { name?: string; semester_number?: number } | null;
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

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Academic Records & GPA</h1>
        <p className="text-sm text-muted-foreground">
          Official published module grades, credit-weighted cumulative GPA, and departmental schedule.
        </p>
      </div>

      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load your published academic records right now. Please refresh to try again.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="glass-surface">
          <CardHeader className="pb-2">
            <CardDescription>Cumulative GPA</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl tabular-nums">
              {summary.gpa.toFixed(gpaPolicy.decimal_places)}
            </CardTitle>
          </CardContent>
        </Card>
        <Card className="glass-surface">
          <CardHeader className="pb-2">
            <CardDescription>Earned Credits</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl tabular-nums">
              {summary.earnedCredits} / {summary.totalCredits}
            </CardTitle>
          </CardContent>
        </Card>
        <Card className="glass-surface">
          <CardHeader className="pb-2">
            <CardDescription>Published Modules</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl tabular-nums">{summary.moduleCount}</CardTitle>
          </CardContent>
        </Card>
      </div>

      {(results ?? []).length === 0 ? (
        <PortalEmptyState
          icon={GraduationCap}
          title="No published results available yet"
          description="Your module grades and cumulative GPA will appear here as soon as results are published."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Module</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Credits</TableHead>
              <TableHead>Marks</TableHead>
              <TableHead>Grade</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {results?.map((r) => {
              const mod = r.module as unknown as { code?: string; title?: string } | null;
              const sem = r.semester as unknown as { name?: string } | null;
              return (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">
                    <span className="mr-2 font-mono text-xs">{mod?.code}</span>
                    {mod?.title}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{sem?.name ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{r.credits}</TableCell>
                  <TableCell className="tabular-nums">{r.marks ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant="secondary">
                      {r.grade} ({r.grade_point})
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="glass-surface">
          <CardHeader className="flex flex-row items-center gap-2 pb-3">
            <CalendarDays className="h-4 w-4 text-aurora-text-violet dark:text-aurora-text-cyan" aria-hidden="true" />
            <div>
              <CardTitle className="text-base">
                Academic Calendar{ctx.departmentCode ? ` · ${ctx.departmentCode}` : ""}
              </CardTitle>
              <CardDescription>Semesters and upcoming academic dates</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {(semesters ?? []).length === 0 && academicEvents.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No academic calendar entries published yet.
              </p>
            ) : (
              <>
                {(semesters ?? []).map((sem) => {
                  const ay = sem.academic_year as unknown as { name?: string } | null;
                  return (
                    <div
                      key={sem.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {sem.name}
                          {ay?.name ? ` (${ay.name})` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(sem.start_date)} — {formatDate(sem.end_date)}
                        </p>
                      </div>
                      {sem.is_current && <Badge variant="secondary">Current</Badge>}
                    </div>
                  );
                })}
                {academicEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{ev.title}</p>
                      <p className="text-xs capitalize text-muted-foreground">
                        {ev.event_type} · {ev.location ?? "Online / TBA"}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDateTime(ev.start_time)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader className="flex flex-row items-center gap-2 pb-3">
            <BookOpen className="h-4 w-4 text-aurora-text-blue" aria-hidden="true" />
            <div>
              <CardTitle className="text-base">
                Curriculum Modules{ctx.departmentCode ? ` · ${ctx.departmentCode}` : ""}
              </CardTitle>
              <CardDescription>Modules applicable to your batch or department</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {departmentModules.length === 0 ? (
              <p className="text-xs text-muted-foreground">No modules assigned yet.</p>
            ) : (
              departmentModules.slice(0, 12).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2"
                >
                  <div className="min-w-0">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{m.code}</span>
                    <span className="truncate font-medium">{m.title}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    {m.credits} cr
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
