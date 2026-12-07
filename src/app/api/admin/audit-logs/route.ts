import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { escapeLikePattern } from "@/lib/auth/redirects";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

const RESTRICTED_CATEGORIES = ["security", "rbac", "auth_admin"] as const;
const RESTRICTED_ACTIONS = [
  "ASSIGN_ROLE",
  "REVOKE_ROLE",
  "TOGGLE_ROLE_PERMISSION",
  "BOOTSTRAP_SUPER_ADMIN",
  "ADMIN_LOGIN_DENIED",
] as const;

const VALID_STATUSES = new Set(["success", "failure", "denied"]);
const VALID_ACTOR_TYPES = new Set(["admin", "student", "system"]);
const uuidSchema = z.string().uuid();

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

function parseDateBoundary(raw: string | null, boundary: "start" | "end"): string | null | "invalid" {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return boundary === "start" ? `${trimmed}T00:00:00.000Z` : `${trimmed}T23:59:59.999Z`;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "invalid";
  return new Date(ms).toISOString();
}

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasPermission(ctx, "audit_logs.view")) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`audit-logs:${ctx.userId}:${getClientIp(request)}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many audit log requests. Please slow down.");
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const category = (searchParams.get("category") ?? "").trim();
  const status = (searchParams.get("status") ?? "").trim();
  const actorType = (searchParams.get("actorType") ?? "").trim();
  const actorId = (searchParams.get("actorId") ?? "").trim();
  const fromDate = parseDateBoundary(searchParams.get("from"), "start");
  const toDate = parseDateBoundary(searchParams.get("to"), "end");

  if (q.length > 120) {
    return NextResponse.json(
      { error: "Search query must be at most 120 characters." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (category.length > 64) {
    return NextResponse.json(
      { error: "Invalid category filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (status && status !== "all" && !VALID_STATUSES.has(status)) {
    return NextResponse.json(
      { error: "Invalid status filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (actorType && actorType !== "all" && !VALID_ACTOR_TYPES.has(actorType)) {
    return NextResponse.json(
      { error: "Invalid actorType filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (actorId && !uuidSchema.safeParse(actorId).success) {
    return NextResponse.json(
      { error: "Invalid actorId filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (fromDate === "invalid" || toDate === "invalid") {
    return NextResponse.json(
      { error: "Invalid date range filter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawLimit = Number(searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const fromIdx = (page - 1) * limit;
  const toIdx = fromIdx + limit - 1;

  const isSuperAdmin = ctx.roles.includes("batch_owner");

  try {
    const supabase = await createClient();
    let query = supabase
      .from("audit_logs")
      .select(
        "*, actor:profiles!audit_logs_actor_id_fkey(full_name, email), student_actor:students!audit_logs_student_actor_id_fkey(full_name, registration_number, student_id)",
        { count: "exact" }
      )
      .order("created_at", { ascending: false });

    if (!isSuperAdmin) {
      query = query
        .not("category", "in", `(${RESTRICTED_CATEGORIES.join(",")})`)
        .not("action", "in", `(${RESTRICTED_ACTIONS.join(",")})`);
    }

    if (category && category !== "all") {
      query = query.eq("category", category);
    }
    if (status && status !== "all") {
      query = query.eq("status", status as "success" | "failure" | "denied");
    }
    if (actorType && actorType !== "all") {
      query = query.eq("actor_type", actorType as "admin" | "student" | "system");
    }
    if (actorId) {
      query = query.or(`actor_id.eq.${actorId},student_actor_id.eq.${actorId}`);
    }
    if (fromDate) {
      query = query.gte("created_at", fromDate);
    }
    if (toDate) {
      query = query.lte("created_at", toDate);
    }

    if (q) {
      const safeTerm = escapeLikePattern(q).replace(/["(),]/g, " ").trim();
      if (safeTerm) {
        const pattern = `"%${safeTerm}%"`;
        query = query.or(
          [
            `action.ilike.${pattern}`,
            `entity_type.ilike.${pattern}`,
            `entity_id.ilike.${pattern}`,
            `category.ilike.${pattern}`,
            `metadata->>reason.ilike.${pattern}`,
            `metadata->>message.ilike.${pattern}`,
            `metadata->>registration_number.ilike.${pattern}`,
            `metadata->>email.ilike.${pattern}`,
          ].join(",")
        );
      }
    }

    const { data, count, error } = await query.range(fromIdx, toIdx);

    if (error) {
      console.error("[admin/audit-logs] Failed to query audit logs:", error.message);
      if (error.code === "42501") {
        return NextResponse.json(
          { error: "Forbidden" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Failed to load audit logs." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const total = count ?? 0;
    return NextResponse.json(
      {
        logs: data ?? [],
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        meta: {
          isSuperAdmin,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error(
      "[admin/audit-logs] Unexpected error querying audit logs:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to load audit logs." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
