import { redirect } from "next/navigation";
import Link from "next/link";
import { getAuthContext } from "@/lib/auth/permissions";
import { getAppBranding } from "@/lib/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function HomePage() {
  const ctx = await getAuthContext();
  if (ctx) {
    redirect(ctx.isAdminOrRep ? "/admin" : "/portal");
  }

  const branding = await getAppBranding();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-transparent px-4 py-12">
      <Card className="glass-surface w-full max-w-md border">
        <CardContent className="space-y-6 p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-lg font-bold text-white shadow-sm">
            B
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">{branding.appName}</h1>
            <p className="text-sm font-medium text-aurora-violet dark:text-aurora-cyan">
              {branding.tagline}
            </p>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Unified coordination for students, batch representatives, academic records,
            department selection, events, and announcements.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Button asChild size="lg">
              <Link href="/login">Sign In</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/register">Student Registration</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
