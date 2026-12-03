import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalSurveysClient } from "@/components/portal/surveys-client";

export default async function PortalSurveysPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const { data: surveys } = await supabase
    .from("surveys")
    .select("*, survey_questions(*)")
    .eq("status", "active")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Surveys & Polls</h1>
        <p className="text-sm text-muted-foreground">Vote on active batch polls and feedback forms.</p>
      </div>
      <PortalSurveysClient userId={ctx.userId} surveys={surveys ?? []} />
    </div>
  );
}
