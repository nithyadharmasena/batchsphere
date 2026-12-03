import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { NotificationsSender } from "@/components/admin/notifications-sender";

export default async function AdminNotificationsPage() {
  await requirePermission("notifications.send");
  const supabase = await createClient();

  const { data: profiles } = await supabase.from("profiles").select("id");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          Send batch-wide alerts and reminders directly to student portals.
        </p>
      </div>
      <NotificationsSender recipientIds={(profiles ?? []).map((p) => p.id)} />
    </div>
  );
}
