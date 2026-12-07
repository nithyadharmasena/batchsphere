import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attemptInitialSuperAdminBootstrap } from "@/lib/auth/bootstrap";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const ipRateLimit = checkRateLimit(`auth:bootstrap:ip:${clientIp}`, {
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!ipRateLimit.allowed) {
    return createRateLimitResponse(ipRateLimit);
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const userRateLimit = checkRateLimit(`auth:bootstrap:user:${user.id}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!userRateLimit.allowed) {
      return createRateLimitResponse(userRateLimit);
    }

    const result = await attemptInitialSuperAdminBootstrap(user);

    switch (result.status) {
      case "bootstrapped":
        return NextResponse.json(
          {
            ok: true,
            status: "bootstrapped",
            role: "batch_owner",
          },
          { headers: NO_STORE_HEADERS }
        );
      case "already_initialized":
        return NextResponse.json(
          {
            ok: false,
            error:
              "Initial Super Admin has already been bootstrapped. This endpoint is permanently disabled.",
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      case "not_configured":
        return NextResponse.json(
          {
            ok: false,
            error: "Initial Super Admin bootstrap is not configured on the server.",
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      case "email_not_verified":
      case "google_identity_required":
        return NextResponse.json(
          {
            ok: false,
            error:
              "A verified Google OAuth identity matching the configured account is required.",
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      case "unauthorized_email":
        return NextResponse.json(
          {
            ok: false,
            error: "This account is not authorized to perform the initial Super Admin bootstrap.",
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      case "profile_mismatch":
        console.error("[auth/bootstrap-admin] Profile mismatch:", result.message);
        return NextResponse.json(
          {
            ok: false,
            error: "Existing profile email mismatch prevented bootstrap. Please contact an administrator.",
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      case "error":
        console.error("[auth/bootstrap-admin] Bootstrap failed:", result.message);
        return NextResponse.json(
          { ok: false, error: "Bootstrap failed due to a server error." },
          { status: 500, headers: NO_STORE_HEADERS }
        );
    }
  } catch (err) {
    console.error(
      "[auth/bootstrap-admin] Unexpected error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { ok: false, error: "Bootstrap failed due to a server error." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Method not allowed. Use POST with an authenticated session." },
    { status: 405, headers: NO_STORE_HEADERS }
  );
}
