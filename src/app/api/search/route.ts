import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { getPortalPolicy } from "@/lib/settings";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const ALLOWED_SEARCH_TYPES = new Set([
  "all",
  "student",
  "module",
  "announcement",
  "event",
  "task",
  "document",
]);

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(`search:${ctx.userId}:${getClientIp(request)}`, {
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
