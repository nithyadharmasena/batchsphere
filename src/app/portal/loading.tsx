import { DashboardSkeletonGrid } from "@/components/ui/brand-loader";

export default function PortalLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading student portal"
    >
      <DashboardSkeletonGrid
        kpiCount={4}
        panelCount={2}
        panelHeightClassName="h-56"
        headerTitleWidthClassName="w-56"
        headerSubtitleWidthClassName="w-80"
        showShimmer
      />
      <span className="sr-only">Loading student portal</span>
    </div>
  );
}
