"use client";

import { RouteErrorView } from "@/components/layout/route-error-view";

export default function AdminError({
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
      title="Admin view failed to load"
      description="We could not load this admin section right now. Retry or return to the dashboard."
      homeHref="/admin"
      homeLabel="Admin Dashboard"
    />
  );
}
