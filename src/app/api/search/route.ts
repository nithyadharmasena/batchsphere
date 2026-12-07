import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { escapeLikePattern } from "@/lib/auth/redirects";
import {
  buildStudentSessionActor,
  getPortalDirectoryEntries,
  getPortalModuleState,
  isDepartmentTargetMatch,
  isPortalContentVisible,
} from "@/lib/auth/portal-auth";
import { getStudentSession, type StudentSessionIdentity } from "@/lib/auth/student-session";
import { getPortalPolicy } from "@/lib/settings";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { GlobalSearchResult, PortalPolicySettings } from "@/types/database";

const ALLOWED_SEARCH_TYPES = new Set([
  "all",
  "student",
  "module",
  "announcement",
  "event",
  "task",
  "document",
]);

function isModuleSearchable(policy: PortalPolicySettings, key: Parameters<typeof getPortalModuleState>[1]): boolean {
  const state = getPortalModuleState(policy, key);
  return !state.isHidden && !state.isMaintenance;
}

async function runStudentSessionSearch(
  session: StudentSessionIdentity,
  portalPolicy: PortalPolicySettings,
  query: string,
  type: string
): Promise<GlobalSearchResult[]> {
  const admin = createAdminClient();
  const escaped = escapeLikePattern(query);
  const pattern = `%${escaped}%`;
  const results: GlobalSearchResult[] = [];
  const nowMs = Date.now();

  const syntheticActor = buildStudentSessionActor(session);

  const searchDirectory =
    (type === "all" || type === "student") && isModuleSearchable(portalPolicy, "directory");
  const searchModules =
    (type === "all" || type === "module") && isModuleSearchable(portalPolicy, "academics");
  const searchAnnouncements =
    (type === "all" || type === "announcement") &&
    isModuleSearchable(portalPolicy, "announcements") &&
    (session.verificationStatus === "verified" || portalPolicy.allow_unverified_announcements);
  const searchEvents =
    (type === "all" || type === "event") && isModuleSearchable(portalPolicy, "events");
  const searchTasks =
    (type === "all" || type === "task") && isModuleSearchable(portalPolicy, "tasks");
  const searchDocuments =
    (type === "all" || type === "document") && isModuleSearchable(portalPolicy, "documents");

  const [dirRes, modulesByCode, modulesByTitle, announcementsRes, eventsRes, tasksRes, docsRes] =
    await Promise.all([
      searchDirectory
        ? getPortalDirectoryEntries(syntheticActor, { query, page: 1, pageSize: 8 })
        : Promise.resolve(null),
      searchModules
        ? admin
            .from("modules")
            .select("id, code, title, credits, is_core, department_id")
            .ilike("code", pattern)
            .limit(8)
        : Promise.resolve({ data: [], error: null }),
      searchModules
        ? admin
            .from("modules")
            .select("id, code, title, credits, is_core, department_id")
            .ilike("title", pattern)
            .limit(8)
        : Promise.resolve({ data: [], error: null }),
      searchAnnouncements
        ? admin
            .from("announcements")
            .select(
              "id, title, content, priority, published_at, expires_at, visibility_status, target_department_id"
            )
            .ilike("title", pattern)
            .order("published_at", { ascending: false })
            .limit(12)
        : Promise.resolve({ data: [], error: null }),
      searchEvents
        ? admin
            .from("events")
            .select(
              "id, title, location, start_time, status, visibility_status, target_department_id"
            )
            .ilike("title", pattern)
            .order("start_time", { ascending: true })
            .limit(12)
        : Promise.resolve({ data: [], error: null }),
      searchTasks
        ? admin
            .from("tasks")
            .select("id, title, due_date, priority, visibility_status, target_department_id")
            .ilike("title", pattern)
            .order("due_date", { ascending: true })
            .limit(12)
        : Promise.resolve({ data: [], error: null }),
      searchDocuments
        ? admin
            .from("documents")
            .select("id, title, file_name, category, visibility, department_id")
            .ilike("title", pattern)
            .order("created_at", { ascending: false })
            .limit(12)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (dirRes) {
    for (const s of dirRes.entries) {
      results.push({
        entity_type: "student",
        entity_id: s.id,
        title: s.full_name,
        subtitle: s.email ? `${s.registration_number} · ${s.email}` : s.registration_number,
        badge: s.department_code ?? "Student",
        url_path: `/portal/directory?q=${encodeURIComponent(s.registration_number)}`,
        rank_score: 5,
      });
    }
  }

  const seenModules = new Set<string>();
  for (const m of [...(modulesByCode.data ?? []), ...(modulesByTitle.data ?? [])]) {
    if (seenModules.has(m.id)) continue;
    if (!isDepartmentTargetMatch(m.department_id, session.departmentId, false)) continue;
    seenModules.add(m.id);
    results.push({
      entity_type: "module",
      entity_id: m.id,
      title: `${m.code} — ${m.title}`,
      subtitle: `${m.credits} Credits`,
      badge: m.is_core ? "Core" : "Elective",
      url_path: "/portal/academics",
      rank_score: 4,
    });
  }

  for (const a of announcementsRes.data ?? []) {
    if (!isPortalContentVisible(a, syntheticActor, nowMs)) continue;
    results.push({
      entity_type: "announcement",
      entity_id: a.id,
      title: a.title,
      subtitle: a.content.slice(0, 80),
      badge: a.priority,
      url_path: "/portal/announcements",
      rank_score: 3.5,
    });
  }

  for (const e of eventsRes.data ?? []) {
    if (!isPortalContentVisible(e, syntheticActor, nowMs)) continue;
    results.push({
      entity_type: "event",
      entity_id: e.id,
      title: e.title,
      subtitle: e.location ?? "Online / TBA",
      badge: e.status,
      url_path: "/portal/events",
      rank_score: 3.2,
    });
  }

  for (const t of tasksRes.data ?? []) {
    if (!isPortalContentVisible(t, syntheticActor, nowMs)) continue;
    results.push({
      entity_type: "task",
      entity_id: t.id,
      title: t.title,
      subtitle: t.due_date ? `Due ${t.due_date.slice(0, 10)}` : "No due date",
      badge: t.priority,
      url_path: "/portal/tasks",
      rank_score: 3,
    });
  }

  const isVerified = session.verificationStatus === "verified";
  for (const d of docsRes.data ?? []) {
    if (!isDepartmentTargetMatch(d.department_id, session.departmentId, false)) continue;
    if (d.visibility === "reps_only") continue;
    if (d.visibility === "verified_only" && !isVerified) continue;
    if (
      (d.visibility === "all_batch" || d.visibility === "all") &&
      !isVerified &&
      !portalPolicy.allow_unverified_document_access
    ) {
      continue;
    }
    results.push({
      entity_type: "document",
      entity_id: d.id,
      title: d.title,
      subtitle: `${d.file_name} (${d.category})`,
      badge: d.category,
      url_path: "/portal/documents",
      rank_score: 2.8,
    });
  }

  return results.slice(0, 25);
}

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  const studentSession = ctx ? null : await getStudentSession();

  if (!ctx && !studentSession) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRateKey = ctx ? ctx.userId : studentSession!.studentId;
  const rateLimit = checkRateLimit(`search:${actorRateKey}:${getClientIp(request)}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many search requests. Please slow down.");
  }

  const portalPolicy = await getPortalPolicy();
  if (portalPolicy.portal_maintenance_mode && !hasPermission(ctx, "admin.access")) {
    return NextResponse.json(
      { error: "Student portal is currently under maintenance." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  const type = (searchParams.get("type") ?? "all").trim();

  if (!ALLOWED_SEARCH_TYPES.has(type)) {
    return NextResponse.json({ error: "Invalid search type filter." }, { status: 400 });
  }

  if (query.length < 2) {
    return NextResponse.json(
      { results: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (query.length > 100) {
    return NextResponse.json(
      { error: "Search query must be at most 100 characters." },
      { status: 400 }
    );
  }

  if (studentSession) {
    try {
      const results = await runStudentSessionSearch(
        studentSession,
        portalPolicy,
        query,
        type
      );
      return NextResponse.json(
        { results },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch (err) {
      console.error(
        "[search] Student session search failed:",
        err instanceof Error ? err.message : "Unknown error"
      );
      return NextResponse.json(
        { error: "Search failed. Please try again." },
        { status: 500 }
      );
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("global_search", {
    search_query: query,
    max_results: 25,
  });

  if (error) {
    console.error("[search] RPC failed:", error.message);
    return NextResponse.json(
      { error: "Search failed. Please try again." },
      { status: 500 }
    );
  }

  const filtered =
    type === "all"
      ? data ?? []
      : (data ?? []).filter((r: { entity_type: string }) => r.entity_type === type);

  return NextResponse.json(
    { results: filtered },
    { headers: { "Cache-Control": "no-store" } }
  );
}
