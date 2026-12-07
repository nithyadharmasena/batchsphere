"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Megaphone, Pin, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTime } from "@/lib/utils";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import type { ContentVisibilityStatus } from "@/types/database";

interface Announcement {
  id: string;
  title: string;
  content: string;
  category: string;
  priority: string;
  is_pinned: boolean;
  visibility_status?: ContentVisibilityStatus;
  target_department_id?: string | null;
  published_at: string;
}

const ALL_DEPARTMENTS_SENTINEL = "__all__";

const VISIBILITY_OPTIONS: Array<{ value: ContentVisibilityStatus; label: string }> = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "hidden", label: "Hidden" },
  { value: "archived", label: "Archived" },
];

function visibilityBadgeVariant(status: ContentVisibilityStatus) {
  switch (status) {
    case "published":
      return "success" as const;
    case "hidden":
      return "warning" as const;
    case "archived":
      return "outline" as const;
    case "draft":
    default:
      return "secondary" as const;
  }
}

export function AnnouncementsManager({
  initialItems,
  departments,
  isDepartmentScoped = false,
  assignedDepartment = null,
}: {
  userId: string;
  initialItems: Announcement[];
  departments: Array<{ id: string; code: string; name: string }>;
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}) {
  const router = useRouter();
  const assignedDepartmentId = assignedDepartment?.id ?? null;
  const scopeMissing = isDepartmentScoped && !assignedDepartmentId;
  const [title, setTitle] = React.useState("");
  const [content, setContent] = React.useState("");
  const [priority, setPriority] = React.useState("normal");
  const [visibilityStatus, setVisibilityStatus] =
    React.useState<ContentVisibilityStatus>("published");
  const [deptId, setDeptId] = React.useState(assignedDepartmentId ?? "");
  const [isPinned, setIsPinned] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isDepartmentScoped) {
      setDeptId(assignedDepartmentId ?? "");
    }
  }, [isDepartmentScoped, assignedDepartmentId]);

  const deptById = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || scopeMissing) return;
    setSubmitting(true);
    try {
      const effectiveDeptId = isDepartmentScoped ? assignedDepartmentId : deptId || null;
      const res = await fetch("/api/admin/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          priority,
          is_pinned: isPinned,
          visibility_status: visibilityStatus,
          target_department_id: effectiveDeptId,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to publish announcement");
        return;
      }
      toast.success(
        visibilityStatus === "published" ? "Announcement published" : "Announcement saved"
      );
      triggerSuccessFeedback({
        title: visibilityStatus === "published" ? "Announcement Published" : "Announcement Saved",
        description: title.trim(),
      });
      setTitle("");
      setContent("");
      setPriority("normal");
      setVisibilityStatus("published");
      setDeptId(isDepartmentScoped ? assignedDepartmentId ?? "" : "");
      setIsPinned(false);
      router.refresh();
    } catch {
      toast.error("Network error while publishing announcement");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatch = async (
    id: string,
    patch: {
      visibility_status?: ContentVisibilityStatus;
      target_department_id?: string | null;
    }
  ) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to update announcement");
        return;
      }
      toast.success("Announcement visibility updated");
      triggerSuccessFeedback({
        title: "Announcement Updated",
        description: "Visibility and targeting settings saved.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating announcement");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to delete announcement");
        return;
      }
      toast.success("Announcement removed");
      triggerSuccessFeedback({
        title: "Announcement Removed",
        description: "The announcement was deleted.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while deleting announcement");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="border-b border-border/60 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-aurora-violet/25 bg-aurora-violet/15 text-aurora-violet">
              <Megaphone className="h-4 w-4" />
            </div>
            <CardTitle className="text-base">Publish Announcement</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <Input
              required
              aria-label="Announcement Title"
              placeholder="Announcement Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              required
              aria-label="Announcement Details"
              placeholder="Write the full announcement details..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full space-y-1.5 sm:w-[165px]">
                <label
                  htmlFor="announcement-priority"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Priority
                </label>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger id="announcement-priority">
                    <SelectValue placeholder="Select priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal Priority</SelectItem>
                    <SelectItem value="important">Important</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full space-y-1.5 sm:w-[165px]">
                <label
                  htmlFor="announcement-visibility"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Visibility
                </label>
                <Select
                  value={visibilityStatus}
                  onValueChange={(value) =>
                    setVisibilityStatus(value as ContentVisibilityStatus)
                  }
                >
                  <SelectTrigger id="announcement-visibility">
                    <SelectValue placeholder="Visibility" />
                  </SelectTrigger>
                  <SelectContent>
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full space-y-1.5 sm:w-[230px]">
                <label
                  htmlFor="announcement-department"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Target Audience
                </label>
                {isDepartmentScoped ? (
                  <div
                    id="announcement-department"
                    className="flex h-9 items-center rounded-md border border-border/70 bg-muted/40 px-3 text-xs font-medium text-foreground"
                  >
                    Scoped to:{" "}
                    {assignedDepartment
                      ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                      : "Unassigned Department"}
                  </div>
                ) : (
                  <Select
                    value={deptId || ALL_DEPARTMENTS_SENTINEL}
                    onValueChange={(value) =>
                      setDeptId(value === ALL_DEPARTMENTS_SENTINEL ? "" : value)
                    }
                  >
                    <SelectTrigger id="announcement-department">
                      <SelectValue placeholder="Entire Batch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_DEPARTMENTS_SENTINEL}>Entire Batch</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <label
                htmlFor="announcement-pin"
                className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input/90 bg-background/85 px-3 text-sm text-foreground transition-colors hover:border-border"
              >
                <input
                  id="announcement-pin"
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary aurora-ring"
                />
                <span>Pin to top</span>
              </label>

              <Button type="submit" className="sm:ml-auto" disabled={submitting || scopeMissing}>
                <Plus className="h-3.5 w-3.5" /> {submitting ? "Publishing..." : "Publish"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {initialItems.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 py-10 text-center">
              <Megaphone className="mb-2.5 h-6 w-6 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">No announcements published yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Publish a notice above to share updates across the batch or a specific department.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {initialItems.map((item) => {
            const currentVisibility: ContentVisibilityStatus =
              item.visibility_status ?? "published";
            const targetDept = item.target_department_id
              ? deptById.get(item.target_department_id)
              : null;

            return (
              <Card key={item.id} className="transition-colors hover:border-aurora-violet/35">
                <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.is_pinned && (
                        <Pin
                          aria-label="Pinned announcement"
                          className="h-3.5 w-3.5 shrink-0 text-aurora-violet dark:text-aurora-cyan"
                        />
                      )}
                      <CardTitle className="text-base">{item.title}</CardTitle>
                      <Badge
                        variant={
                          item.priority === "urgent"
                            ? "destructive"
                            : item.priority === "important"
                              ? "warning"
                              : "secondary"
                        }
                        className="capitalize"
                      >
                        {item.priority}
                      </Badge>
                      <Badge
                        variant={visibilityBadgeVariant(currentVisibility)}
                        className="capitalize"
                      >
                        {currentVisibility}
                      </Badge>
                      <Badge variant="outline">
                        {targetDept ? targetDept.code : "All Departments"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(item.published_at)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${item.title}`}
                    disabled={busyId === item.id}
                    onClick={() => void handleDelete(item.id)}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                    {item.content}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
                    <div className="w-full sm:w-40">
                      <Select
                        value={currentVisibility}
                        disabled={busyId === item.id}
                        onValueChange={(value) =>
                          void handlePatch(item.id, {
                            visibility_status: value as ContentVisibilityStatus,
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Visibility for ${item.title}`}
                          className="h-8 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {VISIBILITY_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {isDepartmentScoped ? (
                      <Badge variant="outline" className="h-8 px-2.5 text-xs">
                        Scoped to:{" "}
                        {assignedDepartment
                          ? `${assignedDepartment.code} — ${assignedDepartment.name}`
                          : "Unassigned"}
                      </Badge>
                    ) : (
                      <div className="w-full sm:w-52">
                        <Select
                          value={item.target_department_id || ALL_DEPARTMENTS_SENTINEL}
                          disabled={busyId === item.id}
                          onValueChange={(value) =>
                            void handlePatch(item.id, {
                              target_department_id:
                                value === ALL_DEPARTMENTS_SENTINEL ? null : value,
                            })
                          }
                        >
                          <SelectTrigger
                            aria-label={`Target department for ${item.title}`}
                            className="h-8 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={ALL_DEPARTMENTS_SENTINEL}>
                              All Departments
                            </SelectItem>
                            {departments.map((d) => (
                              <SelectItem key={d.id} value={d.id}>
                                {d.code} — {d.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
