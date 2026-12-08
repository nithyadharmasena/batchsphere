"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, ArrowRight, Calendar, CreditCard, IdCard, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface StudentLoginFormProps {
  appName?: string;
  tagline?: string;
  logoUrl?: string | null;
}

export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/portal"
): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  const isPortalPath =
    trimmed === "/portal" ||
    trimmed.startsWith("/portal/") ||
    trimmed.startsWith("/portal?") ||
    trimmed.startsWith("/portal#");
  if (
    !isPortalPath ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /^\/(%2f|%5c)/i.test(trimmed) ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    const validPath =
      parsed.pathname === "/portal" || parsed.pathname.startsWith("/portal/");
    if (parsed.origin !== "http://localhost" || !validPath) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

function resolveSafeLogo(url?: string | null): string | null {
  const candidate = url?.trim();
  if (!candidate) return null;
  if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" ? candidate : null;
  } catch {
    return null;
  }
}

export function StudentLoginForm({
  appName = "BatchSphere",
  tagline = "One Batch. One Community. One Platform.",
  logoUrl,
}: StudentLoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = React.useState("");
  const [nic, setNic] = React.useState("");
  const [dateOfBirth, setDateOfBirth] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [explicitDeepLink, setExplicitDeepLink] = React.useState<string | null>(null);
  const [logoError, setLogoError] = React.useState(false);

  const safeLogoUrl = React.useMemo(() => resolveSafeLogo(logoUrl), [logoUrl]);
  const resolvedAppName = appName.trim() || "BatchSphere";

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawRedirect = params.get("redirectTo");
    if (rawRedirect && rawRedirect.trim().length > 0) {
      const sanitized = sanitizeRedirectPath(rawRedirect, "");
      if (sanitized && sanitized !== "/portal") {
        setExplicitDeepLink(sanitized);
        return;
      }
    }
    setExplicitDeepLink(null);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedId = identifier.trim();
    const trimmedNic = nic.trim();
    const trimmedDob = dateOfBirth.trim();

    if (!trimmedId || !trimmedNic || !trimmedDob) {
      setErrorMessage("Please enter your Student ID, NIC Number, and Date of Birth.");
      return;
    }

    setErrorMessage(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/student-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: trimmedId,
          nic: trimmedNic,
          date_of_birth: trimmedDob,
        }),
      });

      const payload = (await res.json().catch(() => null)) as
        | { ok?: boolean; redirectTo?: string; error?: string }
        | null;

      if (!res.ok || !payload?.ok) {
        const msg = payload?.error ?? "Invalid student credentials or ineligible account.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      const destination =
        explicitDeepLink ?? sanitizeRedirectPath(payload?.redirectTo, "/portal");

      toast.success("Welcome back to your student portal");
      router.push(destination);
      router.refresh();
    } catch {
      const msg = "Network error while verifying your credentials. Please try again.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-transparent px-4 py-10">
      {/* Subtle Midnight Aurora ambient backdrop glow */}
      <div
        aria-hidden="true"
        className="aurora-entrance-glow pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute left-1/2 top-1/4 h-80 w-80 -translate-x-1/2 rounded-full bg-aurora-violet/12 blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 h-72 w-72 rounded-full bg-aurora-cyan/10 blur-3xl" />
        <div className="absolute left-1/4 bottom-1/3 h-56 w-56 rounded-full bg-aurora-blue/10 blur-3xl" />
      </div>

      <div className="w-full max-w-md space-y-6">
        {/* Brand Entrance Stage */}
        <div className="aurora-logo-rise aurora-entrance-logo flex flex-col items-center text-center space-y-3">
          {safeLogoUrl && !logoError ? (
            <div className="relative h-14 w-14 overflow-hidden rounded-2xl border border-aurora-violet/30 bg-card/80 shadow-elevated">
              <Image
                src={safeLogoUrl}
                alt={resolvedAppName}
                width={56}
                height={56}
                unoptimized
                onError={() => setLogoError(true)}
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-xl font-bold text-white shadow-elevated ring-1 ring-white/15">
              B
            </div>
          )}
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight text-foreground">
              {resolvedAppName}
            </h1>
            <p className="text-xs font-medium tracking-wide text-aurora-text-violet dark:text-aurora-text-cyan">
              {tagline}
            </p>
          </div>
        </div>

        {/* 3-Field Student Login Card */}
        <Card className="glass-surface aurora-fade-up aurora-entrance-card relative overflow-hidden border">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-cyan/60 to-transparent"
          />
          <CardHeader className="space-y-1.5 pb-4 text-center">
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/25 bg-aurora-violet/10 px-2.5 py-0.5 text-xs font-medium text-aurora-text-violet dark:text-aurora-text-cyan">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              Student Portal Access
            </div>
            <CardTitle className="text-xl">Verify Your Student Identity</CardTitle>
            <CardDescription>
              Sign in using your official registration details.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="student-identifier"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <IdCard className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  Student ID / Registration Number
                </label>
                <Input
                  id="student-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  required
                  maxLength={64}
                  disabled={submitting}
                  value={identifier}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setIdentifier(e.target.value);
                  }}
                  placeholder="e.g. EG/2027/0001"
                  className="uppercase placeholder:normal-case"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="student-nic"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <CreditCard className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  NIC Number
                </label>
                <Input
                  id="student-nic"
                  name="nic"
                  type="text"
                  autoComplete="off"
                  required
                  maxLength={32}
                  disabled={submitting}
                  value={nic}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setNic(e.target.value);
                  }}
                  placeholder="e.g. 200112345678 or 991234567V"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="student-dob"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  Date of Birth
                </label>
                <Input
                  id="student-dob"
                  name="date_of_birth"
                  type="date"
                  autoComplete="bday"
                  required
                  disabled={submitting}
                  value={dateOfBirth}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setDateOfBirth(e.target.value);
                  }}
                />
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={submitting}
              >
                {submitting ? "Verifying identity..." : "Enter Student Portal"}
                {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </Button>
            </form>

            <div className="border-t border-border/60 pt-3 text-center">
              <p className="text-xs text-muted-foreground">
                Batch administrator or coordinator?{" "}
                <Link
                  href="/admin/login"
                  className="font-medium text-primary hover:underline aurora-ring rounded"
                >
                  Admin Console
                </Link>
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
