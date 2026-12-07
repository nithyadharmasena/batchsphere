import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { attemptInitialSuperAdminBootstrap } from "@/lib/auth/bootstrap";

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

function resolveSafeNext(rawNext: string | null): string {
  if (!rawNext) return "/portal";
  if (rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.includes("\\")) {
    return rawNext;
  }
  return "/portal";
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
  const authError = searchParams.get("error");
  const authErrorCode = searchParams.get("error_code");
  const next = resolveSafeNext(searchParams.get("next"));

  if (authError || authErrorCode) {
    console.warn("[auth/callback] Auth callback received error:", {
      error: authError ?? null,
      errorCode: authErrorCode ?? null,
    });
    const safeCode = authErrorCode === "otp_expired" ? "otp_expired" : "auth_callback_failed";
    return NextResponse.redirect(`${origin}/login?error=${safeCode}`);
  }

  const supabase = await createClient();
  let verified = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.warn("[auth/callback] PKCE code exchange failed:", error.message);
      return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
    }
    verified = true;
  } else if (tokenHash && otpType && ALLOWED_OTP_TYPES.has(otpType as EmailOtpType)) {
    const { error } = await supabase.auth.verifyOtp({
      type: otpType as EmailOtpType,
      token_hash: tokenHash,
    });
    if (error) {
      console.warn("[auth/callback] OTP verification failed:", {
        type: otpType,
        code: error.code ?? null,
      });
      const safeCode = error.code === "otp_expired" ? "otp_expired" : "auth_callback_failed";
      return NextResponse.redirect(`${origin}/login?error=${safeCode}`);
    }
    verified = true;
  }

  if (verified) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      if (user.email && user.email_confirmed_at) {
        try {
          const admin = createAdminClient();
          const { data: linkedStudent, error: linkedCheckError } = await admin
            .from("students")
            .select("id")
            .eq("profile_id", user.id)
            .maybeSingle();

          if (linkedCheckError) {
            console.error(
              "[auth/callback] Failed to check linked student record:",
              linkedCheckError.message
            );
          } else if (!linkedStudent) {
            const normalizedEmail = user.email.trim().toLowerCase();
            const { data: unlinkedRows, error: lookupError } = await admin
              .from("students")
              .select("id")
              .ilike("email", escapeLikePattern(normalizedEmail))
              .is("profile_id", null)
              .limit(1);

            if (lookupError) {
              console.error(
                "[auth/callback] Failed to look up unlinked student record:",
                lookupError.message
              );
            } else if (unlinkedRows && unlinkedRows.length > 0) {
              const { error: linkError } = await admin
                .from("students")
                .update({ profile_id: user.id })
                .eq("id", unlinkedRows[0].id)
                .is("profile_id", null);

              if (linkError) {
                console.error(
                  "[auth/callback] Failed to link pre-imported student record:",
                  linkError.message
                );
              }
            }
          }
        } catch (err) {
          console.error(
            "[auth/callback] Unexpected error linking student record:",
            err instanceof Error ? err.message : "Unknown error"
          );
        }
      }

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

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
