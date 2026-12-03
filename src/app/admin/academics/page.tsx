import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { AcademicsManager } from "@/components/admin/academics-manager";

export default async function AdminAcademicsPage() {
  await requirePermission("academics.manage");
  const supabase = await createClient();

  const [{ data: academicYears }, { data: semesters }, { data: departments }, { data: modules }] =
    await Promise.all([
      supabase.from("academic_years").select("*").order("start_date", { ascending: false }),
      supabase.from("semesters").select("*").order("semester_number"),
      supabase.from("departments").select("*").order("code"),
      supabase.from("modules").select("*").order("code"),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Academic Management</h1>
        <p className="text-sm text-muted-foreground">
          Configure academic years, semesters, departments, and credit-weighted modules.
        </p>
      </div>

      <AcademicsManager
        academicYears={academicYears ?? []}
        semesters={semesters ?? []}
        departments={departments ?? []}
        modules={modules ?? []}
      />
    </div>
  );
}
