import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { DeptSelectionManager } from "@/components/admin/dept-selection-manager";

export default async function AdminDepartmentSelectionPage() {
  await requirePermission("department_selection.manage");
  const supabase = await createClient();

  const [{ data: cycles, error: cyclesErr }, { data: allocations, error: allocErr }] =
    await Promise.all([
      supabase
        .from("department_selection_cycles")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("department_allocations")
        .select("*, student:students(registration_number, full_name), department:departments(code, name)")
        .order("gpa_at_allocation", { ascending: false })
        .limit(200),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Department Selection</h1>
        <p className="text-sm text-muted-foreground">
          Run GPA-ranked allocation simulations, review draft outcomes, approve, and publish.
        </p>
      </div>

      {(cyclesErr || allocErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load department selection cycles right now. Please refresh to try again.
        </div>
      )}

      <DeptSelectionManager cycles={cycles ?? []} allocations={allocations ?? []} />
    </div>
  );
}
