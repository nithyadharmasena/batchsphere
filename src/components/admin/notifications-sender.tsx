"use client";

import * as React from "react";
import { toast } from "sonner";
import { Bell, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function NotificationsSender({
  recipientCount,
  recipientIds,
}: {
  recipientCount?: number;
  recipientIds?: string[];
}) {
  const effectiveCount = recipientCount ?? recipientIds?.length ?? 0;
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [type, setType] = React.useState("info");
  const [sending, setSending] = React.useState(false);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (effectiveCount === 0) {
      return toast.error("No registered user profiles to notify.");
    }

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (!trimmedTitle || !trimmedBody) {
      return toast.error("Notification title and message are required.");
    }

    setSending(true);
    try {
      const res = await fetch("/api/admin/notifications/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          body: trimmedBody,
          type,
        }),
      });

      const result = (await res.json().catch(() => null)) as
        | { ok?: boolean; sentCount?: number; error?: string }
        | null;

      if (!res.ok || !result?.ok) {
        return toast.error(result?.error ?? "Failed to send broadcast notification.");
      }

      toast.success(`Notification sent to ${result.sentCount ?? effectiveCount} users`);
      setTitle("");
      setBody("");
      setType("info");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to send broadcast notification."
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border/60 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-text-cyan">
            <Bell className="h-4 w-4" />
          </div>
          <div>
            <CardTitle className="text-base">Broadcast Notification</CardTitle>
            <CardDescription className="text-xs">
              Deliver an in-app notification to all {effectiveCount} active batch accounts.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-5">
        <form onSubmit={handleBroadcast} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="notification-title"
              className="block text-xs font-medium text-muted-foreground"
            >
              Title
            </label>
            <Input
              id="notification-title"
              required
              maxLength={200}
              placeholder="Notification Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="notification-message"
              className="block text-xs font-medium text-muted-foreground"
            >
              Message
            </label>
            <Textarea
              id="notification-message"
              required
              maxLength={2000}
              placeholder="Notification message..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-1.5 sm:w-[190px]">
              <label
                htmlFor="notification-type"
                className="block text-xs font-medium text-muted-foreground"
              >
                Notification Type
              </label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id="notification-type">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="academic">Academic</SelectItem>
                  <SelectItem value="event">Event</SelectItem>
                  <SelectItem value="urgent">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button type="submit" disabled={sending} className="sm:ml-auto">
              <Send className="h-3.5 w-3.5" /> {sending ? "Sending..." : "Send Broadcast"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
