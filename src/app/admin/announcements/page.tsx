import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { AnnouncementsManager } from "@/components/admin/announcements-manager";

export default async function AdminAnnouncementsPage() {
  const ctx = await requirePermission("announcements.manage");
  const scope = getDepartmentScope(ctx);
  const supabase = await createClient();

  let announcementsQuery = supabase
    .from("announcements")
    .select("*")
    .order("is_pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(100);

  if (scope.scoped && scope.departmentId) {
    announcementsQuery = announcementsQuery.eq("target_department_id", scope.departmentId);
  }

  const [{ data: announcements, error: annErr }, { data: departments, error: deptErr }] =
    await Promise.all([
      scope.missingAssignment
        ? Promise.resolve({ data: [], error: null })
        : announcementsQuery,
      supabase.from("departments").select("id, code, name").order("code"),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
        <p className="text-sm text-muted-foreground">
          Publish pinned, urgent, or department-targeted notices to the batch.
        </p>
      </div>
      {scope.missingAssignment && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before publishing or managing announcements.
        </div>
      )}
      {(annErr || deptErr) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load announcements right now. Please refresh to try again.
        </div>
      )}
      <AnnouncementsManager
        userId={ctx.userId}
        initialItems={announcements ?? []}
        departments={departments ?? []}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
