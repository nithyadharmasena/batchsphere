import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { AnnouncementsManager } from "@/components/admin/announcements-manager";

export default async function AdminAnnouncementsPage() {
  const ctx = await requirePermission("announcements.manage");
  const supabase = await createClient();

  const [{ data: announcements }, { data: departments }] = await Promise.all([
    supabase
      .from("announcements")
      .select("*")
      .order("is_pinned", { ascending: false })
      .order("published_at", { ascending: false }),
    supabase.from("departments").select("id, code, name").order("code"),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
        <p className="text-sm text-muted-foreground">
          Publish pinned, urgent, or department-targeted notices to the batch.
        </p>
      </div>
      <AnnouncementsManager
        userId={ctx.userId}
        initialItems={announcements ?? []}
        departments={departments ?? []}
      />
    </div>
  );
}
