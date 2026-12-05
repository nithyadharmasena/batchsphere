import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attemptInitialSuperAdminBootstrap } from "@/lib/auth/bootstrap";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const rawNext = searchParams.get("next") ?? "/portal";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/portal";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        try {
          const bootstrap = await attemptInitialSuperAdminBootstrap(user);
          if (bootstrap.status === "bootstrapped" && next === "/portal") {
            return NextResponse.redirect(`${origin}/admin`);
          }
          if (bootstrap.status === "profile_mismatch" || bootstrap.status === "error") {
            console.error(
              `[auth/callback] Initial Super Admin bootstrap failed (${bootstrap.status}):`,
              bootstrap.message
            );
          }
        } catch (err) {
          console.error(
            "[auth/callback] Initial Super Admin bootstrap threw unexpected error:",
            err instanceof Error ? err.message : "Unknown error"
          );
        }
      }

      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
