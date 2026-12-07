import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { AcademicsManager } from "@/components/admin/academics-manager";

export default async function AdminAcademicsPage() {
  await requirePermission("academics.manage");
  const supabase = await createClient();

  const [
    { data: academicYears, error: yearsErr },
    { data: semesters, error: semErr },
    { data: departments, error: deptErr },
    { data: modules, error: modErr },
  ] = await Promise.all([
    supabase.from("academic_years").select("*").order("start_date", { ascending: false }).limit(50),
    supabase.from("semesters").select("*").order("semester_number").limit(50),
    supabase.from("departments").select("*").order("code").limit(100),
    supabase.from("modules").select("*").order("code").limit(500),
  ]);

  const hasError = Boolean(yearsErr || semErr || deptErr || modErr);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Academic Management</h1>
        <p className="text-sm text-muted-foreground">
          Configure academic years, semesters, departments, and credit-weighted modules.
        </p>
      </div>

      {hasError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Some academic records could not be loaded right now. Please refresh to try again.
        </div>
      )}

      <AcademicsManager
        academicYears={academicYears ?? []}
        semesters={semesters ?? []}
        departments={departments ?? []}
        modules={modules ?? []}
      />
    </div>
  );
}
