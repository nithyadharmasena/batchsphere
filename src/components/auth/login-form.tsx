"use client";

import * as React from "react";
import Link from "next/link";
import { ShieldCheck, ArrowLeft, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function resolveSafeRedirect(raw: string | null): string {
  if (!raw) return "/admin";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return "/admin";
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return "/admin";
    if (parsed.pathname === "/login" || parsed.pathname === "/admin/login") {
      return "/admin";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/admin";
  }
}

function mapErrorCodeToMessage(code: string | null): string | null {
  switch (code) {
    case "unauthorized_admin":
      return "Access denied. This Google account is not authorized as a batch administrator or representative.";
    case "otp_expired":
      return "Your authentication session has expired. Please sign in again with Google.";
    case "auth_callback_failed":
      return "Google sign-in could not be completed. Please try signing in again.";
    default:
      return null;
  }
}

export function LoginForm({ appName = "BatchSphere" }: { appName?: string }) {
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [redirectTo, setRedirectTo] = React.useState("/admin");

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRedirectTo(resolveSafeRedirect(params.get("redirectTo")));
    const mapped = mapErrorCodeToMessage(params.get("error"));
    if (mapped) {
      setErrorMessage(mapped);
    }
  }, []);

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
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-base font-bold text-white shadow-elevated">
          B
        </div>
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
          <CardTitle className="text-xl">Sign in to {appName}</CardTitle>
          <CardDescription>
            Administrator and representative access uses Google authentication only.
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
            Only authorized administrators, department representatives, and coordinators can sign
            in here.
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
