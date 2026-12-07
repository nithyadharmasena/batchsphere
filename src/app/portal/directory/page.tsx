import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, Users } from "lucide-react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  getPortalDirectoryEntries,
  getPortalModuleState,
  hasPortalAdminBypass,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
  PortalReadOnlyBanner,
} from "@/components/portal/portal-empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PAGE_SIZE = 24;
const uuidSchema = z.string().uuid();

function buildDirectoryUrl(params: {
  q?: string;
  dept?: string;
  page?: number;
}): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.dept) sp.set("dept", params.dept);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/portal/directory?${qs}` : "/portal/directory";
}

export default async function PortalDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; dept?: string; page?: string }>;
}) {
  const actor = await requirePortalActor();
  const portalPolicy = await getPortalPolicy();
  const moduleState = getPortalModuleState(portalPolicy, "directory");
  const isAdminBypass = hasPortalAdminBypass(actor);

  if (moduleState.isHidden && !isAdminBypass) {
    return <PortalModuleGuardView moduleTitle="Batch Student Directory" mode="hidden" />;
  }

  if (moduleState.isMaintenance && !isAdminBypass) {
    return (
      <PortalModuleGuardView
        moduleTitle="Batch Student Directory"
        mode="maintenance"
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const sp = await searchParams;
  const trimmedQuery = (sp.q ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
  const deptFilter =
    sp.dept && sp.dept !== "all" && uuidSchema.safeParse(sp.dept).success ? sp.dept : "";
  const parsedPage = Number.parseInt(sp.page ?? "1", 10);
  const requestedPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  // Keep privacy-aware RPC call for Supabase-authenticated users alongside
  // getPortalDirectoryEntries so both bs_student_session and Supabase sessions
  // receive consistent privacy-filtered directory data.
  const supabaseRpcPromise =
    actor.authSource === "supabase"
      ? createClient().then((supabase) =>
          supabase.rpc("get_student_directory", {
            search_query: trimmedQuery ? trimmedQuery : null,
            max_rows: 100,
          })
        )
      : Promise.resolve({ data: null, error: null });

  const [rpcResult, directoryResult] = await Promise.all([
    supabaseRpcPromise,
    getPortalDirectoryEntries(actor, {
      query: trimmedQuery,
      deptId: deptFilter,
      page: requestedPage,
      pageSize: PAGE_SIZE,
    }),
  ]);

  const { entries, totalCount, departments, privacyVisibility, error } = directoryResult;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);

  const showEmail = entries.some((s) => s.email !== null);
  const showPhone = entries.some((s) => s.phone !== null);
  const showCustom = entries.some((s) => s.visible_custom_fields.length > 0);
  const hasFilters = Boolean(trimmedQuery || deptFilter);
  const loadError = error ?? (rpcResult.error ? "Unable to load the batch directory right now." : null);

  return (
    <div className="space-y-6">
      {isAdminBypass && (moduleState.isHidden || moduleState.isMaintenance || moduleState.isReadOnly) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {moduleState.isReadOnly && <PortalReadOnlyBanner section="Batch Student Directory" />}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Batch Student Directory</h1>
          <p className="text-sm text-muted-foreground">
            Connect with verified peers across your batch by name, registration number, district,
            school, or department.
          </p>
        </div>

        <form
          method="get"
          action="/portal/directory"
          className="flex w-full flex-wrap items-center gap-2 lg:w-auto"
        >
          <div className="relative min-w-[220px] flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              name="q"
              type="search"
              defaultValue={trimmedQuery}
              aria-label="Search batch directory by name, initials, registration number, district, or school"
              placeholder="Search name, reg no, district, school..."
              className="pl-8"
            />
          </div>

          <select
            name="dept"
            defaultValue={deptFilter}
            aria-label="Filter directory by department"
            className="h-9 rounded-md border border-input bg-background/80 px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>

          <Button type="submit" size="sm" variant="outline">
            Search
          </Button>

          {hasFilters && (
            <Button size="sm" variant="ghost" asChild>
              <Link href="/portal/directory">Clear</Link>
            </Button>
          )}
        </form>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load the batch directory right now. Please refresh to try again.
        </div>
      )}

      {privacyVisibility === "hidden" && !isAdminBypass ? (
        <PortalEmptyState
          icon={Users}
          badgeText="Privacy Policy"
          title="Student directory is currently hidden"
          description="Batch administrators have restricted peer directory visibility under the current privacy policy."
          actionLabel="Back to Dashboard"
          actionHref="/portal"
        />
      ) : entries.length === 0 ? (
        <PortalEmptyState
          icon={Users}
          title={hasFilters ? "No matching students found" : "No visible students found"}
          description={
            hasFilters
              ? "Try broadening your search keywords or clearing the department filter."
              : "No active student records are currently visible in the directory."
          }
          actionLabel={hasFilters ? "Clear Filters" : undefined}
          actionHref={hasFilters ? "/portal/directory" : undefined}
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reg No</TableHead>
                <TableHead>Name</TableHead>
                {showEmail && <TableHead>Email</TableHead>}
                {showPhone && <TableHead>Phone</TableHead>}
                <TableHead>Department</TableHead>
                <TableHead>District / School</TableHead>
                {showCustom && <TableHead>Additional Info</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="whitespace-nowrap">
                    <div className="font-mono text-xs font-medium">{s.registration_number}</div>
                    {s.student_id && (
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {s.student_id}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{s.full_name}</div>
                    {s.name_with_initials && (
                      <div className="text-xs text-muted-foreground">{s.name_with_initials}</div>
                    )}
                  </TableCell>
                  {showEmail && (
                    <TableCell className="text-muted-foreground">{s.email ?? "—"}</TableCell>
                  )}
                  {showPhone && (
                    <TableCell className="text-muted-foreground">{s.phone ?? "—"}</TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    {s.department_code ? (
                      <Badge variant="secondary" title={s.department_name ?? undefined}>
                        {s.department_code}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <div className="truncate text-xs text-foreground">{s.district ?? "—"}</div>
                    {s.school && (
                      <div className="truncate text-[11px] text-muted-foreground" title={s.school}>
                        {s.school}
                      </div>
                    )}
                  </TableCell>
                  {showCustom && (
                    <TableCell className="max-w-[240px]">
                      {s.visible_custom_fields.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {s.visible_custom_fields.map((cf) => (
                            <Badge
                              key={cf.key}
                              variant="outline"
                              className="text-[11px] font-normal"
                            >
                              {cf.label}: {cf.value}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/75 bg-card/70 px-4 py-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">
              Showing {entries.length} of {totalCount} peers
            </span>
            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Button variant="outline" size="sm" asChild>
                  <Link
                    href={buildDirectoryUrl({
                      q: trimmedQuery || undefined,
                      dept: deptFilter || undefined,
                      page: currentPage - 1,
                    })}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled aria-label="Previous page">
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}

              <span className="min-w-[80px] text-center font-medium tabular-nums text-foreground">
                Page {currentPage} of {totalPages}
              </span>

              {currentPage < totalPages ? (
                <Button variant="outline" size="sm" asChild>
                  <Link
                    href={buildDirectoryUrl({
                      q: trimmedQuery || undefined,
                      dept: deptFilter || undefined,
                      page: currentPage + 1,
                    })}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled aria-label="Next page">
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
