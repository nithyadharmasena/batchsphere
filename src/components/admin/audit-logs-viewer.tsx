"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  FilterX,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  UserCog,
  Cpu,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import type {
  ResolvedAuditActorRoleDisplay,
  ResolvedAuditRoleChangeTarget,
} from "@/lib/audit";
import type { AuditActorType, AuditStatus } from "@/types/database";

export interface AuditLogRow {
  id: string;
  actor_id: string | null;
  actor_type: AuditActorType;
  student_actor_id: string | null;
  action: string;
  category: string;
  status: AuditStatus;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  actor_role_snapshot?: string | null;
  department_scope_snapshot?: string | null;
  resolved_actor_role?: ResolvedAuditActorRoleDisplay;
  resolved_target_role?: ResolvedAuditRoleChangeTarget | null;
  actor?: { full_name?: string | null; email?: string | null } | null;
  student_actor?: {
    full_name?: string | null;
    registration_number?: string | null;
    student_id?: string | null;
  } | null;
}

export interface AuditLogsPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface AuditLogsViewerProps {
  initialLogs: AuditLogRow[];
  initialPagination: AuditLogsPagination;
  isSuperAdmin: boolean;
  initialCustomRoles?: string[];
  initialError?: string | null;
}

const STANDARD_ROLE_FILTERS = [
  "Super Admin",
  "Batch Admin",
  "Department Representative",
  "Student",
  "System",
  "Former Representative / Admin",
];

const STANDARD_CATEGORIES = [
  "general",
  "students",
  "import",
  "academics",
  "announcements",
  "events",
  "tasks",
  "documents",
  "surveys",
  "requests",
  "settings",
  "notifications",
];

const SUPER_ADMIN_CATEGORIES = ["security", "rbac", "auth_admin"];

function ActorTypeBadge({ actorType }: { actorType: AuditActorType }) {
  switch (actorType) {
    case "admin":
      return (
        <Badge variant="default" className="gap-1 text-[11px]">
          <UserCog className="h-3 w-3" />
          Admin
        </Badge>
      );
    case "student":
      return (
        <Badge variant="secondary" className="gap-1 text-[11px]">
          <User className="h-3 w-3" />
          Student
        </Badge>
      );
    case "system":
      return (
        <Badge variant="outline" className="gap-1 text-[11px]">
          <Cpu className="h-3 w-3" />
          System
        </Badge>
      );
  }
}

function StatusPill({ status }: { status: AuditStatus }) {
  switch (status) {
    case "success":
      return (
        <Badge variant="success" className="gap-1 capitalize">
          <ShieldCheck className="h-3 w-3" />
          Success
        </Badge>
      );
    case "failure":
      return (
        <Badge variant="warning" className="gap-1 capitalize">
          <AlertCircle className="h-3 w-3" />
          Failure
        </Badge>
      );
    case "denied":
      return (
        <Badge variant="destructive" className="gap-1 capitalize">
          <ShieldAlert className="h-3 w-3" />
          Denied
        </Badge>
      );
  }
}

function resolveActorLabel(log: AuditLogRow): { primary: string; secondary?: string } {
  if (log.actor_type === "student" && log.student_actor) {
    return {
      primary: log.student_actor.full_name || "Student",
      secondary:
        log.student_actor.registration_number ||
        log.student_actor.student_id ||
        undefined,
    };
  }
  if (log.actor) {
    return {
      primary: log.actor.full_name || log.actor.email || "Administrator",
      secondary: log.actor.full_name && log.actor.email ? log.actor.email : undefined,
    };
  }
  if (log.actor_type === "system") {
    return { primary: "System Automation" };
  }
  if (log.actor_type === "student") {
    return { primary: "Student Session" };
  }
  return { primary: "System" };
}

function hasPayload(obj: Record<string, unknown> | null | undefined): boolean {
  return Boolean(obj && typeof obj === "object" && Object.keys(obj).length > 0);
}

export function AuditLogsViewer({
  initialLogs,
  initialPagination,
  isSuperAdmin,
  initialCustomRoles = [],
  initialError = null,
}: AuditLogsViewerProps) {
  const [logs, setLogs] = React.useState<AuditLogRow[]>(initialLogs);
  const [pagination, setPagination] = React.useState<AuditLogsPagination>(initialPagination);
  const [customRoles, setCustomRoles] = React.useState<string[]>(initialCustomRoles);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);

  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [actorType, setActorType] = React.useState("all");
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [page, setPage] = React.useState(initialPagination.page || 1);

  const [selectedLog, setSelectedLog] = React.useState<AuditLogRow | null>(null);
  const didMountRef = React.useRef(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const categoryOptions = React.useMemo(() => {
    const set = new Set<string>(STANDARD_CATEGORIES);
    if (isSuperAdmin) {
      for (const c of SUPER_ADMIN_CATEGORIES) set.add(c);
    }
    for (const row of logs) {
      if (row.category) set.add(row.category);
    }
    return Array.from(set).sort();
  }, [isSuperAdmin, logs]);

  const roleOptions = React.useMemo(() => {
    const seen = new Set<string>();
    const options: string[] = [];
    for (const r of [...STANDARD_ROLE_FILTERS, ...customRoles]) {
      const trimmed = r.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        options.push(trimmed);
      }
    }
    return options;
  }, [customRoles]);

  const fetchLogs = React.useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("limit", String(initialPagination.limit || 25));
        if (debouncedQuery) params.set("q", debouncedQuery);
        if (category !== "all") params.set("category", category);
        if (status !== "all") params.set("status", status);
        if (actorType !== "all") params.set("actorType", actorType);
        if (roleFilter !== "all") params.set("role", roleFilter);
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);

        const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        const body = (await res.json()) as {
          logs?: AuditLogRow[];
          pagination?: AuditLogsPagination;
          meta?: { customRoles?: string[] };
          error?: string;
        };

        if (!res.ok) {
          throw new Error(body.error ?? "Failed to load audit logs.");
        }

        setLogs(body.logs ?? []);
        if (body.pagination) {
          setPagination(body.pagination);
        }
        if (Array.isArray(body.meta?.customRoles)) {
          setCustomRoles(body.meta.customRoles);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Unable to load audit logs.");
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [page, initialPagination.limit, debouncedQuery, category, status, actorType, roleFilter, fromDate, toDate]
  );

  React.useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const controller = new AbortController();
    void fetchLogs(controller.signal);
    return () => controller.abort();
  }, [fetchLogs]);

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    category !== "all" ||
    status !== "all" ||
    actorType !== "all" ||
    roleFilter !== "all" ||
    fromDate !== "" ||
    toDate !== "";

  const clearFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setCategory("all");
    setStatus("all");
    setActorType("all");
    setRoleFilter("all");
    setFromDate("");
    setToDate("");
    setPage(1);
  };

  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(pagination.total, pagination.page * pagination.limit);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Activity &amp; Security Trail</CardTitle>
              <CardDescription>
                {isSuperAdmin
                  ? "Super Admin view includes security, RBAC, and authentication events."
                  : "Scoped administrative activity log. Sensitive security and RBAC events are restricted to Super Admins."}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearFilters}
                  disabled={loading}
                >
                  <FilterX className="h-3.5 w-3.5" /> Clear Filters
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void fetchLogs()}
                disabled={loading}
                aria-label="Refresh audit logs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-7">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search action, entity, ID, or category..."
                aria-label="Search audit logs"
                className="pl-9 pr-8"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  aria-label="Clear search query"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground aurora-ring"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Select
              value={category}
              onValueChange={(val) => {
                setCategory(val);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by category">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {categoryOptions.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={status}
              onValueChange={(val) => {
                setStatus(val);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by outcome status">
                <SelectValue placeholder="Outcome" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Outcomes</SelectItem>
                <SelectItem value="success">Success</SelectItem>
                <SelectItem value="failure">Failure</SelectItem>
                <SelectItem value="denied">Denied</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={actorType}
              onValueChange={(val) => {
                setActorType(val);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by actor type">
                <SelectValue placeholder="Actor Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Actors</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="student">Student</SelectItem>
                <SelectItem value="system">System</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={roleFilter}
              onValueChange={(val) => {
                setRoleFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by historical role">
                <SelectValue placeholder="Role Snapshot" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                {roleOptions.map((roleName) => (
                  <SelectItem key={roleName} value={roleName}>
                    {roleName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="grid grid-cols-2 gap-2">
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                aria-label="From date"
                title="From date"
              />
              <Input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                aria-label="To date"
                title="To date"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void fetchLogs()}>
            Retry
          </Button>
        </div>
      )}

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Timestamp</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Target Entity</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead className="text-right">Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 6 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`}>
                  <TableCell>
                    <Skeleton className="h-4 w-28" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-36" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-32" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-20" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-28" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-20" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-7 w-16" />
                  </TableCell>
                </TableRow>
              ))
            ) : logs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center">
                  <div className="mx-auto max-w-sm space-y-2">
                    <p className="text-sm font-medium text-foreground">
                      {hasActiveFilters
                        ? "No audit logs match the selected filters."
                        : "No audit logs recorded yet."}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {hasActiveFilters
                        ? "Try widening your date range or clearing active filters."
                        : "Administrative actions, logins, imports, and security events will appear here."}
                    </p>
                    {hasActiveFilters && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={clearFilters}
                        className="mt-2"
                      >
                        Clear All Filters
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              logs.map((log) => {
                const actorInfo = resolveActorLabel(log);
                return (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <ActorTypeBadge actorType={log.actor_type} />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium leading-tight">
                              {actorInfo.primary}
                            </p>
                            {actorInfo.secondary && (
                              <p className="truncate text-xs text-muted-foreground">
                                {actorInfo.secondary}
                              </p>
                            )}
                          </div>
                        </div>
                        {log.resolved_actor_role && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="text-[10px] font-medium"
                              title={
                                log.resolved_actor_role.isFallback
                                  ? `Resolved via fallback (${log.resolved_actor_role.source.replace(/_/g, " ")})`
                                  : `Historical role snapshot: ${log.resolved_actor_role.roleLabel}`
                              }
                            >
                              {log.resolved_actor_role.primaryRoleBadge}
                              {log.resolved_actor_role.additionalRoles.length > 0
                                ? ` +${log.resolved_actor_role.additionalRoles.length}`
                                : ""}
                            </Badge>
                            {log.resolved_actor_role.departmentShortLabel && (
                              <Badge variant="secondary" className="text-[10px]">
                                {log.resolved_actor_role.departmentShortLabel}
                              </Badge>
                            )}
                            {log.resolved_actor_role.isFallback && (
                              <span className="text-[10px] text-muted-foreground">
                                (Legacy)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="outline" className="font-mono text-xs">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs capitalize text-muted-foreground">
                      {log.category.replace(/_/g, " ")}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      <span className="capitalize">{log.entity_type.replace(/_/g, " ")}</span>
                      {log.entity_id ? (
                        <span className="ml-1 font-mono text-[11px] text-foreground/80">
                          ({log.entity_id.slice(0, 8)})
                        </span>
                      ) : null}
                      {log.resolved_target_role && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
                          <span className="font-medium text-foreground">
                            {log.resolved_target_role.targetRoleLabel}
                          </span>
                          {log.resolved_target_role.targetDepartmentScope && (
                            <span className="text-muted-foreground">
                              · {log.resolved_target_role.targetDepartmentScope}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <StatusPill status={log.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedLog(log)}
                        aria-label={`Inspect audit log ${log.action}`}
                      >
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
          <span>
            Showing {rangeStart}–{rangeEnd} of {pagination.total} events
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </Button>
            <span className="tabular-nums">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base">{selectedLog?.action}</span>
              {selectedLog && <StatusPill status={selectedLog.status} />}
            </DialogTitle>
            <DialogDescription>
              {selectedLog ? formatDateTime(selectedLog.created_at) : ""}
            </DialogDescription>
          </DialogHeader>

          {selectedLog && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2">
                <div>
                  <span className="block text-muted-foreground">Actor</span>
                  <div className="mt-1 flex items-center gap-2">
                    <ActorTypeBadge actorType={selectedLog.actor_type} />
                    <span className="font-medium text-foreground">
                      {resolveActorLabel(selectedLog).primary}
                    </span>
                  </div>
                </div>
                <div>
                  <span className="block text-muted-foreground">Category</span>
                  <span className="mt-1 block font-medium capitalize text-foreground">
                    {selectedLog.category.replace(/_/g, " ")}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Entity</span>
                  <span className="mt-1 block font-medium text-foreground">
                    {selectedLog.entity_type}
                    {selectedLog.entity_id ? ` · ${selectedLog.entity_id}` : ""}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">IP / Client</span>
                  <span className="mt-1 block break-all text-foreground">
                    {selectedLog.ip_address || "Not recorded"}
                  </span>
                </div>
                {selectedLog.resolved_actor_role && (
                  <>
                    <div>
                      <span className="block text-muted-foreground">
                        Historical Role Snapshot
                      </span>
                      <span className="mt-1 block font-medium text-foreground">
                        {selectedLog.resolved_actor_role.roleLabel}
                        {selectedLog.resolved_actor_role.isFallback && (
                          <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                            (Legacy fallback)
                          </span>
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">Department Scope</span>
                      <span className="mt-1 block font-medium text-foreground">
                        {selectedLog.resolved_actor_role.departmentScope || "Not scoped"}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {selectedLog.resolved_target_role && (
                <div className="grid gap-2 rounded-md border bg-muted/20 p-3 sm:grid-cols-2">
                  <div>
                    <span className="block text-muted-foreground">Target Role</span>
                    <span className="mt-1 block font-medium text-foreground">
                      {selectedLog.resolved_target_role.targetRoleLabel}
                      {selectedLog.resolved_target_role.isDeletedRoleAction && " (Deleted)"}
                    </span>
                  </div>
                  {selectedLog.resolved_target_role.previousRoleLabel && (
                    <div>
                      <span className="block text-muted-foreground">Previous Role Name</span>
                      <span className="mt-1 block font-medium text-foreground">
                        {selectedLog.resolved_target_role.previousRoleLabel}
                      </span>
                    </div>
                  )}
                  {selectedLog.resolved_target_role.targetDepartmentScope && (
                    <div>
                      <span className="block text-muted-foreground">Target Department</span>
                      <span className="mt-1 block font-medium text-foreground">
                        {selectedLog.resolved_target_role.targetDepartmentScope}
                      </span>
                    </div>
                  )}
                  {selectedLog.resolved_target_role.permissionKey && (
                    <div>
                      <span className="block text-muted-foreground">Permission Key</span>
                      <span className="mt-1 block font-mono text-foreground">
                        {selectedLog.resolved_target_role.permissionKey}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {selectedLog.user_agent && (
                <div className="space-y-1">
                  <span className="font-medium text-muted-foreground">User Agent</span>
                  <p className="break-all rounded-md border bg-muted/20 p-2 font-mono text-[11px]">
                    {selectedLog.user_agent}
                  </p>
                </div>
              )}

              {hasPayload(selectedLog.metadata) && (
                <div className="space-y-1">
                  <span className="font-medium text-muted-foreground">Metadata</span>
                  <pre className="max-h-48 overflow-auto rounded-md border bg-muted/20 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              )}

              {hasPayload(selectedLog.old_values) && (
                <div className="space-y-1">
                  <span className="font-medium text-muted-foreground">Previous Values</span>
                  <pre className="max-h-48 overflow-auto rounded-md border bg-muted/20 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.old_values, null, 2)}
                  </pre>
                </div>
              )}

              {hasPayload(selectedLog.new_values) && (
                <div className="space-y-1">
                  <span className="font-medium text-muted-foreground">New Values</span>
                  <pre className="max-h-48 overflow-auto rounded-md border bg-muted/20 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.new_values, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
