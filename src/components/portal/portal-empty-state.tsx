import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, EyeOff, Info, Sparkles, Wrench } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface PortalEmptyStateProps {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  actionLabel?: string;
  actionHref?: string;
  badgeText?: string;
}

export function PortalEmptyState({
  title = "You're all caught up!",
  description = "No items have been published here yet. Check back soon as batch coordinators post updates.",
  icon: Icon = Sparkles,
  actionLabel,
  actionHref,
  badgeText,
}: PortalEmptyStateProps) {
  return (
    <Card className="glass-surface aurora-fade-up rounded-xl border border-dashed border-border/80">
      <CardContent className="flex flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-aurora-violet/25 bg-gradient-to-br from-aurora-violet/15 via-aurora-blue/10 to-aurora-cyan/15 text-aurora-text-violet dark:text-aurora-text-cyan shadow-sm">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        {badgeText && (
          <Badge variant="outline" className="mb-2 text-xs">
            {badgeText}
          </Badge>
        )}
        <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
        {actionLabel && actionHref && (
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link href={actionHref}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {actionLabel}
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

interface PortalModuleGuardViewProps {
  moduleTitle: string;
  mode: "hidden" | "maintenance";
  message?: string;
}

export function PortalModuleGuardView({
  moduleTitle,
  mode,
  message,
}: PortalModuleGuardViewProps) {
  const isMaintenance = mode === "maintenance";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{moduleTitle}</h1>
      </div>
      <PortalEmptyState
        icon={isMaintenance ? Wrench : EyeOff}
        badgeText={isMaintenance ? "Scheduled Maintenance" : "Section Unavailable"}
        title={
          isMaintenance
            ? `${moduleTitle} is undergoing maintenance`
            : `${moduleTitle} is currently unavailable`
        }
        description={
          isMaintenance
            ? message ||
              "Batch coordinators are updating this section. Please check back shortly."
            : "This section has been temporarily hidden by batch administrators."
        }
        actionLabel="Back to Dashboard"
        actionHref="/portal"
      />
    </div>
  );
}

export function PortalReadOnlyBanner({ section }: { section: string }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-aurora-blue/30 bg-aurora-blue/10 px-4 py-2.5 text-xs text-foreground"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-aurora-text-blue" aria-hidden="true" />
      <span>
        <strong>Read-Only Mode:</strong> {section} is currently set to view-only by batch
        administrators. New submissions and edits are temporarily paused.
      </span>
    </div>
  );
}

export function PortalAdminPreviewBanner({ status }: { status: string }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-foreground"
    >
      <Info
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
        aria-hidden="true"
      />
      <span>
        <strong>Admin Preview:</strong> This portal module is currently set to{" "}
        <span className="font-mono">{status}</span> for students.
      </span>
    </div>
  );
}
