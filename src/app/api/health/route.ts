import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("system_settings").select("key").limit(1);
    if (error) {
      console.error("[health] Database connectivity check failed:", error.message);
      return NextResponse.json(
        { ok: false, service: "batchsphere" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { ok: true, service: "batchsphere", timestamp: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(
      "[health] Unexpected health check error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { ok: false, service: "batchsphere" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
