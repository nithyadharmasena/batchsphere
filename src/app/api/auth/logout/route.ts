import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  const supabase = await createClient();

  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("[api/auth/logout] Failed to sign out Supabase session:", error.message);
  }

  if (ctx) {
    await recordAuditLog({
      actorId: ctx.userId,
      actorType: ctx.isAdminOrRep ? "admin" : "student",
      action: ctx.isAdminOrRep ? "ADMIN_LOGOUT" : "AUTH_LOGOUT",
      category: ctx.isAdminOrRep ? "auth_admin" : "auth",
      status: error ? "failure" : "success",
      entityType: "auth_session",
      entityId: ctx.userId,
      metadata: {
        roles: ctx.roles,
      },
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
  }

  return NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
