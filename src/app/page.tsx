import { redirect } from "next/navigation";
import Link from "next/link";
import { getAuthContext } from "@/lib/auth/permissions";
import { getAppBranding } from "@/lib/settings";
import { Button } from "@/components/ui/button";

export default async function HomePage() {
  const ctx = await getAuthContext();
  if (ctx) {
    redirect(ctx.isAdminOrRep ? "/admin" : "/portal");
  }

  const branding = await getAppBranding();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground">
          B
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">{branding.appName}</h1>
          <p className="text-sm text-muted-foreground">
            {branding.tagline}
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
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
      </div>
    </div>
  );
}
