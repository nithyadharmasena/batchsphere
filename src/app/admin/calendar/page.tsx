import { createClient } from "@/lib/supabase/server";
import { hasPermission, requirePermission } from "@/lib/auth/permissions";
import { getSystemSettings } from "@/lib/settings";
import {
  canSyncGoogleHolidays,
  GOOGLE_SRI_LANKA_CALENDAR_ID,
} from "@/lib/calendar/google-holidays";
import { mergeHolidaysWithBuiltIn } from "@/lib/calendar/sri-lanka-holidays";
import type {
  GoogleCalendarHoliday,
  GoogleCalendarSyncState,
  PublicHoliday,
} from "@/types/database";
import {
  aggregateCoordinationCalendarItems,
  extractEligibleRepresentatives,
  type DepartmentOption,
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
  const unassignedDeptRep = ctx.isDepartmentScoped && !ctx.assignedDepartmentId;

  const supabase = await createClient();

  const eventsQuery = supabase
    .from("events")
    .select(
      "id, title, description, event_type, location, meeting_url, start_time, end_time, all_day, status, visibility_status, target_department_id, responsible_rep_id, attachment_document_id"
    )
    .order("start_time", { ascending: true })
    .limit(500);

  const surveysQuery = supabase
    .from("surveys")
    .select("id, title, description, status, closes_at, target_department_id")
    .not("closes_at", "is", null)
    .order("closes_at", { ascending: true })
    .limit(200);

  const announcementsQuery = supabase
    .from("announcements")
    .select("id, title, content, category, priority, expires_at, target_department_id")
    .not("expires_at", "is", null)
    .order("expires_at", { ascending: true })
    .limit(200);

  const tasksQuery = supabase
    .from("tasks")
    .select("id, title, description, priority, due_date, visibility_status, target_department_id")
    .not("due_date", "is", null)
    .order("due_date", { ascending: true })
    .limit(200);

  const documentsQuery = supabase
    .from("documents")
    .select("id, title, file_name, category")
    .order("created_at", { ascending: false })
    .limit(200);

  const holidaysQuery = supabase
    .from("public_holidays")
    .select("*")
    .order("holiday_date", { ascending: true });

  const googleHolidaysQuery = supabase
    .from("google_calendar_holidays")
    .select(
      "id, source_calendar_id, external_event_id, title, start_date, end_date, description, status, category, original_event_metadata, last_synced_at, created_at, updated_at"
    )
    .eq("source_calendar_id", GOOGLE_SRI_LANKA_CALENDAR_ID)
    .eq("status", "confirmed")
    .order("start_date", { ascending: true });

  const googleHolidaySyncStateQuery = supabase
    .from("google_calendar_sync_state")
    .select(
      "source_calendar_id, last_successful_sync_at, imported_count, updated_count, unchanged_count, cancelled_count, updated_at"
    )
    .eq("source_calendar_id", GOOGLE_SRI_LANKA_CALENDAR_ID)
    .maybeSingle();

  if (ctx.isDepartmentScoped && ctx.assignedDepartmentId) {
    const deptId = ctx.assignedDepartmentId;
    eventsQuery.or(
      `target_department_id.eq.${deptId},and(target_department_id.is.null,visibility_status.eq.published)`
    );
    surveysQuery.or(
      `target_department_id.eq.${deptId},and(target_department_id.is.null,status.neq.draft)`
    );
    announcementsQuery.or(
      `target_department_id.eq.${deptId},and(target_department_id.is.null,visibility_status.eq.published)`
    );
    tasksQuery.or(
      `target_department_id.eq.${deptId},and(target_department_id.is.null,visibility_status.eq.published)`
    );
    documentsQuery.or(`department_id.eq.${deptId},department_id.is.null`);
  }

  const [
    settings,
    { data: departments, error: deptsErr },
    eventsRes,
    surveysRes,
    announcementsRes,
    tasksRes,
    { data: userRoles, error: rolesErr },
    documentsRes,
    holidaysRes,
    googleHolidaysRes,
    googleHolidaySyncStateRes,
  ] = await Promise.all([
    getSystemSettings().catch(() => null),
    supabase
      .from("departments")
      .select("id, code, name")
      .eq("is_active", true)
      .order("code", { ascending: true }),
    unassignedDeptRep
      ? Promise.resolve({ data: [], error: null })
      : eventsQuery,
    unassignedDeptRep
      ? Promise.resolve({ data: [], error: null })
      : surveysQuery,
    unassignedDeptRep
      ? Promise.resolve({ data: [], error: null })
      : announcementsQuery,
    unassignedDeptRep
      ? Promise.resolve({ data: [], error: null })
      : tasksQuery,
    supabase
      .from("user_roles")
      .select(
        "profile:profiles!user_roles_profile_id_fkey(id, full_name, email), role:roles(slug, name, role_permissions(permission:permissions(key)))"
      )
      .limit(500),
    unassignedDeptRep
      ? Promise.resolve({ data: [], error: null })
      : documentsQuery,
    holidaysQuery,
    googleHolidaysQuery,
    googleHolidaySyncStateQuery,
  ]);

  const holidays = mergeHolidaysWithBuiltIn(
    (holidaysRes.error ? [] : holidaysRes.data ?? []) as PublicHoliday[],
    undefined,
    { onlyEnabled: false }
  );

  const timeZone = settings?.system_preferences.timezone || "Asia/Colombo";
  const hasError = Boolean(
    eventsRes.error ||
      surveysRes.error ||
      announcementsRes.error ||
      tasksRes.error ||
      rolesErr ||
      documentsRes.error ||
      deptsErr ||
      googleHolidaysRes.error ||
      googleHolidaySyncStateRes.error
  );

  const representatives = extractEligibleRepresentatives(
    (userRoles ?? []) as unknown as RawUserRoleRow[]
  );
  const repById = new Map<string, RepresentativeOption>(
    representatives.map((rep) => [rep.id, rep])
  );

  const departmentOptions: DepartmentOption[] = (departments ?? []).map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
  }));
  const deptById = new Map<string, DepartmentOption>(
    departmentOptions.map((d) => [d.id, d])
  );

  const docById = new Map<string, DocumentAttachmentOption>();
  const documentOptions: DocumentAttachmentOption[] = [];
  for (const d of documentsRes.data ?? []) {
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
    events: eventsRes.data ?? [],
    surveys: surveysRes.data ?? [],
    announcements: announcementsRes.data ?? [],
    tasks: tasksRes.data ?? [],
    repById,
    docById,
    deptById,
    timeZone,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coordination Calendar</h1>
        <p className="text-sm text-muted-foreground">
          Central schedule of batch events, meetings, tasks, survey closings, and coordination
          deadlines ({timeZone}).
        </p>
      </div>

      {unassignedDeptRep && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          No department is assigned to your Department Representative account. Contact a Super Admin
          to assign your department before managing department events.
        </div>
      )}

      {hasError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Some calendar items could not be loaded right now. Please refresh to try again.
        </div>
      )}

      <CoordinationCalendarClient
        userId={ctx.userId}
        timeZone={timeZone}
        canManageEvents={canManageEvents && !unassignedDeptRep}
        canSendNotifications={canSendNotifications && !unassignedDeptRep}
        items={items}
        holidays={holidays}
        googleHolidays={(googleHolidaysRes.data ?? []) as GoogleCalendarHoliday[]}
        canSyncGoogleHolidays={canSyncGoogleHolidays(ctx.roles)}
        lastGoogleHolidaySyncAt={
          (googleHolidaySyncStateRes.data as GoogleCalendarSyncState | null)
            ?.last_successful_sync_at ?? null
        }
        representatives={representatives}
        documents={documentOptions}
        departments={departmentOptions}
        isDepartmentScoped={ctx.isDepartmentScoped}
        assignedDepartment={ctx.assignedDepartment}
      />
    </div>
  );
}
