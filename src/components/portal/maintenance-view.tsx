"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LogOut, Wrench } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface PortalMaintenanceViewProps {
  appName: string;
  message: string;
  authSource?: "supabase" | "student_session";
}

export function PortalMaintenanceView({
  appName,
  message,
  authSource = "supabase",
}: PortalMaintenanceViewProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      if (authSource === "student_session") {
        const res = await fetch("/api/student-auth/logout", { method: "POST" });
        if (!res.ok) {
          toast.error("Unable to sign out right now. Please try again.");
          return;
        }
        router.push("/");
        router.refresh();
        return;
      }

      await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        toast.error("Unable to sign out right now. Please try again.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      toast.error("Unable to sign out right now. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-transparent px-4 py-10">
      <Card className="glass-surface w-full max-w-md border text-center">
        <CardHeader className="space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Wrench className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex justify-center">
            <Badge variant="warning">Scheduled Maintenance</Badge>
          </div>
          <CardTitle className="text-xl">{appName} Student Portal</CardTitle>
          <CardDescription>Temporarily unavailable</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm leading-relaxed text-muted-foreground">{message}</p>
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {signingOut ? "Signing out..." : "Sign Out"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
