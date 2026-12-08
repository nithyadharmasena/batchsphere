"use client";

import * as React from "react";
import {
  Award,
  BarChart3,
  Building2,
  CheckCircle2,
  GraduationCap,
  PieChart as PieChartIcon,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface AnalyticsDepartmentItem {
  id: string;
  code: string;
  name: string;
  capacity: number;
  student_count: number;
}

export interface AnalyticsSummaryData {
  total_students: number;
  status_counts: Record<string, number>;
  verification_counts: Record<string, number>;
  departments: AnalyticsDepartmentItem[];
  results_summary: {
    published_count: number;
    draft_count: number;
    average_gpa: number | null;
    grade_distribution: Record<string, number>;
  };
}

interface ChartTooltipPayloadItem<T = Record<string, unknown>> {
  name?: string;
  value?: number | string;
  color?: string;
  fill?: string;
  dataKey?: string;
  payload?: T;
}

interface ChartTooltipProps<T = Record<string, unknown>> {
  active?: boolean;
  label?: string | number;
  payload?: ChartTooltipPayloadItem<T>[];
}

interface DepartmentChartRow {
  id: string;
  axisLabel: string;
  code: string;
  fullName: string;
  enrolled: number;
  capacity: number;
  utilizationPct: number;
  remainingSeats: number;
}

interface SliceRow {
  key: string;
  label: string;
  count: number;
  sharePct: number;
  color: string;
}

const AURORA_CHART_PALETTE = {
  violet: "#8b5cf6",
  cyan: "#06b6d4",
  blue: "#3b82f6",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
  indigo: "#6366f1",
  slate: "#64748b",
} as const;

const VERIFICATION_COLORS: Record<string, string> = {
  verified: AURORA_CHART_PALETTE.emerald,
  pending: AURORA_CHART_PALETTE.amber,
  unverified: AURORA_CHART_PALETTE.cyan,
  rejected: AURORA_CHART_PALETTE.rose,
};

const STATUS_COLORS: Record<string, string> = {
  active: AURORA_CHART_PALETTE.emerald,
  pending_verification: AURORA_CHART_PALETTE.amber,
  graduated: AURORA_CHART_PALETTE.cyan,
  suspended: AURORA_CHART_PALETTE.rose,
  withdrawn: AURORA_CHART_PALETTE.indigo,
};

const CANONICAL_GRADE_ORDER = [
  "A+",
  "A",
  "A-",
  "B+",
  "B",
  "B-",
  "C+",
  "C",
  "C-",
  "D+",
  "D",
  "E",
  "F",
] as const;

function getGradeBarColor(grade: string): string {
  const upper = grade.toUpperCase();
  if (upper.startsWith("A")) return AURORA_CHART_PALETTE.emerald;
  if (upper.startsWith("B")) return AURORA_CHART_PALETTE.cyan;
  if (upper.startsWith("C")) return AURORA_CHART_PALETTE.violet;
  if (upper.startsWith("D")) return AURORA_CHART_PALETTE.amber;
  if (upper === "E" || upper === "F" || upper === "AB") return AURORA_CHART_PALETTE.rose;
  return AURORA_CHART_PALETTE.indigo;
}

function formatStatusLabel(raw: string): string {
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function truncateAxisLabel(value: string, maxLen = 12): string {
  const clean = value.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function DepartmentTooltip({ active, payload }: ChartTooltipProps<DepartmentChartRow>) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="glass-elevated max-w-xs rounded-xl border px-3.5 py-2.5 text-xs shadow-elevated">
      <p className="break-words font-semibold text-foreground">
        {row.code} — {row.fullName}
      </p>
      <div className="mt-2 space-y-1 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: AURORA_CHART_PALETTE.cyan }}
            />
            Enrolled Students
          </span>
          <span className="font-semibold tabular-nums text-foreground">{row.enrolled}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: AURORA_CHART_PALETTE.violet }}
            />
            Configured Capacity
          </span>
          <span className="font-semibold tabular-nums text-foreground">{row.capacity}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1">
          <span>Capacity Utilization</span>
          <span className="font-semibold tabular-nums text-foreground">
            {row.capacity > 0 ? `${row.utilizationPct}%` : "Unbounded"}
          </span>
        </div>
        {row.capacity > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span>Remaining Seats</span>
            <span className="font-semibold tabular-nums text-foreground">
              {row.remainingSeats}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function SliceTooltip({
  active,
  payload,
  unitLabel,
}: ChartTooltipProps<SliceRow> & { unitLabel: string }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="glass-elevated rounded-xl border px-3.5 py-2.5 text-xs shadow-elevated">
      <div className="flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: row.color }}
        />
        <span className="font-semibold text-foreground">{row.label}</span>
      </div>
      <div className="mt-1.5 space-y-0.5 text-muted-foreground">
        <div className="flex items-center justify-between gap-4">
          <span>{unitLabel}</span>
          <span className="font-semibold tabular-nums text-foreground">{row.count}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span>Share</span>
          <span className="font-semibold tabular-nums text-foreground">
            {row.sharePct.toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

function ChartEmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-background/30 px-4 py-8 text-center">
      <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-muted-foreground">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
    </div>
  );
}

export interface AnalyticsDashboardClientProps {
  summary: AnalyticsSummaryData;
}

export function AnalyticsDashboardClient({ summary }: AnalyticsDashboardClientProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const totalStudents = Number(summary.total_students ?? 0);
  const statusCounts = summary.status_counts ?? {};
  const verificationCounts = summary.verification_counts ?? {};
  const departments = summary.departments ?? [];
  const resultsSummary = summary.results_summary ?? {
    published_count: 0,
    draft_count: 0,
    average_gpa: null,
    grade_distribution: {},
  };

  const departmentChartData = React.useMemo<DepartmentChartRow[]>(() => {
    return departments.map((dept) => {
      const enrolled = Number(dept.student_count ?? 0);
      const capacity = Number(dept.capacity ?? 0);
      const utilizationPct =
        capacity > 0 ? Math.round((enrolled / capacity) * 100) : 0;
      return {
        id: dept.id,
        axisLabel: truncateAxisLabel(dept.code || dept.name, 10),
        code: dept.code,
        fullName: dept.name,
        enrolled,
        capacity,
        utilizationPct,
        remainingSeats: Math.max(0, capacity - enrolled),
      };
    });
  }, [departments]);

  const totalEnrolledAcrossDepts = React.useMemo(
    () => departmentChartData.reduce((acc, d) => acc + d.enrolled, 0),
    [departmentChartData]
  );
  const totalConfiguredCapacity = React.useMemo(
    () => departmentChartData.reduce((acc, d) => acc + d.capacity, 0),
    [departmentChartData]
  );
  const overallCapacityPct =
    totalConfiguredCapacity > 0
      ? Math.round((totalEnrolledAcrossDepts / totalConfiguredCapacity) * 100)
      : null;

  const verificationData = React.useMemo<SliceRow[]>(() => {
    const orderedKeys = ["verified", "pending", "unverified", "rejected"];
    const extraKeys = Object.keys(verificationCounts).filter(
      (k) => !orderedKeys.includes(k)
    );
    const allKeys = [...orderedKeys, ...extraKeys];
    const entries = allKeys
      .map((key) => ({
        key,
        count: Number(verificationCounts[key] ?? 0),
      }))
      .filter((item) => item.count > 0);

    const sum = entries.reduce((acc, item) => acc + item.count, 0);
    return entries.map((item, idx) => ({
      key: item.key,
      label: formatStatusLabel(item.key),
      count: item.count,
      sharePct: sum > 0 ? (item.count / sum) * 100 : 0,
      color:
        VERIFICATION_COLORS[item.key] ??
        Object.values(AURORA_CHART_PALETTE)[idx % 7],
    }));
  }, [verificationCounts]);

  const totalVerificationRecords = React.useMemo(
    () => verificationData.reduce((acc, item) => acc + item.count, 0),
    [verificationData]
  );
  const verifiedCount = Number(verificationCounts.verified ?? 0);
  const verifiedSharePct =
    totalStudents > 0 ? Math.round((verifiedCount / totalStudents) * 100) : 0;

  const statusData = React.useMemo<SliceRow[]>(() => {
    const orderedKeys = [
      "active",
      "pending_verification",
      "graduated",
      "suspended",
      "withdrawn",
    ];
    const extraKeys = Object.keys(statusCounts).filter(
      (k) => !orderedKeys.includes(k)
    );
    const allKeys = [...orderedKeys, ...extraKeys];
    const rawItems = allKeys
      .map((key) => ({
        key,
        count: Number(statusCounts[key] ?? 0),
      }))
      .filter((item) => item.count > 0);

    const sum = rawItems.reduce((acc, item) => acc + item.count, 0);
    return rawItems.map((item, idx) => ({
      key: item.key,
      label: formatStatusLabel(item.key),
      count: item.count,
      sharePct: sum > 0 ? (item.count / sum) * 100 : 0,
      color:
        STATUS_COLORS[item.key] ??
        Object.values(AURORA_CHART_PALETTE)[idx % 7],
    }));
  }, [statusCounts]);

  const activeStudentsCount = Number(statusCounts.active ?? 0);

  const gradeData = React.useMemo<SliceRow[]>(() => {
    const dist = resultsSummary.grade_distribution ?? {};
    const extraGrades = Object.keys(dist)
      .filter(
        (g) =>
          !CANONICAL_GRADE_ORDER.includes(
            g as (typeof CANONICAL_GRADE_ORDER)[number]
          )
      )
      .sort((a, b) => a.localeCompare(b));

    const orderedGrades = [...CANONICAL_GRADE_ORDER, ...extraGrades];
    const hasAnyPositive = Object.values(dist).some((v) => Number(v ?? 0) > 0);
    if (!hasAnyPositive) return [];

    const sum = Object.values(dist).reduce((acc, v) => acc + Number(v ?? 0), 0);
    return orderedGrades
      .filter((g) => g in dist || CANONICAL_GRADE_ORDER.includes(g as (typeof CANONICAL_GRADE_ORDER)[number]))
      .map((grade) => {
        const count = Number(dist[grade] ?? 0);
        return {
          key: grade,
          label: grade,
          count,
          sharePct: sum > 0 ? (count / sum) * 100 : 0,
          color: getGradeBarColor(grade),
        };
      });
  }, [resultsSummary.grade_distribution]);

  const formattedGpa =
    resultsSummary.average_gpa !== null &&
    Number.isFinite(Number(resultsSummary.average_gpa))
      ? Number(resultsSummary.average_gpa).toFixed(2)
      : "—";

  const kpiCards = [
    {
      label: "Total Batch Students",
      value: totalStudents.toLocaleString(),
      subtitle: `${activeStudentsCount.toLocaleString()} active · ${departments.length} departments`,
      icon: Users,
      iconClass:
        "border-aurora-violet/25 bg-aurora-violet/15 text-aurora-text-violet",
    },
    {
      label: "Verified Student Profiles",
      value: verifiedCount.toLocaleString(),
      subtitle:
        totalStudents > 0
          ? `${verifiedSharePct}% of total batch verified`
          : "No student profiles recorded yet",
      icon: ShieldCheck,
      iconClass:
        "border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    },
    {
      label: "Department Capacity Fill",
      value:
        overallCapacityPct !== null
          ? `${overallCapacityPct}%`
          : totalEnrolledAcrossDepts.toLocaleString(),
      subtitle:
        totalConfiguredCapacity > 0
          ? `${totalEnrolledAcrossDepts.toLocaleString()} / ${totalConfiguredCapacity.toLocaleString()} seats allocated`
          : "No department seat caps configured",
      icon: Building2,
      iconClass: "border-aurora-cyan/25 bg-aurora-cyan/15 text-aurora-text-cyan",
    },
    {
      label: "Batch Weighted Mean GPA",
      value: formattedGpa,
      subtitle: `${resultsSummary.published_count.toLocaleString()} published · ${resultsSummary.draft_count.toLocaleString()} draft results`,
      icon: Award,
      iconClass: "border-aurora-blue/25 bg-aurora-blue/15 text-aurora-text-blue",
    },
  ];

  const angleDeptLabels = departmentChartData.length > 5;

  return (
    <div className="space-y-6">
      {/* Analytics Hero Banner */}
      <div className="glass-surface relative overflow-hidden rounded-xl border p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-cyan/60 to-transparent"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-aurora-violet/25 bg-aurora-violet/10 px-2.5 py-0.5 text-xs font-medium text-aurora-text-violet dark:text-aurora-text-cyan">
              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
              Live Batch Intelligence
            </div>
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              Analytics &amp; Reports
            </h1>
            <p className="break-words text-sm text-muted-foreground">
              Real-time enrollment capacity, verification pipeline, student lifecycle, and
              published academic grade distributions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 py-1 text-xs">
              <CheckCircle2
                className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300"
                aria-hidden="true"
              />
              Live SQL Aggregation
            </Badge>
          </div>
        </div>
      </div>

      {/* Responsive KPI Summary Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              className="glass-surface flex h-full min-w-0 flex-col justify-between rounded-xl"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
                <div className="min-w-0 space-y-1">
                  <CardDescription className="break-words text-xs font-medium text-muted-foreground">
                    {kpi.label}
                  </CardDescription>
                  <div className="break-words text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-3xl">
                    {kpi.value}
                  </div>
                </div>
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    kpi.iconClass
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="line-clamp-2 break-words text-xs text-muted-foreground">
                  {kpi.subtitle}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Primary Charts Row: Department Enrollment vs Capacity + Verification Pipeline */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* 1. Department Enrollment vs Capacity */}
        <Card className="glass-surface min-w-0 rounded-xl xl:col-span-7">
          <CardHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <CardTitle className="break-words text-base">
                  Department Enrollment vs Capacity
                </CardTitle>
                <CardDescription className="break-words text-xs">
                  Assigned student counts compared against configured department seat capacities
                </CardDescription>
              </div>
              <Badge variant="secondary" className="shrink-0 tabular-nums">
                {departments.length} {departments.length === 1 ? "Department" : "Departments"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {departmentChartData.length === 0 ? (
              <ChartEmptyState
                icon={Building2}
                title="No departments configured yet"
                description="Add academic departments in Academics to track enrollment distribution against seat capacity."
              />
            ) : (
              <>
                <div className="h-72 w-full min-w-0">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={departmentChartData}
                        margin={{
                          top: 8,
                          right: 12,
                          left: -8,
                          bottom: angleDeptLabels ? 24 : 8,
                        }}
                        barGap={6}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.55}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="axisLabel"
                          interval={0}
                          angle={angleDeptLabels ? -28 : 0}
                          textAnchor={angleDeptLabels ? "end" : "middle"}
                          height={angleDeptLabels ? 56 : 32}
                          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                          axisLine={{ stroke: "hsl(var(--border))" }}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "hsl(var(--accent) / 0.35)" }}
                          content={(props) => (
                            <DepartmentTooltip
                              {...(props as unknown as ChartTooltipProps<DepartmentChartRow>)}
                            />
                          )}
                        />
                        <Legend
                          verticalAlign="top"
                          height={32}
                          wrapperStyle={{ fontSize: "12px" }}
                        />
                        <Bar
                          dataKey="enrolled"
                          name="Enrolled Students"
                          fill={AURORA_CHART_PALETTE.cyan}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={36}
                        />
                        <Bar
                          dataKey="capacity"
                          name="Seat Capacity"
                          fill={AURORA_CHART_PALETTE.violet}
                          fillOpacity={0.45}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={36}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Skeleton className="h-full w-full rounded-xl" />
                  )}
                </div>

                {/* Accessible Full-Name Department Breakdown */}
                <div className="grid grid-cols-1 gap-2.5 border-t border-border/60 pt-4 sm:grid-cols-2">
                  {departmentChartData.map((dept) => {
                    const clampedPct = Math.min(100, Math.max(0, dept.utilizationPct));
                    return (
                      <div
                        key={dept.id}
                        className="min-w-0 rounded-lg border border-border/60 bg-background/40 p-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 min-w-0 break-words font-medium text-foreground">
                            <span className="font-semibold text-primary">{dept.code}</span> —{" "}
                            {dept.fullName}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-foreground">
                            {dept.enrolled} / {dept.capacity}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-aurora-violet to-aurora-cyan transition-all"
                            style={{ width: `${clampedPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* 2. Verification Pipeline Breakdown */}
        <Card className="glass-surface flex min-w-0 flex-col rounded-xl xl:col-span-5">
          <CardHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <CardTitle className="break-words text-base">
                  Verification Pipeline Breakdown
                </CardTitle>
                <CardDescription className="break-words text-xs">
                  Student onboarding verification status across the batch
                </CardDescription>
              </div>
              <Badge variant="outline" className="shrink-0 tabular-nums">
                {verifiedSharePct}% Verified
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-4 pt-5">
            {totalVerificationRecords === 0 ? (
              <ChartEmptyState
                icon={PieChartIcon}
                title="No verification records yet"
                description="Once students are imported or self-register, their verification pipeline breakdown will appear here."
              />
            ) : (
              <>
                <div className="relative h-64 w-full min-w-0">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={verificationData}
                          dataKey="count"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius="58%"
                          outerRadius="82%"
                          paddingAngle={3}
                          strokeWidth={0}
                        >
                          {verificationData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={(props) => (
                            <SliceTooltip
                              {...(props as unknown as ChartTooltipProps<SliceRow>)}
                              unitLabel="Students"
                            />
                          )}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <Skeleton className="h-full w-full rounded-xl" />
                  )}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                      {totalVerificationRecords.toLocaleString()}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">
                      Total Profiles
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 border-t border-border/60 pt-4 sm:grid-cols-2">
                  {verificationData.map((item) => (
                    <div
                      key={item.key}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate font-medium text-foreground">
                          {item.label}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">
                        {item.count}{" "}
                        <span className="font-normal text-muted-foreground">
                          ({item.sharePct.toFixed(0)}%)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Secondary Charts Row: Student Lifecycle Status + Academic Grade Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 3. Student Lifecycle Status Distribution */}
        <Card className="glass-surface min-w-0 rounded-xl">
          <CardHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <CardTitle className="break-words text-base">
                  Student Lifecycle Status Distribution
                </CardTitle>
                <CardDescription className="break-words text-xs">
                  Active, pending verification, graduated, suspended, and withdrawn standing
                </CardDescription>
              </div>
              <Badge variant="secondary" className="shrink-0 tabular-nums">
                {totalStudents.toLocaleString()} Total
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {statusData.length === 0 ? (
              <ChartEmptyState
                icon={BarChart3}
                title="No student lifecycle records yet"
                description="Import or create student records to visualize batch lifecycle status distribution."
              />
            ) : (
              <>
                <div className="h-64 w-full min-w-0">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={statusData}
                        layout="vertical"
                        margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.55}
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                          axisLine={{ stroke: "hsl(var(--border))" }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={126}
                          tick={{ fill: "hsl(var(--foreground))", fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "hsl(var(--accent) / 0.35)" }}
                          content={(props) => (
                            <SliceTooltip
                              {...(props as unknown as ChartTooltipProps<SliceRow>)}
                              unitLabel="Students"
                            />
                          )}
                        />
                        <Bar
                          dataKey="count"
                          name="Students"
                          radius={[0, 6, 6, 0]}
                          maxBarSize={28}
                        >
                          {statusData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Skeleton className="h-full w-full rounded-xl" />
                  )}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
                  {statusData.map((item) => (
                    <div
                      key={item.key}
                      className="inline-flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-1 text-xs"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-medium text-foreground">{item.label}:</span>
                      <span className="font-semibold tabular-nums text-muted-foreground">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* 4. Academic Grade Distribution */}
        <Card className="glass-surface min-w-0 rounded-xl">
          <CardHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <CardTitle className="break-words text-base">
                  Academic Grade Distribution
                </CardTitle>
                <CardDescription className="break-words text-xs">
                  Published module grade outcomes across the batch · Mean GPA: {formattedGpa}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="tabular-nums">
                  {resultsSummary.published_count} Published
                </Badge>
                {resultsSummary.draft_count > 0 && (
                  <Badge variant="outline" className="tabular-nums">
                    {resultsSummary.draft_count} Draft
                  </Badge>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {gradeData.length === 0 ? (
              <ChartEmptyState
                icon={GraduationCap}
                title="No published grades yet"
                description={
                  resultsSummary.draft_count > 0
                    ? `${resultsSummary.draft_count} draft result records are awaiting publication before appearing in grade analytics.`
                    : "Publish semester module results in GPA & Results to visualize the batch grade curve."
                }
              />
            ) : (
              <>
                <div className="h-64 w-full min-w-0">
                  {mounted ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={gradeData}
                        margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.55}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          interval={0}
                          tick={{ fill: "hsl(var(--foreground))", fontSize: 12 }}
                          axisLine={{ stroke: "hsl(var(--border))" }}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "hsl(var(--accent) / 0.35)" }}
                          content={(props) => (
                            <SliceTooltip
                              {...(props as unknown as ChartTooltipProps<SliceRow>)}
                              unitLabel="Published Grades"
                            />
                          )}
                        />
                        <Bar
                          dataKey="count"
                          name="Published Grades"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={32}
                        >
                          {gradeData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Skeleton className="h-full w-full rounded-xl" />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 border-t border-border/60 pt-3 text-xs sm:grid-cols-4">
                  {gradeData
                    .filter((g) => g.count > 0)
                    .map((g) => (
                      <div
                        key={g.key}
                        className="flex min-w-0 items-center justify-between gap-1.5 rounded-lg border border-border/60 bg-background/40 px-2.5 py-1.5"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: g.color }}
                          />
                          {g.label}
                        </span>
                        <span className="tabular-nums text-muted-foreground">{g.count}</span>
                      </div>
                    ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
