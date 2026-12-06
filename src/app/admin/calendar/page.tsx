import { createClient } from "@/lib/supabase/server";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { getSystemSettings } from "@/lib/settings";
import {
  aggregateCoordinationCalendarItems,
  extractEligibleRepresentatives,
  type DocumentAttachmentOption,
  type RawUserRoleRow,
  type RepresentativeOption,
} from "@/lib/calendar/aggregator";
import { CoordinationCalendarClient } from "@/components/admin/coordination-calendar";

export const dynamic = "force-dynamic";

export default async function AdminCoordinationCalendarPage() {
  const ctx = await requirePermission("admin.access");
  const canManageEvents = hasPermission(ctx, "events.manage");
  const canSendNotifications = hasPermission(ctx, "notifications.send");

  const supabase = await createClient();

  const [
    settings,
    { data: events },
    { data: surveys },
    { data: announcements },
    { data: userRoles },
    { data: documents },
  ] = await Promise.all([
    getSystemSettings().catch(() => null),
    supabase
      .from("events")
      .select(
        "id, title, description, event_type, location, meeting_url, start_time, end_time, status, responsible_rep_id, attachment_document_id"
      )
      .order("start_time", { ascending: true }),
    supabase
      .from("surveys")
      .select("id, title, description, status, closes_at")
      .not("closes_at", "is", null)
      .order("closes_at", { ascending: true }),
    supabase
      .from("announcements")
      .select("id, title, content, category, priority, expires_at")
      .not("expires_at", "is", null)
      .order("expires_at", { ascending: true }),
    supabase
      .from("user_roles")
      .select(
        "profile:profiles!user_roles_profile_id_fkey(id, full_name, email), role:roles(slug, name, role_permissions(permission:permissions(key)))"
      ),
    supabase
      .from("documents")
      .select("id, title, file_name, category")
      .order("created_at", { ascending: false }),
  ]);

  const timeZone = settings?.system_preferences.timezone || "Asia/Colombo";

  const representatives = extractEligibleRepresentatives(
    (userRoles ?? []) as unknown as RawUserRoleRow[]
  );
  const repById = new Map<string, RepresentativeOption>(
    representatives.map((rep) => [rep.id, rep])
  );

  const docById = new Map<string, DocumentAttachmentOption>();
  const documentOptions: DocumentAttachmentOption[] = [];
  for (const d of documents ?? []) {
    const opt: DocumentAttachmentOption = {
      id: d.id,
      title: d.title,
      fileName: d.file_name,
      category: d.category,
    };
    docById.set(d.id, opt);
    documentOptions.push(opt);
  }

  const items = aggregateCoordinationCalendarItems({
    events: events ?? [],
    surveys: surveys ?? [],
    announcements: announcements ?? [],
    repById,
    docById,
    timeZone,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coordination Calendar</h1>
        <p className="text-sm text-muted-foreground">
          Central schedule of batch events, meetings, survey closings, and coordination deadlines (
          {timeZone}).
        </p>
      </div>

      <CoordinationCalendarClient
        userId={ctx.userId}
        timeZone={timeZone}
        canManageEvents={canManageEvents}
        canSendNotifications={canSendNotifications}
        items={items}
        representatives={representatives}
        documents={documentOptions}
      />
    </div>
  );
}
