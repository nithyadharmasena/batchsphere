import Link from "next/link";
import { Award, Calendar, CheckSquare, Megaphone, ShieldAlert } from "lucide-react";
import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { calculateGPA } from "@/lib/academics/gpa";
import { getGpaPolicy } from "@/lib/settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";

export default async function PortalDashboardPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [
    { data: student },
    { data: announcements },
    { data: events },
    { data: tasks },
    { data: results },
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
      : Promise.resolve({ data: [] }),
    getGpaPolicy(),
  ]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Welcome back, {ctx.fullName}
        </h1>
        <p className="text-sm text-muted-foreground">
          {student
            ? `${student.registration_number} · ${student.department?.name ?? "General Batch"}`
            : "Student Portal Overview"}
        </p>
      </div>

      {student && student.verification_status !== "verified" && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span>
            Your student profile is currently <strong>{student.verification_status}</strong>. A
            batch representative will verify your registration shortly.
          </span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/portal/academics">
          <Card className="hover:bg-muted/30 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription className="text-xs">Current GPA</CardDescription>
              <Award className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{gpaValue.toFixed(gpaPolicy.decimal_places)}</div>
              <p className="text-xs text-muted-foreground">{totalCredits} published credits</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/portal/events">
          <Card className="hover:bg-muted/30 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription className="text-xs">Upcoming Events</CardDescription>
              <Calendar className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{events?.length ?? 0}</div>
              <p className="text-xs text-muted-foreground">Scheduled for batch</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/portal/tasks">
          <Card className="hover:bg-muted/30 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription className="text-xs">Active Tasks</CardDescription>
              <CheckSquare className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{tasks?.length ?? 0}</div>
              <p className="text-xs text-muted-foreground">Assignments & deadlines</p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/portal/announcements">
          <Card className="hover:bg-muted/30 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription className="text-xs">Announcements</CardDescription>
              <Megaphone className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{announcements?.length ?? 0}</div>
              <p className="text-xs text-muted-foreground">Recent notices</p>
            </CardContent>
          </Card>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Latest Announcements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(announcements ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No announcements yet.</p>
            ) : (
              announcements?.map((a) => (
                <div key={a.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                  <div>
                    <p className="text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(a.published_at)}</p>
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
            <CardTitle className="text-base">Upcoming Events & Deadlines</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(events ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming events scheduled.</p>
            ) : (
              events?.map((e) => (
                <div key={e.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                  <div>
                    <p className="text-sm font-medium">{e.title}</p>
                    <p className="text-xs text-muted-foreground">{e.location ?? "Online / TBA"}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{formatDateTime(e.start_time)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
