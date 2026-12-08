import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { AcademicsManager } from "@/components/admin/academics-manager";
import { Badge } from "@/components/ui/badge";

export default async function AdminAcademicsPage() {
  const ctx = await requirePermission("academics.manage");
  const supabase = await createClient();

  const missingDeptAssignment = ctx.isDepartmentScoped && !ctx.assignedDepartmentId;

  const loadModules = async () => {
    if (missingDeptAssignment) {
      return { data: [], error: null };
    }

    let query = supabase
      .from("modules")
      .select(
        "id, code, title, credits, semester_id, semester_number, academic_year_id, department_id, is_common, is_core, module_type, counts_toward_gpa, is_archived, description"
      )
      .order("code");

    if (ctx.isDepartmentScoped && ctx.assignedDepartmentId) {
      query = query.or(`department_id.eq.${ctx.assignedDepartmentId},is_common.eq.true`);
    }

    const res = await query.limit(500);
    if (res.error) {
      let fallback = supabase
        .from("modules")
        .select("id, code, title, credits, semester_id, department_id, is_core, description")
        .order("code");
      if (ctx.isDepartmentScoped && ctx.assignedDepartmentId) {
        fallback = fallback.eq("department_id", ctx.assignedDepartmentId);
      }
      const fbRes = await fallback.limit(500);
      return { data: fbRes.data ?? [], error: fbRes.error };
    }

    return { data: res.data ?? [], error: null };
  };

  const loadSemesters = async () => {
    const res = await supabase
      .from("semesters")
      .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current, status")
      .order("semester_number")
      .limit(100);
    if (res.error) {
      const fb = await supabase
        .from("semesters")
        .select("id, academic_year_id, name, semester_number, start_date, end_date, is_current")
        .order("semester_number")
        .limit(100);
      return { data: fb.data ?? [], error: fb.error };
    }
    return { data: res.data ?? [], error: null };
  };

  const [
    { data: academicYears, error: yearsErr },
    { data: semesters, error: semErr },
    { data: departments, error: deptErr },
    { data: modules, error: modErr },
    { data: gradingScales, error: scaleErr },
  ] = await Promise.all([
    supabase
      .from("academic_years")
      .select("id, name, start_date, end_date, is_current")
      .order("start_date", { ascending: false })
      .limit(50),
    loadSemesters(),
    supabase
      .from("departments")
      .select("id, code, name, capacity, hod_name, description, is_active")
      .order("code")
      .limit(100),
    loadModules(),
    supabase
      .from("grading_scales")
      .select("id, name, is_default, scale_rules")
      .order("is_default", { ascending: false })
      .order("name")
      .limit(20),
  ]);

  const hasError = Boolean(yearsErr || semErr || deptErr || modErr || scaleErr);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Academic Management</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.isDepartmentScoped
              ? "Manage credit-weighted academic modules for your assigned department."
              : "Configure academic years, semesters, departments, and credit-weighted modules."}
          </p>
        </div>
        {ctx.isDepartmentScoped && ctx.assignedDepartment && (
          <Badge variant="secondary" className="shrink-0">
            Scoped to: {ctx.assignedDepartment.code} — {ctx.assignedDepartment.name}
          </Badge>
        )}
      </div>

      {missingDeptAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          before creating or managing department modules.
        </div>
      )}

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
        gradingScales={gradingScales ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
