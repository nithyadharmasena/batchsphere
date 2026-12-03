"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_GRADING_SCALE, resolveGradeFromMarks } from "@/lib/academics/gpa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { GradeRule } from "@/types/database";

interface Props {
  students: Array<{ id: string; registration_number: string; full_name: string }>;
  modules: Array<{ id: string; code: string; title: string; credits: number }>;
  semesters: Array<{ id: string; name: string }>;
  initialResults: Array<{
    id: string;
    marks: number | null;
    grade: string;
    grade_point: number;
    credits: number;
    is_published: boolean;
    student?: { registration_number: string; full_name: string } | null;
    module?: { code: string; title: string } | null;
  }>;
  gradingScale?: GradeRule[];
}

export function ResultsManager({
  students,
  modules,
  semesters,
  initialResults,
  gradingScale = DEFAULT_GRADING_SCALE,
}: Props) {
  const router = useRouter();
  const [studentId, setStudentId] = React.useState(students[0]?.id ?? "");
  const [moduleId, setModuleId] = React.useState(modules[0]?.id ?? "");
  const [semesterId, setSemesterId] = React.useState(semesters[0]?.id ?? "");
  const [marks, setMarks] = React.useState("75");
  const [saving, setSaving] = React.useState(false);

  const preview = resolveGradeFromMarks(Number(marks) || 0, gradingScale);

  const handleSaveResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !moduleId || !semesterId) {
      return toast.error("Please select student, module, and semester");
    }
    setSaving(true);
    try {
      const mod = modules.find((m) => m.id === moduleId);
      const supabase = createClient();
      const { error } = await supabase.from("results").upsert(
        {
          student_id: studentId,
          module_id: moduleId,
          semester_id: semesterId,
          marks: Number(marks),
          grade: preview.grade,
          grade_point: preview.gradePoint,
          credits: mod?.credits ?? 3,
          is_published: false,
        },
        { onConflict: "student_id,module_id,semester_id" }
      );
      if (error) return toast.error(error.message);
      toast.success("Result saved as draft (unpublished)");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (id: string, current: boolean) => {
    const supabase = createClient();
    const { error } = await supabase
      .from("results")
      .update({
        is_published: !current,
        published_at: !current ? new Date().toISOString() : null,
      })
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(!current ? "Result published to student" : "Result unpublished");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Record Module Result</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveResult} className="grid gap-3 sm:grid-cols-5">
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.registration_number} — {s.full_name}
                </option>
              ))}
            </select>
            <select
              value={moduleId}
              onChange={(e) => setModuleId(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.title}
                </option>
              ))}
            </select>
            <select
              value={semesterId}
              onChange={(e) => setSemesterId(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
              />
              <Badge variant="outline" className="shrink-0">
                {preview.grade} ({preview.gradePoint})
              </Badge>
            </div>
            <Button type="submit" disabled={saving}>
              <Plus className="h-3.5 w-3.5" /> Save Draft
            </Button>
          </form>
        </CardContent>
      </Card>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Student</TableHead>
            <TableHead>Module</TableHead>
            <TableHead>Marks</TableHead>
            <TableHead>Grade</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {initialResults.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                No results recorded yet.
              </TableCell>
            </TableRow>
          ) : (
            initialResults.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs">
                  {r.student?.registration_number} — {r.student?.full_name}
                </TableCell>
                <TableCell>
                  {r.module?.code} · {r.module?.title}
                </TableCell>
                <TableCell>{r.marks ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {r.grade} ({r.grade_point})
                  </Badge>
                </TableCell>
                <TableCell>
                  <Badge variant={r.is_published ? "success" : "warning"}>
                    {r.is_published ? "Published" : "Draft"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => togglePublish(r.id, r.is_published)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {r.is_published ? "Unpublish" : "Publish"}
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
