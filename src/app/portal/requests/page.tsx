import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalRequestsClient } from "@/components/portal/requests-client";

export default async function PortalRequestsPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const { data: requests } = ctx.studentId
    ? await supabase
        .from("student_requests")
        .select("*")
        .eq("student_id", ctx.studentId)
        .order("created_at", { ascending: false })
    : { data: [] };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Requests</h1>
        <p className="text-sm text-muted-foreground">
          Submit official requests to batch representatives and track resolution status.
        </p>
      </div>
      <PortalRequestsClient studentId={ctx.studentId} requests={requests ?? []} />
    </div>
  );
}
