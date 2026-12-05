import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { getPortalPolicy } from "@/lib/settings";

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const portalPolicy = await getPortalPolicy();
  if (portalPolicy.portal_maintenance_mode && !hasPermission(ctx, "admin.access")) {
    return NextResponse.json(
      { error: "Student portal is currently under maintenance." },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  const type = searchParams.get("type") ?? "all";

  if (query.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const { data, error } = await supabase.rpc("global_search", {
    search_query: query,
    max_results: 25,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const filtered =
    type === "all"
      ? data ?? []
      : (data ?? []).filter((r: { entity_type: string }) => r.entity_type === type);

  return NextResponse.json({ results: filtered });
}
