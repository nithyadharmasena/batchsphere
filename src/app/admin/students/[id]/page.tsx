import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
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
  await requirePermission("students.view");
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    notFound();
  }

  const supabase = await createClient();

  const [
    { data: student },
    { data: results },
    { count: draftCount },
    { data: requests },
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
      .order("created_at", { ascending: false }),
    getGpaPolicy(),
  ]);

  if (!student) notFound();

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
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/students">
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{student.full_name}</h1>
          <p className="font-mono text-xs text-muted-foreground">{student.registration_number}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Profile Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p><span className="text-muted-foreground">Email:</span> {student.email}</p>
            <p><span className="text-muted-foreground">Phone:</span> {student.phone ?? "—"}</p>
            <p><span className="text-muted-foreground">Department:</span> {student.department?.name ?? "Unassigned"}</p>
            <div className="flex gap-2 pt-1">
              <Badge>{student.status}</Badge>
              <Badge variant="outline">{student.verification_status}</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Academic Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-3xl font-bold">{gpa.gpa.toFixed(gpaPolicy.decimal_places)}</p>
            <p className="text-xs text-muted-foreground">
              Official GPA across {gpa.moduleCount} published modules ({gpa.earnedCredits}/{gpa.totalCredits} credits)
            </p>
            {(draftCount ?? 0) > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {draftCount} unpublished draft result{draftCount === 1 ? "" : "s"} excluded
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Recent Requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(requests ?? []).length === 0 ? (
              <p className="text-muted-foreground">No requests submitted.</p>
            ) : (
              requests?.map((req) => (
                <div key={req.id} className="flex items-center justify-between border-b pb-1.5">
                  <span className="truncate font-medium">{req.subject}</span>
                  <Badge variant="secondary">{req.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Activity & Registration Metadata</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-1">
          <p>Created: {formatDateTime(student.created_at)}</p>
          <p>Last Updated: {formatDateTime(student.updated_at)}</p>
          <p>Verified At: {formatDateTime(student.verified_at)}</p>
        </CardContent>
      </Card>
    </div>
  );
}
