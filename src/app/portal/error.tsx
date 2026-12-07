"use client";

import { RouteErrorView } from "@/components/layout/route-error-view";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorView
      error={error}
      reset={reset}
      title="Portal view failed to load"
      description="We could not load this student portal section right now. Retry or return to your overview."
      homeHref="/portal"
      homeLabel="Portal Overview"
    />
  );
}
