"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pin, Trash2, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

interface Announcement {
  id: string;
  title: string;
  content: string;
  category: string;
  priority: string;
  is_pinned: boolean;
  published_at: string;
}

export function AnnouncementsManager({
  userId,
  initialItems,
  departments,
}: {
  userId: string;
  initialItems: Announcement[];
  departments: Array<{ id: string; code: string; name: string }>;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [content, setContent] = React.useState("");
  const [priority, setPriority] = React.useState("normal");
  const [deptId, setDeptId] = React.useState("");
  const [isPinned, setIsPinned] = React.useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("announcements").insert({
      title: title.trim(),
      content: content.trim(),
      priority,
      is_pinned: isPinned,
      target_department_id: deptId || null,
      author_id: userId,
    });
    if (error) return toast.error(error.message);
    toast.success("Announcement published");
    setTitle("");
    setContent("");
    setIsPinned(false);
    router.refresh();
  };

  const handleDelete = async (id: string) => {
    const supabase = createClient();
    const { error } = await supabase.from("announcements").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Announcement removed");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Publish Announcement</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            <Input
              required
              placeholder="Announcement Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              required
              placeholder="Write the full announcement details..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="normal">Normal Priority</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
              <select
                value={deptId}
                onChange={(e) => setDeptId(e.target.value)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">Entire Batch</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                />
                Pin to top
              </label>
              <Button type="submit" className="ml-auto">
                <Plus className="h-3.5 w-3.5" /> Publish
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {initialItems.map((item) => (
          <Card key={item.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {item.is_pinned && <Pin className="h-3.5 w-3.5 text-primary" />}
                  <CardTitle className="text-base">{item.title}</CardTitle>
                  <Badge variant={item.priority === "urgent" ? "destructive" : "secondary"}>
                    {item.priority}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{formatDateTime(item.published_at)}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => handleDelete(item.id)}>
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </Button>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.content}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
