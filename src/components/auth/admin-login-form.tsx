"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ShieldCheck, ArrowLeft, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface AdminLoginFormProps {
  appName?: string;
  logoUrl?: string | null;
  initialError?: string | null;
  initialRedirectTo?: string | null;
}

function resolveSafeAdminRedirect(raw: string | null | undefined): string {
  if (!raw) return "/admin";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/admin") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return "/admin";
  }
  if (trimmed === "/admin/login" || trimmed.startsWith("/admin/login?")) {
    return "/admin";
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost" || !parsed.pathname.startsWith("/admin")) {
      return "/admin";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/admin";
  }
}

function mapErrorCodeToMessage(code: string | null | undefined): string | null {
  switch (code) {
    case "unauthorized_admin":
      return "Access denied. This Google account is not authorized as a batch administrator or representative.";
    case "auth_callback_failed":
      return "Google sign-in could not be completed. Please try again.";
    case "otp_expired":
      return "Your authentication session expired. Please sign in again.";
    case "bootstrap_failed":
      return "Initial Super Admin setup could not be verified for this account.";
    default:
      return null;
  }
}

export function AdminLoginForm({
  appName = "BatchSphere",
  logoUrl = null,
  initialError = null,
  initialRedirectTo = null,
}: AdminLoginFormProps) {
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(() =>
    mapErrorCodeToMessage(initialError)
  );
  const [redirectTo, setRedirectTo] = React.useState<string>(() =>
    resolveSafeAdminRedirect(initialRedirectTo)
  );
  const [logoFailed, setLogoFailed] = React.useState(false);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramRedirect = params.get("redirectTo");
    if (paramRedirect) {
      setRedirectTo(resolveSafeAdminRedirect(paramRedirect));
    }
    const mapped = mapErrorCodeToMessage(params.get("error"));
    if (mapped) {
      setErrorMessage(mapped);
    }
  }, []);

  const resolvedLogoUrl = React.useMemo(() => {
    if (logoFailed || !logoUrl) return null;
    const candidate = logoUrl.trim();
    if (!candidate) return null;
    if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
    try {
      const parsed = new URL(candidate);
      return parsed.protocol === "https:" ? candidate : null;
    } catch {
      return null;
    }
  }, [logoFailed, logoUrl]);

  const handleGoogleLogin = async () => {
    if (googleLoading) return;
    setErrorMessage(null);
    setGoogleLoading(true);
    try {
      const supabase = createClient();
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      callbackUrl.searchParams.set("next", redirectTo);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (error) {
        const msg = "Unable to start Google sign-in right now. Please try again.";
        setErrorMessage(msg);
        toast.error(msg);
        setGoogleLoading(false);
      }
    } catch {
      const msg = "Unable to start Google sign-in right now. Please try again.";
      setErrorMessage(msg);
      toast.error(msg);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-transparent px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-3 text-center aurora-logo-rise">
        {resolvedLogoUrl ? (
          <Image
            src={resolvedLogoUrl}
            alt={appName}
            width={48}
            height={48}
            unoptimized
            onError={() => setLogoFailed(true)}
            className="h-12 w-12 rounded-2xl object-cover shadow-elevated ring-1 ring-border/70"
          />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-base font-bold text-white shadow-elevated">
            B
          </div>
        )}
        <div>
          <p className="text-lg font-semibold tracking-tight text-foreground">{appName}</p>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Admin &amp; Representative Console
          </p>
        </div>
      </div>

      <Card className="glass-elevated w-full max-w-md border aurora-fade-up aurora-delay-1">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/30 bg-aurora-violet/10 px-3 py-1 text-xs font-medium text-aurora-text-violet dark:text-aurora-text-cyan">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Google OAuth Restricted Access
          </div>
          <CardTitle className="text-xl">Administrator Sign In</CardTitle>
          <CardDescription>
            Google sign-in is strictly restricted to authorized batch administrators,
            representatives, and coordinators.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <Button
            type="button"
            variant="default"
            size="lg"
            className="w-full gap-2.5 bg-gradient-to-r from-aurora-violet via-aurora-blue to-aurora-cyan text-white shadow-sm hover:opacity-95"
            disabled={googleLoading}
            onClick={() => void handleGoogleLogin()}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0"
              fill="currentColor"
            >
              <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z" />
            </svg>
            {googleLoading ? "Redirecting to Google..." : "Continue with Google"}
          </Button>

          <div className="rounded-lg border border-border/60 bg-background/40 px-3.5 py-2.5 text-center text-xs text-muted-foreground">
            Unauthorized accounts are automatically signed out and logged. If you are a student
            looking for your batch portal, use the student sign-in page instead.
          </div>

          <div className="flex justify-center pt-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-muted-foreground transition-colors hover:text-foreground aurora-ring"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Student Portal Sign In
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
