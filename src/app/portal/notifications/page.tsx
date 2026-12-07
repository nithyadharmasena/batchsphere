import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalNotificationsClient } from "@/components/portal/notifications-client";

export default async function PortalNotificationsPage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const { data: notifications, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("recipient_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Stay up to date with batch alerts and updates.</p>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load notifications right now. Please refresh to try again.
        </div>
      )}
      <PortalNotificationsClient notifications={notifications ?? []} />
    </div>
  );
}
