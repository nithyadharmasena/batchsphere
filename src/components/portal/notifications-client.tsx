"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

export function PortalNotificationsClient({
  notifications,
}: {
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

  const markRead = async (id: string) => {
    const supabase = createClient();
    await supabase
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("id", id);
    router.refresh();
  };

  return (
    <div className="space-y-3">
      {notifications.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            You&apos;re all caught up! No notifications.
          </CardContent>
        </Card>
      ) : (
        notifications.map((n) => (
          <Card key={n.id} className={n.is_read ? "opacity-75" : "border-primary/40"}>
            <CardContent className="flex items-start justify-between gap-4 p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{n.title}</p>
                  <Badge variant="outline">{n.type}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(n.created_at)}</p>
              </div>
              {!n.is_read && (
                <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                  Mark read
                </Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
