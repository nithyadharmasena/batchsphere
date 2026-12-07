import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { RequestsAdminManager } from "@/components/admin/requests-admin";

export default async function AdminRequestsPage() {
  const ctx = await requirePermission("requests.manage");
  const supabase = await createClient();

  const { data: requests, error } = await supabase
    .from("student_requests")
    .select("*, student:students(registration_number, full_name)")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Requests</h1>
        <p className="text-sm text-muted-foreground">
          Review and resolve transcript, verification, leave, and general student requests.
        </p>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load student requests right now. Please refresh to try again.
        </div>
      )}
      <RequestsAdminManager userId={ctx.userId} requests={requests ?? []} />
    </div>
  );
}
