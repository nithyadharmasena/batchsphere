import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { calculateGPA } from "@/lib/academics/gpa";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";

export default async function AdminStudentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("students.view");
  const { id } = await params;
  const supabase = await createClient();

  const [{ data: student }, { data: results }, { data: requests }] = await Promise.all([
    supabase
      .from("students")
      .select("*, department:departments(*)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("results")
      .select("*, module:modules(code, title)")
      .eq("student_id", id),
    supabase
      .from("student_requests")
      .select("*")
      .eq("student_id", id)
      .order("created_at", { ascending: false }),
  ]);

  if (!student) notFound();

  const gpa = calculateGPA(
    (results ?? []).map((r) => ({
      moduleId: r.module_id,
      credits: Number(r.credits),
      gradePoint: Number(r.grade_point),
      grade: r.grade,
    }))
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
            <p className="text-3xl font-bold">{gpa.gpa.toFixed(2)}</p>
            <p className="text-xs text-muted-foreground">
              Cumulative GPA across {gpa.moduleCount} modules ({gpa.earnedCredits}/{gpa.totalCredits} credits)
            </p>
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
