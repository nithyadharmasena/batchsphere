"use client";

import * as React from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function NotificationsSender({ recipientIds }: { recipientIds: string[] }) {
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [type, setType] = React.useState("info");
  const [sending, setSending] = React.useState(false);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recipientIds.length === 0) {
      return toast.error("No registered user profiles to notify.");
    }
    setSending(true);
    try {
      const supabase = createClient();
      const rows = recipientIds.map((id) => ({
        recipient_id: id,
        title: title.trim(),
        body: body.trim(),
        type,
        link_url: "/portal/notifications",
      }));
      const { error } = await supabase.from("notifications").insert(rows);
      if (error) return toast.error(error.message);
      toast.success(`Notification sent to ${rows.length} users`);
      setTitle("");
      setBody("");
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Broadcast Notification</CardTitle>
        <CardDescription>
          Deliver an in-app notification to all {recipientIds.length} active batch accounts.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleBroadcast} className="space-y-3">
          <Input
            required
            placeholder="Notification Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            required
            placeholder="Notification message..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex items-center gap-3">
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="info">Info</option>
              <option value="academic">Academic</option>
              <option value="event">Event</option>
              <option value="urgent">Urgent</option>
            </select>
            <Button type="submit" disabled={sending}>
              <Send className="h-3.5 w-3.5" /> {sending ? "Sending..." : "Send Broadcast"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
