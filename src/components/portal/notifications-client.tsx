"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalNotificationsClient({
  authSource = "supabase",
  notifications,
}: {
  authSource?: "supabase" | "student_session";
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    type: string;
    is_read: boolean;
    created_at: string;
  }>;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);

  const unreadIds = React.useMemo(
    () => notifications.filter((n) => !n.is_read).map((n) => n.id),
    [notifications]
  );

  const markRead = async (id: string) => {
    if (busyId || markingAll) return;
    setBusyId(id);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mark_notification_read", notificationId: id }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(payload?.error ?? "Could not mark notification as read.");
          return;
        }
        toast.success("Marked as read");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", id);
      if (error) {
        toast.error(error.message || "Could not mark notification as read.");
        return;
      }
      toast.success("Marked as read");
      router.refresh();
    } catch {
      toast.error("Network error while updating notification.");
    } finally {
      setBusyId(null);
    }
  };

  const markAllRead = async () => {
    if (unreadIds.length === 0 || markingAll || busyId) return;
    setMarkingAll(true);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/portal/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mark_all_notifications_read",
            notificationIds: unreadIds,
          }),
        });
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          toast.error(payload?.error ?? "Could not mark notifications as read.");
          return;
        }
        toast.success("All notifications marked as read");
        router.refresh();
        return;
      }

      const supabase = createClient();
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .in("id", unreadIds);
      if (error) {
        toast.error(error.message || "Could not mark notifications as read.");
        return;
      }
      toast.success("All notifications marked as read");
      router.refresh();
    } catch {
      toast.error("Network error while updating notifications.");
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="space-y-3">
      {unreadIds.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-border/75 bg-card/70 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            {unreadIds.length} unread notification{unreadIds.length === 1 ? "" : "s"}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={markingAll || busyId !== null}
            onClick={() => void markAllRead()}
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {markingAll ? "Updating..." : "Mark all read"}
          </Button>
        </div>
      )}

      {notifications.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Bell className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">You&apos;re all caught up!</p>
            <p className="mt-1 text-xs text-muted-foreground">No notifications right now.</p>
          </CardContent>
        </Card>
      ) : (
        notifications.map((n) => (
          <Card
            key={n.id}
            className={n.is_read ? "opacity-75" : "glass-surface border-aurora-violet/40"}
          >
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{n.title}</p>
                  <Badge variant="outline" className="capitalize">
                    {n.type}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(n.created_at)}</p>
              </div>
              {!n.is_read && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="shrink-0 self-start"
                  disabled={busyId === n.id || markingAll}
                  onClick={() => void markRead(n.id)}
                >
                  {busyId === n.id ? "Saving..." : "Mark read"}
                </Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
