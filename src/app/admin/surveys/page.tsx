import { createClient } from "@/lib/supabase/server";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { SurveysAdminManager } from "@/components/admin/surveys-admin";
import type { RoleSlug } from "@/types/database";

export default async function AdminSurveysPage() {
  const ctx = await requirePermission("surveys.manage");
  const isBatchOwner = ctx.roles.includes("batch_owner");
  const canViewResponses = isBatchOwner || hasPermission(ctx, "surveys.responses.view");
  const supabase = await createClient();

  const [{ data: surveys }, { data: roles }] = await Promise.all([
    supabase
      .from("surveys")
      .select("*, survey_questions(*), survey_responses(id)")
      .order("created_at", { ascending: false }),
    supabase
      .from("roles")
      .select("slug, name")
      .order("hierarchy_level", { ascending: true }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">
          Create batch polls, manage survey status and response editing rules, and monitor responses.
        </p>
      </div>
      <SurveysAdminManager
        userId={ctx.userId}
        isBatchOwner={isBatchOwner}
        canViewResponses={canViewResponses}
        surveys={surveys ?? []}
        roles={(roles ?? []) as Array<{ slug: RoleSlug; name: string }>}
      />
    </div>
  );
}
