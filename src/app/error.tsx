"use client";

import { RouteErrorView } from "@/components/layout/route-error-view";

export default function GlobalError({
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
      fullScreen
      title="Unable to load BatchSphere"
      description="Something unexpected happened while rendering this route. Please try again."
      homeHref="/"
      homeLabel="Return Home"
    />
  );
}
