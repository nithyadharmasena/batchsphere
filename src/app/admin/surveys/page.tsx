import { createClient } from "@/lib/supabase/server";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { SurveysAdminManager } from "@/components/admin/surveys-admin";
import type { RoleSlug } from "@/types/database";

export default async function AdminSurveysPage() {
  const ctx = await requirePermission("surveys.manage");
  const scope = getDepartmentScope(ctx);
  const isBatchOwner = ctx.roles.includes("batch_owner");
  const canViewResponses = isBatchOwner || hasPermission(ctx, "surveys.responses.view");
  const supabase = await createClient();

  let surveysQuery = supabase
    .from("surveys")
    .select("*, survey_questions(*), survey_responses(id)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (scope.scoped && scope.departmentId) {
    surveysQuery = surveysQuery.eq("target_department_id", scope.departmentId);
  }

  const [
    { data: surveys, error: surveysErr },
    { data: roles, error: rolesErr },
    { data: departments, error: deptErr },
  ] = await Promise.all([
    scope.missingAssignment ? Promise.resolve({ data: [], error: null }) : surveysQuery,
    supabase
      .from("roles")
      .select("slug, name")
      .order("hierarchy_level", { ascending: true }),
    supabase.from("departments").select("id, code, name").order("code"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">
          Create batch polls, manage survey status and response editing rules, and monitor responses.
        </p>
      </div>
      {scope.missingAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before managing surveys.
        </div>
      )}
      {(surveysErr || rolesErr || deptErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load surveys right now. Please refresh to try again.
        </div>
      )}
      <SurveysAdminManager
        userId={ctx.userId}
        isBatchOwner={isBatchOwner}
        canViewResponses={canViewResponses}
        surveys={surveys ?? []}
        roles={(roles ?? []) as Array<{ slug: RoleSlug; name: string }>}
        departments={departments ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
