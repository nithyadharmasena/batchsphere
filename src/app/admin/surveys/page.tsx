import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { SurveysAdminManager } from "@/components/admin/surveys-admin";

export default async function AdminSurveysPage() {
  const ctx = await requirePermission("surveys.manage");
  const supabase = await createClient();

  const { data: surveys } = await supabase
    .from("surveys")
    .select("*, survey_questions(*), survey_responses(id)")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">
          Create batch polls, manage active surveys, and monitor response counts.
        </p>
      </div>
      <SurveysAdminManager userId={ctx.userId} surveys={surveys ?? []} />
    </div>
  );
}
