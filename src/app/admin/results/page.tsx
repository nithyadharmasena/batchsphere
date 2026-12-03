import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { ResultsManager } from "@/components/admin/results-manager";

export default async function AdminResultsPage() {
  await requirePermission("results.manage");
  const supabase = await createClient();

  const [{ data: students }, { data: modules }, { data: semesters }, { data: results }, { data: scales }] =
    await Promise.all([
      supabase.from("students").select("id, registration_number, full_name").order("registration_number"),
      supabase.from("modules").select("id, code, title, credits").order("code"),
      supabase.from("semesters").select("id, name").order("semester_number"),
      supabase
        .from("results")
        .select("*, student:students(registration_number, full_name), module:modules(code, title)")
        .order("updated_at", { ascending: false })
        .limit(100),
      supabase.from("grading_scales").select("*").eq("is_default", true).maybeSingle(),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">GPA & Results Management</h1>
        <p className="text-sm text-muted-foreground">
          Enter module results, validate against configurable grading rules, and control publication.
        </p>
      </div>

      <ResultsManager
        students={students ?? []}
        modules={modules ?? []}
        semesters={semesters ?? []}
        initialResults={results ?? []}
        gradingScale={scales?.scale_rules ?? undefined}
      />
    </div>
  );
}
