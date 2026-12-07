import { DashboardSkeletonGrid } from "@/components/ui/brand-loader";

export default function AdminLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading admin view"
    >
      <DashboardSkeletonGrid
        kpiCount={4}
        panelCount={2}
        panelHeightClassName="h-64"
        headerTitleWidthClassName="w-64"
        headerSubtitleWidthClassName="w-96"
        showShimmer
      />
      <span className="sr-only">Loading admin view</span>
    </div>
  );
}
