import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { RequestsAdminManager } from "@/components/admin/requests-admin";

export default async function AdminRequestsPage() {
  const ctx = await requirePermission("requests.manage");
  const supabase = await createClient();

  const { data: requests } = await supabase
    .from("student_requests")
    .select("*, student:students(registration_number, full_name)")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Requests</h1>
        <p className="text-sm text-muted-foreground">
          Review and resolve transcript, verification, leave, and general student requests.
        </p>
      </div>
      <RequestsAdminManager userId={ctx.userId} requests={requests ?? []} />
    </div>
  );
}
