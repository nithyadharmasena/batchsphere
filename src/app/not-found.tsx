import Link from "next/link";
import { Compass, Home, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-transparent px-4 py-12">
      <Card className="glass-surface w-full max-w-md border text-center">
        <CardHeader className="space-y-2 pb-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-aurora-violet/30 bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/20 text-aurora-text-violet dark:text-aurora-text-cyan">
            <Compass className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            404 · Not Found
          </p>
          <CardTitle className="text-2xl">Page not found</CardTitle>
          <CardDescription>
            The page you are looking for does not exist, may have been moved, or is unavailable.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-center gap-2.5">
          <Button asChild>
            <Link href="/">
              <Home className="h-3.5 w-3.5" aria-hidden="true" /> Back to Home
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/login">
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" /> Sign In
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
