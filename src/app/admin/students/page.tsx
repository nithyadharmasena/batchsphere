import { createClient } from "@/lib/supabase/server";
import { requirePermission, hasPermission } from "@/lib/auth/permissions";
import { StudentsManager } from "@/components/admin/students-manager";
import type { Department, Student } from "@/types/database";

export default async function AdminStudentsPage() {
  const ctx = await requirePermission("students.view");
  const supabase = await createClient();

  const [{ data: students }, { data: departments }, { data: importHistory }] =
    await Promise.all([
      supabase
        .from("students")
        .select("*, department:departments(*)")
        .order("registration_number", { ascending: true }),
      supabase.from("departments").select("*").order("code"),
      supabase
        .from("student_import_batches")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Directory</h1>
        <p className="text-sm text-muted-foreground">
          Manage batch students, bulk CSV/Excel imports, statuses, and profiles.
        </p>
      </div>

      <StudentsManager
        initialStudents={(students ?? []) as Student[]}
        departments={(departments ?? []) as Department[]}
        importHistory={importHistory ?? []}
        canEdit={hasPermission(ctx, "students.edit") || hasPermission(ctx, "students.create")}
        canImportExport={hasPermission(ctx, "students.import_export")}
      />
    </div>
  );
}
