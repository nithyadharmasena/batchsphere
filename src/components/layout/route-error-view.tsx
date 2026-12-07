"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface RouteErrorViewProps {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
  description?: string;
  homeHref?: string;
  homeLabel?: string;
  fullScreen?: boolean;
}

export function RouteErrorView({
  error,
  reset,
  title = "Something went wrong",
  description = "An unexpected error occurred while loading this page. You can retry or return to safety.",
  homeHref = "/",
  homeLabel = "Go Home",
  fullScreen = false,
}: RouteErrorViewProps) {
  React.useEffect(() => {
    console.error("[route-error]", error.digest ?? error.message);
  }, [error]);

  return (
    <div
      className={
        fullScreen
          ? "flex min-h-screen items-center justify-center bg-transparent px-4 py-12"
          : "flex min-h-[55vh] items-center justify-center px-4 py-10"
      }
    >
      <Card className="glass-surface w-full max-w-md border text-center">
        <CardHeader className="space-y-2 pb-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10 text-destructive">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error.digest && (
            <p className="rounded-md border border-border/60 bg-muted/40 px-3 py-1.5 font-mono text-xs text-muted-foreground">
              Reference ID: {error.digest}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Button type="button" onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Try Again
            </Button>
            <Button type="button" variant="outline" asChild>
              <Link href={homeHref}>
                <Home className="h-3.5 w-3.5" aria-hidden="true" /> {homeLabel}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
