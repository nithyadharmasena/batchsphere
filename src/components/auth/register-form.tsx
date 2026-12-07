"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function RegisterForm({ appName = "BatchSphere" }: { appName?: string }) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState("");
  const [regNumber, setRegNumber] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          registrationNumber: regNumber,
          email,
          password,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      const isJson = contentType.toLowerCase().includes("application/json");

      if (res.redirected || !isJson) {
        const msg = "Unable to complete registration right now. Please try again.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      let body: { ok?: boolean; message?: string; error?: string } | null = null;
      try {
        body = (await res.json()) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
      } catch {
        const msg = "Unable to complete registration right now. Please try again.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      if (!res.ok || body?.ok !== true) {
        const msg = body?.error ?? "Unable to create account. Please try again.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      toast.success(
        body.message ??
          "If this email is eligible, a confirmation link has been sent. Please check your inbox."
      );
      router.push("/login");
    } catch {
      const msg = "Network error while creating your account. Please try again.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-transparent px-4 py-10">
      <Card className="glass-surface w-full max-w-md border">
        <CardHeader className="space-y-1.5 text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-sm font-bold text-white shadow-sm">
            B
          </div>
          <CardTitle className="text-xl">Join {appName}</CardTitle>
          <CardDescription>Register your batch student profile</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRegister} className="space-y-3">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {errorMessage}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="register-full-name" className="block text-xs font-medium">
                Full Name
              </label>
              <Input
                id="register-full-name"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jane Doe"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="register-reg-number" className="block text-xs font-medium">
                Registration Number
              </label>
              <Input
                id="register-reg-number"
                required
                value={regNumber}
                onChange={(e) => setRegNumber(e.target.value)}
                placeholder="EG/2024/0001"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="register-email" className="block text-xs font-medium">
                University Email
              </label>
              <Input
                id="register-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@university.edu"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="register-password" className="block text-xs font-medium">
                Password
              </label>
              <Input
                id="register-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Creating account..." : "Create Account"}
            </Button>
          </form>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Already registered?{" "}
            <Link
              href="/login"
              className="font-medium text-primary hover:underline aurora-ring rounded"
            >
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
