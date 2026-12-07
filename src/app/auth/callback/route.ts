import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { attemptInitialSuperAdminBootstrap } from "@/lib/auth/bootstrap";
import {
  escapeLikePattern,
  resolveSafeOrigin,
  resolveSafeRedirectPath,
} from "@/lib/auth/redirects";
import { recordAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/security/rate-limit";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

function redirectNoStore(url: string): NextResponse {
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function isAdminTargetPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/") || path.startsWith("/admin?");
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = resolveSafeOrigin(
    request.url,
    process.env.NEXT_PUBLIC_SITE_URL,
    "[auth/callback]"
  );
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
  const authError = searchParams.get("error");
  const authErrorCode = searchParams.get("error_code");
  const next = resolveSafeRedirectPath(searchParams.get("next"));
  const isAdminFlow = isAdminTargetPath(next);
  const errorBasePath = isAdminFlow ? "/admin/login" : "/login";

  if (authError || authErrorCode) {
    console.warn("[auth/callback] Auth callback received error:", {
      error: authError ?? null,
      errorCode: authErrorCode ?? null,
    });
    const safeCode = authErrorCode === "otp_expired" ? "otp_expired" : "auth_callback_failed";
    return redirectNoStore(`${origin}${errorBasePath}?error=${safeCode}`);
  }

  const supabase = await createClient();
  let verified = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.warn("[auth/callback] PKCE code exchange failed:", error.message);
      return redirectNoStore(`${origin}${errorBasePath}?error=auth_callback_failed`);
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
      return redirectNoStore(`${origin}${errorBasePath}?error=${safeCode}`);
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

      let bootstrapStatus: string | null = null;
      try {
        const bootstrap = await attemptInitialSuperAdminBootstrap(user);
        bootstrapStatus = bootstrap.status;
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

      if (isAdminFlow || bootstrapStatus === "bootstrapped") {
        let roleSlugs: string[] = [];
        let roleLookupFailed = false;
        try {
          const admin = createAdminClient();
          const { data: userRoles, error: rolesError } = await admin
            .from("user_roles")
            .select("role:roles(slug)")
            .eq("profile_id", user.id);

          if (rolesError) {
            roleLookupFailed = true;
            console.error("[auth/callback] Failed to validate admin roles:", rolesError.message);
          } else {
            roleSlugs = (userRoles ?? [])
              .map((row) => {
                const roleObj = row.role as unknown as { slug?: string } | null;
                return roleObj?.slug ?? null;
              })
              .filter((slug): slug is string => Boolean(slug));
          }
        } catch (err) {
          roleLookupFailed = true;
          console.error(
            "[auth/callback] Unexpected error validating admin roles:",
            err instanceof Error ? err.message : "Unknown error"
          );
        }

        const isAuthorizedAdmin = !roleLookupFailed && roleSlugs.some((slug) => slug !== "student");
        if (!isAuthorizedAdmin) {
          await supabase.auth.signOut().catch((signOutErr) => {
            console.error(
              "[auth/callback] Failed to sign out unauthorized admin attempt:",
              signOutErr instanceof Error ? signOutErr.message : "Unknown error"
            );
          });

          await recordAuditLog({
            actorId: user.id,
            actorType: "admin",
            action: "ADMIN_LOGIN_DENIED",
            category: "security",
            status: "denied",
            entityType: "auth_session",
            entityId: user.id,
            metadata: {
              reason: roleLookupFailed ? "role_lookup_failed" : "unauthorized_admin_account",
              requested_next: next,
            },
            ipAddress: getClientIp(request),
            userAgent: request.headers.get("user-agent"),
          });

          return redirectNoStore(`${origin}/admin/login?error=unauthorized_admin`);
        }

        await recordAuditLog({
          actorId: user.id,
          actorType: "admin",
          action: "ADMIN_LOGIN",
          category: "auth_admin",
          status: "success",
          entityType: "auth_session",
          entityId: user.id,
          metadata: {
            roles: roleSlugs,
            bootstrapped: bootstrapStatus === "bootstrapped",
          },
          ipAddress: getClientIp(request),
          userAgent: request.headers.get("user-agent"),
        });

        if (bootstrapStatus === "bootstrapped" && next === "/portal") {
          return redirectNoStore(`${origin}/admin`);
        }
      }
    }

    return redirectNoStore(`${origin}${next}`);
  }

  return redirectNoStore(`${origin}${errorBasePath}?error=auth_callback_failed`);
}
