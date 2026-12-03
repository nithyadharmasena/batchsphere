"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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

export function AcademicsManager({ academicYears, semesters, departments, modules }: Props) {
  const router = useRouter();
  const [deptCode, setDeptCode] = React.useState("");
  const [deptName, setDeptName] = React.useState("");
  const [deptCap, setDeptCap] = React.useState("60");

  const [modCode, setModCode] = React.useState("");
  const [modTitle, setModTitle] = React.useState("");
  const [modCredits, setModCredits] = React.useState("3");

  const [yearName, setYearName] = React.useState("");
  const [yearStart, setYearStart] = React.useState("");
  const [yearEnd, setYearEnd] = React.useState("");

  const addDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("departments").insert({
      code: deptCode.trim().toUpperCase(),
      name: deptName.trim(),
      capacity: Number(deptCap) || 0,
    });
    if (error) return toast.error(error.message);
    toast.success("Department created");
    setDeptCode("");
    setDeptName("");
    router.refresh();
  };

  const addModule = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("modules").insert({
      code: modCode.trim().toUpperCase(),
      title: modTitle.trim(),
      credits: Number(modCredits) || 3,
      semester_id: semesters[0]?.id ?? null,
    });
    if (error) return toast.error(error.message);
    toast.success("Module created");
    setModCode("");
    setModTitle("");
    router.refresh();
  };

  const addAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.from("academic_years").insert({
      name: yearName.trim(),
      start_date: yearStart,
      end_date: yearEnd,
      is_current: academicYears.length === 0,
    });
    if (error) return toast.error(error.message);
    toast.success("Academic year created");
    setYearName("");
    router.refresh();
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
              placeholder="Code (e.g. CSE)"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              className="w-28"
            />
            <Input
              required
              placeholder="Department Name"
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              className="flex-1"
            />
            <Input
              type="number"
              min={0}
              placeholder="Cap"
              value={deptCap}
              onChange={(e) => setDeptCap(e.target.value)}
              className="w-20"
            />
            <Button type="submit" size="sm">
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </form>

          <div className="space-y-2">
            {departments.map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <div>
                  <span className="font-mono text-xs font-semibold mr-2">{d.code}</span>
                  <span>{d.name}</span>
                </div>
                <Badge variant="secondary">Cap: {d.capacity}</Badge>
              </div>
            ))}
          </div>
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
              placeholder="Code (e.g. EE2201)"
              value={modCode}
              onChange={(e) => setModCode(e.target.value)}
              className="w-32"
            />
            <Input
              required
              placeholder="Module Title"
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              className="flex-1"
            />
            <Input
              type="number"
              step="0.5"
              min="0.5"
              placeholder="Cr"
              value={modCredits}
              onChange={(e) => setModCredits(e.target.value)}
              className="w-20"
            />
            <Button type="submit" size="sm">
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </form>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {modules.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <div className="truncate">
                  <span className="font-mono text-xs font-semibold mr-2">{m.code}</span>
                  <span>{m.title}</span>
                </div>
                <Badge variant="outline">{m.credits} cr</Badge>
              </div>
            ))}
          </div>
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
              placeholder="Year Name (e.g. 2025/2026)"
              value={yearName}
              onChange={(e) => setYearName(e.target.value)}
              className="w-48"
            />
            <Input
              required
              type="date"
              value={yearStart}
              onChange={(e) => setYearStart(e.target.value)}
              className="w-40"
            />
            <Input
              required
              type="date"
              value={yearEnd}
              onChange={(e) => setYearEnd(e.target.value)}
              className="w-40"
            />
            <Button type="submit" size="sm">
              <Plus className="h-3.5 w-3.5" /> Add Year
            </Button>
          </form>
          <div className="flex flex-wrap gap-2">
            {academicYears.map((y) => (
              <Badge key={y.id} variant={y.is_current ? "default" : "secondary"}>
                {y.name} ({y.start_date} → {y.end_date})
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
