"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface Props {
  academicYears: Array<{ id: string; name: string; start_date: string; end_date: string; is_current: boolean }>;
  semesters: Array<{ id: string; name: string; semester_number: number; is_current: boolean }>;
  departments: Array<{ id: string; code: string; name: string; capacity: number; hod_name: string | null }>;
  modules: Array<{ id: string; code: string; title: string; credits: number; is_core: boolean }>;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? fallback;
  } catch {
    return fallback;
  }
}

export function AcademicsManager({ academicYears, semesters, departments, modules }: Props) {
  const router = useRouter();
  const defaultSemesterId = React.useMemo(
    () => semesters.find((s) => s.is_current)?.id ?? semesters[0]?.id ?? "",
    [semesters]
  );

  const [deptCode, setDeptCode] = React.useState("");
  const [deptName, setDeptName] = React.useState("");
  const [deptCap, setDeptCap] = React.useState("60");

  const [modCode, setModCode] = React.useState("");
  const [modTitle, setModTitle] = React.useState("");
  const [modCredits, setModCredits] = React.useState("3");
  const [modSemesterId, setModSemesterId] = React.useState(defaultSemesterId);

  const [yearName, setYearName] = React.useState("");
  const [yearStart, setYearStart] = React.useState("");
  const [yearEnd, setYearEnd] = React.useState("");

  const [submittingKind, setSubmittingKind] = React.useState<
    "department" | "module" | "academic_year" | null
  >(null);

  const addDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind) return;
    const cap = Number(deptCap);
    if (!Number.isInteger(cap) || cap < 0) {
      toast.error("Capacity must be a non-negative whole number");
      return;
    }

    setSubmittingKind("department");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "department",
          code: deptCode.trim().toUpperCase(),
          name: deptName.trim(),
          capacity: cap,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create department"));
        return;
      }
      toast.success("Department created");
      setDeptCode("");
      setDeptName("");
      setDeptCap("60");
      router.refresh();
    } catch {
      toast.error("Network error while creating department");
    } finally {
      setSubmittingKind(null);
    }
  };

  const addModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind) return;
    const credits = Number(modCredits);
    if (!Number.isFinite(credits) || credits <= 0 || credits > 30) {
      toast.error("Credits must be between 0.5 and 30");
      return;
    }

    setSubmittingKind("module");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "module",
          code: modCode.trim().toUpperCase(),
          title: modTitle.trim(),
          credits,
          semester_id: modSemesterId || null,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create module"));
        return;
      }
      toast.success("Module created");
      setModCode("");
      setModTitle("");
      setModCredits("3");
      setModSemesterId(defaultSemesterId);
      router.refresh();
    } catch {
      toast.error("Network error while creating module");
    } finally {
      setSubmittingKind(null);
    }
  };

  const addAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind) return;
    if (!yearStart || !yearEnd || yearEnd < yearStart) {
      toast.error("End date must be on or after start date");
      return;
    }

    setSubmittingKind("academic_year");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "academic_year",
          name: yearName.trim(),
          start_date: yearStart,
          end_date: yearEnd,
          is_current: academicYears.length === 0,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create academic year"));
        return;
      }
      toast.success("Academic year created");
      setYearName("");
      setYearStart("");
      setYearEnd("");
      router.refresh();
    } catch {
      toast.error("Network error while creating academic year");
    } finally {
      setSubmittingKind(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Departments & Capacities</CardTitle>
          <CardDescription>Used for student assignment and department selection cycles</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addDepartment} className="flex flex-wrap gap-2">
            <Input
              required
              aria-label="Department code"
              placeholder="Code (e.g. CSE)"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              className="w-28"
            />
            <Input
              required
              aria-label="Department name"
              placeholder="Department Name"
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              className="min-w-[160px] flex-1"
            />
            <Input
              type="number"
              min={0}
              aria-label="Department capacity"
              placeholder="Cap"
              value={deptCap}
              onChange={(e) => setDeptCap(e.target.value)}
              className="w-20"
            />
            <Button type="submit" size="sm" disabled={submittingKind !== null}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {submittingKind === "department" ? "Adding..." : "Add"}
            </Button>
          </form>

          {departments.length === 0 ? (
            <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
              No departments configured yet.
            </p>
          ) : (
            <div className="space-y-2">
              {departments.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0 truncate">
                    <span className="mr-2 font-mono text-xs font-semibold">{d.code}</span>
                    <span>{d.name}</span>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    Cap: {d.capacity}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Academic Modules</CardTitle>
          <CardDescription>Course modules and credit weights for GPA calculation</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addModule} className="flex flex-wrap gap-2">
            <Input
              required
              aria-label="Module code"
              placeholder="Code (e.g. EE2201)"
              value={modCode}
              onChange={(e) => setModCode(e.target.value)}
              className="w-32"
            />
            <Input
              required
              aria-label="Module title"
              placeholder="Module Title"
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              className="min-w-[160px] flex-1"
            />
            <select
              aria-label="Semester"
              value={modSemesterId}
              onChange={(e) => setModSemesterId(e.target.value)}
              className="h-9 rounded-md border border-input/90 bg-background/85 px-2.5 text-sm shadow-sm aurora-ring"
            >
              <option value="">No Semester</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Input
              type="number"
              step="0.5"
              min="0.5"
              max="30"
              aria-label="Module credits"
              placeholder="Cr"
              value={modCredits}
              onChange={(e) => setModCredits(e.target.value)}
              className="w-20"
            />
            <Button type="submit" size="sm" disabled={submittingKind !== null}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {submittingKind === "module" ? "Adding..." : "Add"}
            </Button>
          </form>

          {modules.length === 0 ? (
            <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
              No modules configured yet.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {modules.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0 truncate">
                    <span className="mr-2 font-mono text-xs font-semibold">{m.code}</span>
                    <span>{m.title}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    {m.credits} cr
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Academic Years</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addAcademicYear} className="flex flex-wrap gap-2">
            <Input
              required
              aria-label="Academic year name"
              placeholder="Year Name (e.g. 2025/2026)"
              value={yearName}
              onChange={(e) => setYearName(e.target.value)}
              className="w-full sm:w-48"
            />
            <Input
              required
              type="date"
              aria-label="Start date"
              value={yearStart}
              onChange={(e) => setYearStart(e.target.value)}
              className="w-full sm:w-40"
            />
            <Input
              required
              type="date"
              aria-label="End date"
              min={yearStart || undefined}
              value={yearEnd}
              onChange={(e) => setYearEnd(e.target.value)}
              className="w-full sm:w-40"
            />
            <Button type="submit" size="sm" disabled={submittingKind !== null}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {submittingKind === "academic_year" ? "Adding..." : "Add Year"}
            </Button>
          </form>
          {academicYears.length === 0 ? (
            <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
              No academic years configured yet.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {academicYears.map((y) => (
                <Badge key={y.id} variant={y.is_current ? "default" : "secondary"}>
                  {y.name} ({y.start_date} → {y.end_date})
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
