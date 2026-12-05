import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attemptInitialSuperAdminBootstrap } from "@/lib/auth/bootstrap";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const result = await attemptInitialSuperAdminBootstrap(user);

    switch (result.status) {
      case "bootstrapped":
        return NextResponse.json({
          ok: true,
          status: "bootstrapped",
          role: "batch_owner",
        });
      case "already_initialized":
        return NextResponse.json(
          {
            ok: false,
            error:
              "Initial Super Admin has already been bootstrapped. This endpoint is permanently disabled.",
          },
          { status: 409 }
        );
      case "not_configured":
        return NextResponse.json(
          {
            ok: false,
            error: "Initial Super Admin bootstrap is not configured on the server.",
          },
          { status: 503 }
        );
      case "email_not_verified":
      case "google_identity_required":
        return NextResponse.json(
          {
            ok: false,
            error:
              "A verified Google OAuth identity matching the configured account is required.",
          },
          { status: 403 }
        );
      case "unauthorized_email":
        return NextResponse.json(
          {
            ok: false,
            error: "This account is not authorized to perform the initial Super Admin bootstrap.",
          },
          { status: 403 }
        );
      case "profile_mismatch":
        return NextResponse.json(
          { ok: false, error: result.message },
          { status: 409 }
        );
      case "error":
        return NextResponse.json(
          { ok: false, error: result.message },
          { status: 500 }
        );
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Bootstrap failed." },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Method not allowed. Use POST with an authenticated session." },
    { status: 405 }
  );
}
