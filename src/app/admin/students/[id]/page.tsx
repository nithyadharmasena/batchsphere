import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { canAccessDepartmentResource, getDepartmentScope } from "@/lib/auth/department-scope";
import { calculateGPA } from "@/lib/academics/gpa";
import { getGpaPolicy } from "@/lib/settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";

const uuidSchema = z.string().uuid();

export default async function AdminStudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requirePermission("students.view");
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    notFound();
  }

  const deptScope = getDepartmentScope(ctx);
  if (deptScope.scoped && deptScope.missingAssignment) {
    return (
      <div className="space-y-6">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/students">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
          </Link>
        </Button>
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to view department student profiles.
        </div>
      </div>
    );
  }

  const supabase = await createClient();

  const [
    { data: student, error: studentErr },
    { data: results, error: resultsErr },
    { count: draftCount, error: draftErr },
    { data: requests, error: reqErr },
    gpaPolicy,
  ] = await Promise.all([
    supabase
      .from("students")
      .select("*, department:departments(*)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("results")
      .select("*, module:modules(code, title), semester:semesters(semester_number)")
      .eq("student_id", id)
      .eq("is_published", true),
    supabase
      .from("results")
      .select("*", { count: "exact", head: true })
      .eq("student_id", id)
      .eq("is_published", false),
    supabase
      .from("student_requests")
      .select("*")
      .eq("student_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    getGpaPolicy(),
  ]);

  if (!student && !studentErr) notFound();
  if (student && !canAccessDepartmentResource(ctx, student.department_id)) {
    notFound();
  }
  if (!student) {
    return (
      <div className="space-y-6">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/students">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
          </Link>
        </Button>
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load this student record right now. Please refresh to try again.
        </div>
      </div>
    );
  }

  const hasPartialError = Boolean(resultsErr || draftErr || reqErr);

  const gpa = calculateGPA(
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/students">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{student.full_name}</h1>
          <p className="font-mono text-xs text-muted-foreground">{student.registration_number}</p>
        </div>
      </div>

      {hasPartialError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Some academic or request details could not be loaded right now.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Profile Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="break-all">
              <span className="text-muted-foreground">Email:</span> {student.email}
            </p>
            <p>
              <span className="text-muted-foreground">Phone:</span> {student.phone ?? "—"}
            </p>
            <p>
              <span className="text-muted-foreground">Department:</span>{" "}
              {student.department?.name ?? "Unassigned"}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Badge className="capitalize">{student.status.replace(/_/g, " ")}</Badge>
              <Badge variant="outline" className="capitalize">
                {student.verification_status}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Academic Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-3xl font-bold tabular-nums">
              {gpa.gpa.toFixed(gpaPolicy.decimal_places)}
            </p>
            <p className="text-xs text-muted-foreground">
              Official GPA across {gpa.moduleCount} published modules ({gpa.earnedCredits}/
              {gpa.totalCredits} credits)
            </p>
            {(draftCount ?? 0) > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {draftCount} unpublished draft result{draftCount === 1 ? "" : "s"} excluded
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="text-sm">Recent Requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(requests ?? []).length === 0 ? (
              <p className="text-muted-foreground">No requests submitted.</p>
            ) : (
              requests?.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5 last:border-0 last:pb-0"
                >
                  <span className="min-w-0 truncate font-medium">{req.subject}</span>
                  <Badge variant="secondary" className="shrink-0 capitalize">
                    {req.status.replace(/_/g, " ")}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-sm">Activity & Registration Metadata</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-xs text-muted-foreground">
          <p>Created: {formatDateTime(student.created_at)}</p>
          <p>Last Updated: {formatDateTime(student.updated_at)}</p>
          <p>Verified At: {formatDateTime(student.verified_at)}</p>
        </CardContent>
      </Card>
    </div>
  );
}
