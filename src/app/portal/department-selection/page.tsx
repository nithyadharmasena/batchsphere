import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalDeptSelectionClient } from "@/components/portal/dept-selection-client";

export default async function PortalDepartmentSelectionPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const [{ data: cycles }, { data: departments }, { data: allocation }] = await Promise.all([
    supabase
      .from("department_selection_cycles")
      .select("*")
      .neq("status", "draft")
      .order("created_at", { ascending: false }),
    supabase.from("departments").select("*").eq("is_active", true).order("code"),
    ctx.studentId
      ? supabase
          .from("department_allocations")
          .select("*, department:departments(code, name)")
          .eq("student_id", ctx.studentId)
          .eq("status", "published")
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Department Selection</h1>
        <p className="text-sm text-muted-foreground">
          Submit your ranked department preferences before the cycle deadline.
        </p>
      </div>
      <PortalDeptSelectionClient
        studentId={ctx.studentId}
        cycles={cycles ?? []}
        departments={departments ?? []}
        publishedAllocation={allocation}
      />
    </div>
  );
}
