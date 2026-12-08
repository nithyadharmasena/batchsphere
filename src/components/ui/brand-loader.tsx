import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface BrandShimmerBarProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/**
 * Subtle indeterminate Midnight Aurora shimmer bar with zero artificial delay
 * and automatic prefers-reduced-motion fallback.
 */
export function BrandShimmerBar({ className, ...props }: BrandShimmerBarProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative h-1 w-full overflow-hidden rounded-full bg-muted/70",
        className
      )}
      {...props}
    >
      <div className="aurora-shimmer h-full w-full rounded-full bg-gradient-to-r from-aurora-violet/80 via-aurora-cyan/95 to-aurora-violet/80 motion-reduce:animate-none" />
    </div>
  );
}

export interface BrandPageLoaderProps {
  appName?: string;
  tagline?: string;
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

/**
 * Global Midnight Aurora page loader with brand mark reveal, subtle indeterminate
 * aurora shimmer bar, and accessible status semantics. Renders immediately on
 * route suspense with zero artificial delay.
 */
export function BrandPageLoader({
  appName = "BatchSphere",
  tagline = "One Batch. One Community. One Platform.",
  label = "Loading BatchSphere workspace...",
  fullScreen = true,
  className,
}: BrandPageLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      className={cn(
        "relative flex w-full flex-col items-center justify-center overflow-hidden px-4 py-12",
        fullScreen ? "min-h-screen" : "min-h-[50vh]",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="aurora-entrance-glow pointer-events-none absolute inset-0 -z-10 overflow-hidden motion-reduce:animate-none"
      >
        <div className="absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-aurora-violet/12 blur-3xl" />
        <div className="absolute bottom-1/4 right-1/3 h-60 w-60 rounded-full bg-aurora-cyan/10 blur-3xl" />
      </div>

      <div className="aurora-logo-rise flex w-full max-w-xs flex-col items-center space-y-5 text-center motion-reduce:animate-none">
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-xl font-bold text-white shadow-elevated ring-1 ring-white/15">
          <span aria-hidden="true">B</span>
        </div>

        <div className="space-y-1">
          <p className="text-xl font-bold tracking-tight text-foreground">
            {appName}
          </p>
          <p className="text-xs font-medium tracking-wide text-aurora-text-violet dark:text-aurora-text-cyan">
            {tagline}
          </p>
        </div>

        <div className="w-48 space-y-2">
          <BrandShimmerBar />
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      </div>
    </div>
  );
}

export interface DashboardSkeletonGridProps {
  kpiCount?: number;
  panelCount?: number;
  panelHeightClassName?: string;
  showHeader?: boolean;
  showShimmer?: boolean;
  showTablePreview?: boolean;
  headerTitleWidthClassName?: string;
  headerSubtitleWidthClassName?: string;
  className?: string;
}

/**
 * Midnight Aurora dashboard loading skeleton grid featuring optional header,
 * subtle brand shimmer bar, KPI glass cards, and chart/activity panels.
 */
export function DashboardSkeletonGrid({
  kpiCount = 4,
  panelCount = 2,
  panelHeightClassName = "h-64",
  showHeader = true,
  showShimmer = true,
  showTablePreview = false,
  headerTitleWidthClassName = "w-64",
  headerSubtitleWidthClassName = "w-96",
  className,
}: DashboardSkeletonGridProps) {
  const safeKpiCount = Math.max(1, kpiCount);
  const safePanelCount = Math.max(1, panelCount);

  return (
    <div
      className={cn(
        "aurora-page-enter space-y-6 motion-reduce:animate-none",
        className
      )}
    >
      {showShimmer && <BrandShimmerBar className="max-w-xs" />}

      {showHeader && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Skeleton className={cn("h-8 max-w-full", headerTitleWidthClassName)} />
            <Skeleton className={cn("h-4 max-w-full", headerSubtitleWidthClassName)} />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: safeKpiCount }).map((_, index) => (
          <div
            key={`kpi-skeleton-${index}`}
            className="glass-surface space-y-3 rounded-xl border p-4"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {Array.from({ length: safePanelCount }).map((_, index) => (
          <div
            key={`panel-skeleton-${index}`}
            className={cn(
              "glass-surface flex flex-col justify-between rounded-xl border p-5",
              panelHeightClassName
            )}
          >
            <div className="space-y-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-3.5 w-60 max-w-full" />
            </div>
            <div className="my-4 flex-1 space-y-3 pt-2">
              <Skeleton className="h-full min-h-[6rem] w-full rounded-lg" />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>

      {showTablePreview && <TableLoadingSkeleton rows={4} columns={4} showToolbar={false} />}
    </div>
  );
}

export interface TableLoadingSkeletonProps {
  rows?: number;
  columns?: number;
  showToolbar?: boolean;
  label?: string;
  className?: string;
}

const COLUMN_WIDTHS = ["w-28", "w-44", "w-32", "w-24", "w-20", "w-16"];

/**
 * Clean Midnight Aurora row skeletons for data tables, drawers, and modal lists.
 */
export function TableLoadingSkeleton({
  rows = 5,
  columns = 5,
  showToolbar = true,
  label = "Loading table records",
  className,
}: TableLoadingSkeletonProps) {
  const safeRows = Math.max(1, rows);
  const safeCols = Math.max(1, columns);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      className={cn("space-y-3", className)}
    >
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
      )}

      <div className="glass-surface overflow-hidden rounded-xl border">
        <div
          className="grid gap-3 border-b border-border/60 bg-muted/30 px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${safeCols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: safeCols }).map((_, colIdx) => (
            <div key={`th-skeleton-${colIdx}`} className="min-w-0">
              <Skeleton className="h-3.5 w-20 max-w-full" />
            </div>
          ))}
        </div>

        <div className="divide-y divide-border/50">
          {Array.from({ length: safeRows }).map((_, rowIdx) => (
            <div
              key={`tr-skeleton-${rowIdx}`}
              className="grid items-center gap-3 px-4 py-3.5"
              style={{ gridTemplateColumns: `repeat(${safeCols}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: safeCols }).map((__, colIdx) => {
                const widthClass =
                  COLUMN_WIDTHS[(rowIdx + colIdx) % COLUMN_WIDTHS.length];
                return (
                  <div key={`td-skeleton-${rowIdx}-${colIdx}`} className="min-w-0">
                    <Skeleton className={cn("h-4 max-w-full", widthClass)} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export interface ModalLoadingSkeletonProps {
  rows?: number;
  label?: string;
  className?: string;
}

/**
 * Midnight Aurora loading skeleton for modal dialogs and drawers.
 */
export function ModalLoadingSkeleton({
  rows = 3,
  label = "Loading dialog content",
  className,
}: ModalLoadingSkeletonProps) {
  const safeRows = Math.max(1, rows);
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      className={cn("space-y-4 py-2", className)}
    >
      <BrandShimmerBar />
      <div className="space-y-3">
        {Array.from({ length: safeRows }).map((_, idx) => (
          <div key={`modal-skeleton-${idx}`} className="space-y-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-9 w-full rounded-md" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export interface AuroraSpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
}

const SPINNER_SIZES = {
  sm: "h-3.5 w-3.5 border-[1.5px]",
  md: "h-4 w-4 border-2",
  lg: "h-6 w-6 border-2",
} as const;

/**
 * Compact Midnight Aurora spinner for buttons and inline loading indicators,
 * with automatic prefers-reduced-motion fallback.
 */
export function AuroraSpinner({
  size = "sm",
  label,
  className,
}: AuroraSpinnerProps) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      className={cn(
        "inline-block shrink-0 animate-spin rounded-full border-current border-t-transparent motion-reduce:animate-none",
        SPINNER_SIZES[size],
        className
      )}
    />
  );
}
