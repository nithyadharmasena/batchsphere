import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { calculateGPA } from "@/lib/academics/gpa";
import { getGpaPolicy } from "@/lib/settings";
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

export default async function PortalAcademicsPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [{ data: results }, gpaPolicy] = await Promise.all([
    ctx.studentId
      ? supabase
          .from("results")
          .select("*, module:modules(code, title), semester:semesters(name, semester_number)")
          .eq("student_id", ctx.studentId)
          .eq("is_published", true)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    getGpaPolicy(),
  ]);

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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Academic Records & GPA</h1>
        <p className="text-sm text-muted-foreground">
          Official published module grades and credit-weighted cumulative GPA.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cumulative GPA</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl">{summary.gpa.toFixed(gpaPolicy.decimal_places)}</CardTitle>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Earned Credits</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl">
              {summary.earnedCredits} / {summary.totalCredits}
            </CardTitle>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Published Modules</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-3xl">{summary.moduleCount}</CardTitle>
          </CardContent>
        </Card>
      </div>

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
          {(results ?? []).length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                No published results available yet.
              </TableCell>
            </TableRow>
          ) : (
            results?.map((r) => {
              const mod = r.module as unknown as { code?: string; title?: string } | null;
              const sem = r.semester as unknown as { name?: string } | null;
              return (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">
                    <span className="font-mono text-xs mr-2">{mod?.code}</span>
                    {mod?.title}
                  </TableCell>
                  <TableCell>{sem?.name ?? "—"}</TableCell>
                  <TableCell>{r.credits}</TableCell>
                  <TableCell>{r.marks ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {r.grade} ({r.grade_point})
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
