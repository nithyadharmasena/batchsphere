"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CalendarRange,
  CheckCircle2,
  GraduationCap,
  Lock,
  Pencil,
  Plus,
  Power,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import {
  SEMESTER_STATUS_OPTIONS,
  computeStandardSemesterDates,
  formatStandardSemesterName,
  groupSemestersByYear,
  isCommonFoundationSemester,
  resolveModuleDefaultScope,
  sortSemestersAsc,
} from "@/lib/academics/semesters";
import { DEFAULT_GRADING_SCALE } from "@/lib/academics/gpa";
import type { GradeRule, ModuleType, SemesterStatus } from "@/types/database";

export interface AcademicYearItem {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface SemesterItem {
  id: string;
  academic_year_id?: string;
  name: string;
  semester_number: number;
  start_date?: string;
  end_date?: string;
  is_current: boolean;
  status?: SemesterStatus;
}

export interface DepartmentItem {
  id: string;
  code: string;
  name: string;
  capacity: number;
  hod_name: string | null;
  description: string;
  is_active: boolean;
}

export interface ModuleItem {
  id: string;
  code: string;
  title: string;
  credits: number;
  semester_id: string | null;
  semester_number?: number | null;
  academic_year_id?: string | null;
  department_id: string | null;
  is_common?: boolean;
  is_core: boolean;
  module_type?: ModuleType;
  counts_toward_gpa?: boolean;
  is_archived?: boolean;
  description: string;
}

export interface GradingScaleItem {
  id: string;
  name: string;
  is_default: boolean;
  scale_rules: GradeRule[];
}

interface AssignedDepartmentInfo {
  id: string;
  code: string;
  name: string;
}

interface Props {
  academicYears: AcademicYearItem[];
  semesters: SemesterItem[];
  departments: DepartmentItem[];
  modules: ModuleItem[];
  gradingScales?: GradingScaleItem[];
  isDepartmentScoped?: boolean;
  assignedDepartment?: AssignedDepartmentInfo | null;
}

type SubmittingKind =
  | "department"
  | "module"
  | "academic_year"
  | "semester"
  | "seed_semesters"
  | "grading_scale"
  | "edit_department"
  | "edit_module"
  | "edit_academic_year"
  | "edit_semester"
  | "edit_grading_scale"
  | "toggle_department"
  | "toggle_archive_module"
  | "set_current_year"
  | "set_current_semester"
  | "set_default_scale"
  | "delete"
  | null;

interface DeleteTarget {
  kind: "department" | "module" | "academic_year" | "semester" | "grading_scale";
  id: string;
  label: string;
  isActive?: boolean;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? fallback;
  } catch {
    return fallback;
  }
}

export function AcademicsManager({
  academicYears,
  semesters,
  departments,
  modules,
  gradingScales = [],
  isDepartmentScoped = false,
  assignedDepartment = null,
}: Props) {
  const router = useRouter();
  const sortedSemesters = React.useMemo(() => sortSemestersAsc(semesters), [semesters]);
  const semesterGroups = React.useMemo(
    () => groupSemestersByYear(sortedSemesters),
    [sortedSemesters]
  );
  const defaultSemesterId = React.useMemo(
    () => sortedSemesters.find((s) => s.is_current)?.id ?? sortedSemesters[0]?.id ?? "",
    [sortedSemesters]
  );
  const currentAcademicYear = React.useMemo(
    () => academicYears.find((y) => y.is_current) ?? academicYears[0] ?? null,
    [academicYears]
  );

  const lockedDepartmentId = isDepartmentScoped ? assignedDepartment?.id ?? "" : "";
  const canManageModules = !isDepartmentScoped || Boolean(assignedDepartment?.id);

  const departmentMap = React.useMemo(
    () => new Map(departments.map((d) => [d.id, d])),
    [departments]
  );
  const semesterMap = React.useMemo(
    () => new Map(sortedSemesters.map((s) => [s.id, s])),
    [sortedSemesters]
  );
  const academicYearMap = React.useMemo(
    () => new Map(academicYears.map((y) => [y.id, y])),
    [academicYears]
  );

  // Create form state
  const [deptCode, setDeptCode] = React.useState("");
  const [deptName, setDeptName] = React.useState("");
  const [deptCap, setDeptCap] = React.useState("60");
  const [deptHod, setDeptHod] = React.useState("");

  const initialSemMeta = sortedSemesters.find((s) => s.id === defaultSemesterId);
  const initialScope = resolveModuleDefaultScope(initialSemMeta?.semester_number ?? 1);

  const [modCode, setModCode] = React.useState("");
  const [modTitle, setModTitle] = React.useState("");
  const [modCredits, setModCredits] = React.useState("3");
  const [modSemesterId, setModSemesterId] = React.useState(defaultSemesterId);
  const [modAcademicYearId, setModAcademicYearId] = React.useState(
    initialSemMeta?.academic_year_id ?? currentAcademicYear?.id ?? ""
  );
  const [modDepartmentId, setModDepartmentId] = React.useState(lockedDepartmentId);
  const [modIsCommon, setModIsCommon] = React.useState(
    isDepartmentScoped ? false : initialScope.defaultIsCommon
  );
  const [modType, setModType] = React.useState<ModuleType>("core");
  const modIsCore = modType === "core";
  const setModIsCore = React.useCallback((checked: boolean) => {
    setModType(checked ? "core" : "elective");
  }, []);
  const [modCountsTowardGpa, setModCountsTowardGpa] = React.useState(true);
  const [modSearch, setModSearch] = React.useState("");
  const [modFilterDeptId, setModFilterDeptId] = React.useState("all");
  const [modFilterSemId, setModFilterSemId] = React.useState("all");
  const [modShowArchived, setModShowArchived] = React.useState(false);

  const [yearName, setYearName] = React.useState("");
  const [yearStart, setYearStart] = React.useState("");
  const [yearEnd, setYearEnd] = React.useState("");
  const [yearIsCurrent, setYearIsCurrent] = React.useState(academicYears.length === 0);

  // Semester create form state
  const defaultNextSemNumber = React.useMemo(() => {
    const used = new Set(sortedSemesters.map((s) => s.semester_number));
    for (let n = 1; n <= 12; n++) {
      if (!used.has(n)) return n;
    }
    return 9;
  }, [sortedSemesters]);
  const [semYearId, setSemYearId] = React.useState(currentAcademicYear?.id ?? "");
  const [semNumber, setSemNumber] = React.useState(String(defaultNextSemNumber));
  const [semName, setSemName] = React.useState(formatStandardSemesterName(defaultNextSemNumber));
  const initialSemDates = computeStandardSemesterDates(
    currentAcademicYear?.start_date,
    defaultNextSemNumber
  );
  const [semStart, setSemStart] = React.useState(initialSemDates.start_date);
  const [semEnd, setSemEnd] = React.useState(initialSemDates.end_date);
  const [semStatus, setSemStatus] = React.useState<SemesterStatus>("planned");
  const [semIsCurrent, setSemIsCurrent] = React.useState(false);

  const [submittingKind, setSubmittingKind] = React.useState<SubmittingKind>(null);

  // Edit department modal state
  const [editingDepartment, setEditingDepartment] = React.useState<DepartmentItem | null>(null);
  const [editDeptCode, setEditDeptCode] = React.useState("");
  const [editDeptName, setEditDeptName] = React.useState("");
  const [editDeptCap, setEditDeptCap] = React.useState("60");
  const [editDeptHod, setEditDeptHod] = React.useState("");
  const [editDeptDesc, setEditDeptDesc] = React.useState("");
  const [editDeptActive, setEditDeptActive] = React.useState(true);

  // Edit module modal state
  const [editingModule, setEditingModule] = React.useState<ModuleItem | null>(null);
  const [editModCode, setEditModCode] = React.useState("");
  const [editModTitle, setEditModTitle] = React.useState("");
  const [editModCredits, setEditModCredits] = React.useState("3");
  const [editModSemesterId, setEditModSemesterId] = React.useState("");
  const [editModAcademicYearId, setEditModAcademicYearId] = React.useState("");
  const [editModDepartmentId, setEditModDepartmentId] = React.useState("");
  const [editModIsCommon, setEditModIsCommon] = React.useState(false);
  const [editModType, setEditModType] = React.useState<ModuleType>("core");
  const editModIsCore = editModType === "core";
  const setEditModIsCore = React.useCallback((checked: boolean) => {
    setEditModType(checked ? "core" : "elective");
  }, []);
  const [editModCountsTowardGpa, setEditModCountsTowardGpa] = React.useState(true);
  const [editModIsArchived, setEditModIsArchived] = React.useState(false);
  const [editModDesc, setEditModDesc] = React.useState("");

  // Edit academic year modal state
  const [editingYear, setEditingYear] = React.useState<AcademicYearItem | null>(null);
  const [editYearName, setEditYearName] = React.useState("");
  const [editYearStart, setEditYearStart] = React.useState("");
  const [editYearEnd, setEditYearEnd] = React.useState("");
  const [editYearCurrent, setEditYearCurrent] = React.useState(false);

  // Edit semester modal state
  const [editingSemester, setEditingSemester] = React.useState<SemesterItem | null>(null);
  const [editSemYearId, setEditSemYearId] = React.useState("");
  const [editSemNumber, setEditSemNumber] = React.useState("1");
  const [editSemName, setEditSemName] = React.useState("");
  const [editSemStart, setEditSemStart] = React.useState("");
  const [editSemEnd, setEditSemEnd] = React.useState("");
  const [editSemStatus, setEditSemStatus] = React.useState<SemesterStatus>("planned");
  const [editSemCurrent, setEditSemCurrent] = React.useState(false);

  // Grading scale create/edit modal state
  const [scaleDialogOpen, setScaleDialogOpen] = React.useState(false);
  const [editingScale, setEditingScale] = React.useState<GradingScaleItem | null>(null);
  const [scaleName, setScaleName] = React.useState("");
  const [scaleIsDefault, setScaleIsDefault] = React.useState(false);
  const [scaleRules, setScaleRules] = React.useState<GradeRule[]>(
    DEFAULT_GRADING_SCALE.map((r) => ({ ...r }))
  );

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = React.useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isDepartmentScoped) {
      setModDepartmentId(assignedDepartment?.id ?? "");
      setModIsCommon(false);
    }
  }, [isDepartmentScoped, assignedDepartment?.id]);

  const handleCreateModSemesterChange = (nextSemId: string) => {
    setModSemesterId(nextSemId);
    const sem = semesterMap.get(nextSemId);
    if (sem?.academic_year_id) {
      setModAcademicYearId(sem.academic_year_id);
    }
    if (!isDepartmentScoped && sem) {
      const scope = resolveModuleDefaultScope(sem.semester_number);
      setModIsCommon(scope.defaultIsCommon);
      if (scope.defaultIsCommon) {
        setModDepartmentId("");
      }
    }
  };

  const filteredModules = React.useMemo(() => {
    const query = modSearch.trim().toLowerCase();
    return modules.filter((m) => {
      if (!modShowArchived && m.is_archived) return false;
      if (modFilterSemId !== "all" && (m.semester_id ?? "") !== modFilterSemId) {
        return false;
      }
      const rowIsCommon =
        typeof m.is_common === "boolean" ? m.is_common : m.department_id === null;
      if (!isDepartmentScoped && modFilterDeptId !== "all") {
        if (modFilterDeptId === "common" && !rowIsCommon) return false;
        if (modFilterDeptId === "unassigned" && m.department_id !== null) return false;
        if (
          modFilterDeptId !== "common" &&
          modFilterDeptId !== "unassigned" &&
          m.department_id !== modFilterDeptId
        ) {
          return false;
        }
      }
      if (!query) return true;
      return (
        m.code.toLowerCase().includes(query) ||
        m.title.toLowerCase().includes(query) ||
        (m.description ?? "").toLowerCase().includes(query)
      );
    });
  }, [modules, modSearch, modFilterDeptId, modFilterSemId, modShowArchived, isDepartmentScoped]);

  const openEditDepartment = (dept: DepartmentItem) => {
    setEditingDepartment(dept);
    setEditDeptCode(dept.code);
    setEditDeptName(dept.name);
    setEditDeptCap(String(dept.capacity));
    setEditDeptHod(dept.hod_name ?? "");
    setEditDeptDesc(dept.description ?? "");
    setEditDeptActive(dept.is_active);
  };

  const openEditModule = (mod: ModuleItem) => {
    const resolvedType: ModuleType =
      mod.module_type ?? (mod.is_core === false ? "elective" : "core");
    const resolvedCommon =
      typeof mod.is_common === "boolean" ? mod.is_common : mod.department_id === null;
    setEditingModule(mod);
    setEditModCode(mod.code);
    setEditModTitle(mod.title);
    setEditModCredits(String(mod.credits));
    setEditModSemesterId(mod.semester_id ?? "");
    setEditModAcademicYearId(mod.academic_year_id ?? "");
    setEditModDepartmentId(isDepartmentScoped ? lockedDepartmentId : mod.department_id ?? "");
    setEditModIsCommon(isDepartmentScoped ? false : resolvedCommon);
    setEditModType(resolvedType);
    setEditModCountsTowardGpa(
      resolvedType === "non_gpa" ? false : (mod.counts_toward_gpa ?? true)
    );
    setEditModIsArchived(Boolean(mod.is_archived));
    setEditModDesc(mod.description ?? "");
  };

  const openEditSemester = (sem: SemesterItem) => {
    setEditingSemester(sem);
    setEditSemYearId(sem.academic_year_id ?? currentAcademicYear?.id ?? "");
    setEditSemNumber(String(sem.semester_number));
    setEditSemName(sem.name);
    const fallbackDates = computeStandardSemesterDates(
      academicYearMap.get(sem.academic_year_id ?? "")?.start_date ??
        currentAcademicYear?.start_date,
      sem.semester_number
    );
    setEditSemStart(sem.start_date ?? fallbackDates.start_date);
    setEditSemEnd(sem.end_date ?? fallbackDates.end_date);
    setEditSemStatus(sem.status ?? (sem.is_current ? "active" : "planned"));
    setEditSemCurrent(sem.is_current);
  };

  const openCreateGradingScale = () => {
    setEditingScale(null);
    setScaleName("");
    setScaleIsDefault(gradingScales.length === 0);
    setScaleRules(DEFAULT_GRADING_SCALE.map((r) => ({ ...r })));
    setScaleDialogOpen(true);
  };

  const openEditGradingScale = (scale: GradingScaleItem) => {
    setEditingScale(scale);
    setScaleName(scale.name);
    setScaleIsDefault(scale.is_default);
    setScaleRules(
      (scale.scale_rules ?? []).length > 0
        ? scale.scale_rules.map((r) => ({ ...r }))
        : DEFAULT_GRADING_SCALE.map((r) => ({ ...r }))
    );
    setScaleDialogOpen(true);
  };

  const openEditYear = (year: AcademicYearItem) => {
    setEditingYear(year);
    setEditYearName(year.name);
    setEditYearStart(year.start_date);
    setEditYearEnd(year.end_date);
    setEditYearCurrent(year.is_current);
  };

  const openDeleteDialog = (target: DeleteTarget) => {
    setDeleteError(null);
    setDeleteTarget(target);
  };

  const addDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind || isDepartmentScoped) return;
    const cap = Number(deptCap);
    if (!Number.isInteger(cap) || cap < 0) {
      toast.error("Capacity must be a non-negative whole number");
      return;
    }

    const code = deptCode.trim().toUpperCase();
    const name = deptName.trim();

    setSubmittingKind("department");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "department",
          code,
          name,
          capacity: cap,
          hod_name: deptHod.trim() || null,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create department"));
        return;
      }
      setDeptCode("");
      setDeptName("");
      setDeptCap("60");
      setDeptHod("");
      triggerSuccessFeedback({
        title: "Department Created",
        description: `${code} — ${name} has been added.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while creating department");
    } finally {
      setSubmittingKind(null);
    }
  };

  const saveDepartmentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDepartment || submittingKind || isDepartmentScoped) return;

    const cap = Number(editDeptCap);
    if (!Number.isInteger(cap) || cap < 0) {
      toast.error("Capacity must be a non-negative whole number");
      return;
    }

    const code = editDeptCode.trim().toUpperCase();
    const name = editDeptName.trim();

    setSubmittingKind("edit_department");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "department",
          id: editingDepartment.id,
          code,
          name,
          capacity: cap,
          hod_name: editDeptHod.trim() || null,
          description: editDeptDesc.trim(),
          is_active: editDeptActive,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to update department"));
        return;
      }
      setEditingDepartment(null);
      triggerSuccessFeedback({
        title: "Department Updated",
        description: `${code} — ${name} changes saved.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating department");
    } finally {
      setSubmittingKind(null);
    }
  };

  const toggleDepartmentActive = async (dept: DepartmentItem, closeDeleteOnSuccess = false) => {
    if (submittingKind || isDepartmentScoped) return;
    const nextActive = !dept.is_active;

    setSubmittingKind("toggle_department");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "department",
          id: dept.id,
          is_active: nextActive,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to update department status"));
        return;
      }
      if (closeDeleteOnSuccess) {
        setDeleteTarget(null);
        setDeleteError(null);
      }
      triggerSuccessFeedback({
        title: nextActive ? "Department Activated" : "Department Marked Inactive",
        description: `${dept.code} — ${dept.name}`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating department status");
    } finally {
      setSubmittingKind(null);
    }
  };

  const addModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind || !canManageModules) return;
    const credits = Number(modCredits);
    if (!Number.isFinite(credits) || credits <= 0 || credits > 30) {
      toast.error("Credits must be between 0.5 and 30");
      return;
    }

    const code = modCode.trim().toUpperCase();
    const title = modTitle.trim();
    const effectiveDeptId = isDepartmentScoped ? lockedDepartmentId : modDepartmentId;

    setSubmittingKind("module");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "module",
          code,
          title,
          credits,
          semester_id: modSemesterId || null,
          department_id: effectiveDeptId || null,
          is_core: modIsCore,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create module"));
        return;
      }
      setModCode("");
      setModTitle("");
      setModCredits("3");
      setModSemesterId(defaultSemesterId);
      setModDepartmentId(lockedDepartmentId);
      setModIsCore(true);
      triggerSuccessFeedback({
        title: "Module Created",
        description: `${code} — ${title} (${credits} cr)`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while creating module");
    } finally {
      setSubmittingKind(null);
    }
  };

  const saveModuleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModule || submittingKind || !canManageModules) return;

    const credits = Number(editModCredits);
    if (!Number.isFinite(credits) || credits <= 0 || credits > 30) {
      toast.error("Credits must be between 0.5 and 30");
      return;
    }

    const code = editModCode.trim().toUpperCase();
    const title = editModTitle.trim();
    const effectiveDeptId = isDepartmentScoped ? lockedDepartmentId : editModDepartmentId;

    setSubmittingKind("edit_module");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "module",
          id: editingModule.id,
          code,
          title,
          credits,
          semester_id: editModSemesterId || null,
          department_id: effectiveDeptId || null,
          is_core: editModIsCore,
          description: editModDesc.trim(),
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to update module"));
        return;
      }
      setEditingModule(null);
      triggerSuccessFeedback({
        title: "Module Updated",
        description: `${code} — ${title} changes saved.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating module");
    } finally {
      setSubmittingKind(null);
    }
  };

  const addAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingKind || isDepartmentScoped) return;
    if (!yearStart || !yearEnd || yearEnd < yearStart) {
      toast.error("End date must be on or after start date");
      return;
    }

    const name = yearName.trim();

    setSubmittingKind("academic_year");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "academic_year",
          name,
          start_date: yearStart,
          end_date: yearEnd,
          is_current: yearIsCurrent,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to create academic year"));
        return;
      }
      setYearName("");
      setYearStart("");
      setYearEnd("");
      setYearIsCurrent(false);
      triggerSuccessFeedback({
        title: "Academic Year Created",
        description: `${name} has been added.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while creating academic year");
    } finally {
      setSubmittingKind(null);
    }
  };

  const saveYearEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingYear || submittingKind || isDepartmentScoped) return;
    if (!editYearStart || !editYearEnd || editYearEnd < editYearStart) {
      toast.error("End date must be on or after start date");
      return;
    }

    const name = editYearName.trim();

    setSubmittingKind("edit_academic_year");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "academic_year",
          id: editingYear.id,
          name,
          start_date: editYearStart,
          end_date: editYearEnd,
          is_current: editYearCurrent,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to update academic year"));
        return;
      }
      setEditingYear(null);
      triggerSuccessFeedback({
        title: "Academic Year Updated",
        description: `${name} changes saved.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating academic year");
    } finally {
      setSubmittingKind(null);
    }
  };

  const setYearAsCurrent = async (year: AcademicYearItem) => {
    if (submittingKind || isDepartmentScoped || year.is_current) return;

    setSubmittingKind("set_current_year");
    try {
      const res = await fetch("/api/admin/academics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "academic_year",
          id: year.id,
          is_current: true,
        }),
      });
      if (!res.ok) {
        toast.error(await parseErrorMessage(res, "Failed to set current academic year"));
        return;
      }
      triggerSuccessFeedback({
        title: "Current Academic Year Updated",
        description: `${year.name} is now active.`,
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating academic year");
    } finally {
      setSubmittingKind(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || submittingKind) return;
    if (isDepartmentScoped && deleteTarget.kind !== "module") return;

    setSubmittingKind("delete");
    setDeleteError(null);
    try {
      const res = await fetch("/api/admin/academics", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: deleteTarget.kind,
          id: deleteTarget.id,
        }),
      });
      if (!res.ok) {
        const message = await parseErrorMessage(res, "Failed to delete record");
        setDeleteError(message);
        toast.error(message);
        return;
      }

      const deletedLabel = deleteTarget.label;
      const entityTitle =
        deleteTarget.kind === "department"
          ? "Department Deleted"
          : deleteTarget.kind === "module"
            ? "Module Deleted"
            : "Academic Year Deleted";

      setDeleteTarget(null);
      setDeleteError(null);
      triggerSuccessFeedback({
        title: entityTitle,
        description: `${deletedLabel} has been removed.`,
      });
      router.refresh();
    } catch {
      const message = "Network error while deleting record";
      setDeleteError(message);
      toast.error(message);
    } finally {
      setSubmittingKind(null);
    }
  };

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Departments & Capacities</CardTitle>
                <CardDescription>
                  Used for student assignment and department selection cycles
                </CardDescription>
              </div>
              {isDepartmentScoped && (
                <Badge variant="outline" className="gap-1 text-xs">
                  <Lock className="h-3 w-3" aria-hidden="true" /> Read-only
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isDepartmentScoped && (
              <form
                onSubmit={addDepartment}
                className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(0,1.5fr)]"
              >
                <Input
                  required
                  aria-label="Department code"
                  placeholder="Code (e.g. CSE)"
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  className="w-full min-w-0"
                />
                <Input
                  required
                  aria-label="Department name"
                  placeholder="Department Name"
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  className="w-full min-w-0"
                />
                <Input
                  type="number"
                  min={0}
                  aria-label="Department capacity"
                  placeholder="Cap"
                  value={deptCap}
                  onChange={(e) => setDeptCap(e.target.value)}
                  className="w-full min-w-0"
                />
                <Input
                  aria-label="Head of Department"
                  placeholder="HOD (optional)"
                  value={deptHod}
                  onChange={(e) => setDeptHod(e.target.value)}
                  className="w-full min-w-0 sm:max-w-40"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={submittingKind !== null}
                  className="justify-self-start sm:col-span-2"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                  {submittingKind === "department" ? "Adding..." : "Add"}
                </Button>
              </form>
            )}

            {departments.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
                No departments configured yet.
              </p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pb-2 pr-0.5">
                {departments.map((d) => {
                  const isOwnDept = isDepartmentScoped && assignedDepartment?.id === d.id;
                  return (
                    <div
                      key={d.id}
                      className="grid min-w-0 grid-cols-1 gap-2 rounded-md border px-3 py-2 text-sm xl:grid-cols-[minmax(0,1fr)_auto]"
                    >
                      <div className="min-w-0">
                        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1">
                          <span className="pt-0.5 font-mono text-xs font-semibold">{d.code}</span>
                          <span className="min-w-0 break-words font-medium">{d.name}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={d.is_active ? "default" : "secondary"} className="text-xs">
                              {d.is_active ? "Active" : "Inactive"}
                            </Badge>
                            {isOwnDept && (
                              <Badge variant="outline" className="text-xs">
                                Assigned
                              </Badge>
                            )}
                          </div>
                          {(d.hod_name || d.description) && (
                            <p className="col-span-3 mt-0.5 min-w-0 break-words text-xs text-muted-foreground">
                              {d.hod_name ? `HOD: ${d.hod_name}` : ""}
                              {d.hod_name && d.description ? " · " : ""}
                              {d.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex min-w-0 items-center justify-start gap-1.5 xl:justify-end">
                        <Badge variant="secondary">Cap: {d.capacity}</Badge>
                        {!isDepartmentScoped && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={
                                d.is_active
                                  ? `Mark ${d.code} inactive`
                                  : `Activate ${d.code}`
                              }
                              title={d.is_active ? "Mark Inactive" : "Activate"}
                              disabled={submittingKind !== null}
                              onClick={() => void toggleDepartmentActive(d)}
                              className="h-8 px-2"
                            >
                              <Power
                                className={`h-3.5 w-3.5 ${
                                  d.is_active
                                    ? "text-emerald-700 dark:text-emerald-300"
                                    : "text-muted-foreground"
                                }`}
                                aria-hidden="true"
                              />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit department ${d.code}`}
                              disabled={submittingKind !== null}
                              onClick={() => openEditDepartment(d)}
                              className="h-8 px-2"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete department ${d.code}`}
                              disabled={submittingKind !== null}
                              onClick={() =>
                                openDeleteDialog({
                                  kind: "department",
                                  id: d.id,
                                  label: `${d.code} — ${d.name}`,
                                  isActive: d.is_active,
                                })
                              }
                              className="h-8 px-2 text-destructive hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Academic Modules</CardTitle>
                <CardDescription>
                  Course modules and credit weights for GPA calculation
                </CardDescription>
              </div>
              {isDepartmentScoped && assignedDepartment && (
                <Badge variant="secondary" className="gap-1 text-xs">
                  <Lock className="h-3 w-3" aria-hidden="true" /> {assignedDepartment.code}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManageModules ? (
              <form onSubmit={addModule} className="space-y-2">
                <div className="flex flex-wrap gap-2">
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
                </div>
                <div className="flex flex-wrap items-center gap-2">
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

                  {isDepartmentScoped && assignedDepartment ? (
                    <div
                      aria-label="Department"
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input/90 bg-muted/40 px-3 text-sm text-muted-foreground"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {assignedDepartment.code} — {assignedDepartment.name}
                      </span>
                    </div>
                  ) : (
                    <select
                      aria-label="Department"
                      value={modDepartmentId}
                      onChange={(e) => setModDepartmentId(e.target.value)}
                      className="h-9 rounded-md border border-input/90 bg-background/85 px-2.5 text-sm shadow-sm aurora-ring"
                    >
                      <option value="">All / Shared Department</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <label className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={modIsCore}
                      onChange={(e) => setModIsCore(e.target.checked)}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    Core module
                  </label>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={submittingKind !== null}
                    className="ml-auto"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                    {submittingKind === "module" ? "Adding..." : "Add"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                Assign a department to this representative account before creating or modifying modules.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[160px] flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Filter modules"
                  placeholder="Search module code or title..."
                  value={modSearch}
                  onChange={(e) => setModSearch(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              {!isDepartmentScoped && (
                <select
                  aria-label="Filter modules by department"
                  value={modFilterDeptId}
                  onChange={(e) => setModFilterDeptId(e.target.value)}
                  className="h-8 rounded-md border border-input/90 bg-background/85 px-2 text-xs shadow-sm aurora-ring"
                >
                  <option value="all">All Departments</option>
                  <option value="unassigned">Shared / Unassigned</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {filteredModules.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
                {modules.length === 0
                  ? "No modules configured yet."
                  : "No modules match your current filter."}
              </p>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto pr-0.5">
                {filteredModules.map((m) => {
                  const dept = m.department_id ? departmentMap.get(m.department_id) : null;
                  const sem = m.semester_id ? semesterMap.get(m.semester_id) : null;

                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold">{m.code}</span>
                          <span className="truncate font-medium">{m.title}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <Badge variant="secondary" className="text-xs">
                            {dept ? dept.code : "Shared"}
                          </Badge>
                          {sem && (
                            <Badge variant="outline" className="text-xs">
                              {sem.name}
                            </Badge>
                          )}
                          <Badge variant="outline" className="text-xs">
                            {m.is_core ? "Core" : "Elective"}
                          </Badge>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge variant="outline">{m.credits} cr</Badge>
                        {canManageModules && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit module ${m.code}`}
                              disabled={submittingKind !== null}
                              onClick={() => openEditModule(m)}
                              className="h-8 px-2"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete module ${m.code}`}
                              disabled={submittingKind !== null}
                              onClick={() =>
                                openDeleteDialog({
                                  kind: "module",
                                  id: m.id,
                                  label: `${m.code} — ${m.title}`,
                                })
                              }
                              className="h-8 px-2 text-destructive hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Academic Years</CardTitle>
                <CardDescription>
                  Define academic cycles and designate the active academic year
                </CardDescription>
              </div>
              {isDepartmentScoped && (
                <Badge variant="outline" className="gap-1 text-xs">
                  <Lock className="h-3 w-3" aria-hidden="true" /> Read-only
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isDepartmentScoped && (
              <form onSubmit={addAcademicYear} className="flex flex-wrap items-center gap-2">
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
                <label className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={yearIsCurrent}
                    onChange={(e) => setYearIsCurrent(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  Set as current
                </label>
                <Button type="submit" size="sm" disabled={submittingKind !== null}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                  {submittingKind === "academic_year" ? "Adding..." : "Add Year"}
                </Button>
              </form>
            )}

            {academicYears.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/70 py-6 text-center text-xs text-muted-foreground">
                No academic years configured yet.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {academicYears.map((y) => (
                  <div
                    key={y.id}
                    className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{y.name}</span>
                        {y.is_current && (
                          <Badge variant="default" className="text-xs">
                            Current
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {y.start_date} → {y.end_date}
                      </p>
                    </div>

                    {!isDepartmentScoped && (
                      <div className="flex shrink-0 items-center gap-1">
                        {!y.is_current && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Set ${y.name} as current academic year`}
                            disabled={submittingKind !== null}
                            onClick={() => void setYearAsCurrent(y)}
                            className="h-8 gap-1 px-2 text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Set Current
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit academic year ${y.name}`}
                          disabled={submittingKind !== null}
                          onClick={() => openEditYear(y)}
                          className="h-8 px-2"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete academic year ${y.name}`}
                          disabled={submittingKind !== null}
                          onClick={() =>
                            openDeleteDialog({
                              kind: "academic_year",
                              id: y.id,
                              label: y.name,
                            })
                          }
                          className="h-8 px-2 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Department Dialog */}
      <Dialog
        open={Boolean(editingDepartment)}
        onOpenChange={(open) => {
          if (!open && submittingKind !== "edit_department") {
            setEditingDepartment(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Department</DialogTitle>
            <DialogDescription>
              Update department metadata, capacity, or active status.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveDepartmentEdit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="edit-dept-code" className="text-xs font-medium">
                  Department Code
                </label>
                <Input
                  id="edit-dept-code"
                  required
                  value={editDeptCode}
                  onChange={(e) => setEditDeptCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-dept-cap" className="text-xs font-medium">
                  Capacity
                </label>
                <Input
                  id="edit-dept-cap"
                  type="number"
                  min={0}
                  required
                  value={editDeptCap}
                  onChange={(e) => setEditDeptCap(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-dept-name" className="text-xs font-medium">
                Department Name
              </label>
              <Input
                id="edit-dept-name"
                required
                value={editDeptName}
                onChange={(e) => setEditDeptName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-dept-hod" className="text-xs font-medium">
                Head of Department
              </label>
              <Input
                id="edit-dept-hod"
                placeholder="Optional"
                value={editDeptHod}
                onChange={(e) => setEditDeptHod(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-dept-desc" className="text-xs font-medium">
                Description
              </label>
              <textarea
                id="edit-dept-desc"
                rows={3}
                value={editDeptDesc}
                onChange={(e) => setEditDeptDesc(e.target.value)}
                className="w-full rounded-md border border-input/90 bg-background/85 px-3 py-2 text-sm shadow-sm aurora-ring"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editDeptActive}
                onChange={(e) => setEditDeptActive(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Department is active for allocations and preferences
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submittingKind !== null}
                onClick={() => setEditingDepartment(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submittingKind !== null}>
                {submittingKind === "edit_department" ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Module Dialog */}
      <Dialog
        open={Boolean(editingModule)}
        onOpenChange={(open) => {
          if (!open && submittingKind !== "edit_module") {
            setEditingModule(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Academic Module</DialogTitle>
            <DialogDescription>
              Update module details, credits, semester, or department assignment.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveModuleEdit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="edit-mod-code" className="text-xs font-medium">
                  Module Code
                </label>
                <Input
                  id="edit-mod-code"
                  required
                  value={editModCode}
                  onChange={(e) => setEditModCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-mod-credits" className="text-xs font-medium">
                  Credits
                </label>
                <Input
                  id="edit-mod-credits"
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="30"
                  required
                  value={editModCredits}
                  onChange={(e) => setEditModCredits(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-mod-title" className="text-xs font-medium">
                Module Title
              </label>
              <Input
                id="edit-mod-title"
                required
                value={editModTitle}
                onChange={(e) => setEditModTitle(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="edit-mod-semester" className="text-xs font-medium">
                  Semester
                </label>
                <select
                  id="edit-mod-semester"
                  value={editModSemesterId}
                  onChange={(e) => setEditModSemesterId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-2.5 text-sm shadow-sm aurora-ring"
                >
                  <option value="">No Semester</option>
                  {semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-mod-dept" className="text-xs font-medium">
                  Department
                </label>
                {isDepartmentScoped && assignedDepartment ? (
                  <div
                    id="edit-mod-dept"
                    className="flex h-9 items-center gap-1.5 rounded-md border border-input/90 bg-muted/40 px-3 text-sm text-muted-foreground"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="truncate">
                      {assignedDepartment.code} — {assignedDepartment.name}
                    </span>
                  </div>
                ) : (
                  <select
                    id="edit-mod-dept"
                    value={editModDepartmentId}
                    onChange={(e) => setEditModDepartmentId(e.target.value)}
                    className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-2.5 text-sm shadow-sm aurora-ring"
                  >
                    <option value="">All / Shared Department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-mod-desc" className="text-xs font-medium">
                Description
              </label>
              <textarea
                id="edit-mod-desc"
                rows={3}
                value={editModDesc}
                onChange={(e) => setEditModDesc(e.target.value)}
                className="w-full rounded-md border border-input/90 bg-background/85 px-3 py-2 text-sm shadow-sm aurora-ring"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editModIsCore}
                onChange={(e) => setEditModIsCore(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Core module
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submittingKind !== null}
                onClick={() => setEditingModule(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submittingKind !== null}>
                {submittingKind === "edit_module" ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Academic Year Dialog */}
      <Dialog
        open={Boolean(editingYear)}
        onOpenChange={(open) => {
          if (!open && submittingKind !== "edit_academic_year") {
            setEditingYear(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Academic Year</DialogTitle>
            <DialogDescription>
              Update academic year label, date boundaries, or active status.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveYearEdit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="edit-year-name" className="text-xs font-medium">
                Academic Year Name
              </label>
              <Input
                id="edit-year-name"
                required
                value={editYearName}
                onChange={(e) => setEditYearName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="edit-year-start" className="text-xs font-medium">
                  Start Date
                </label>
                <Input
                  id="edit-year-start"
                  type="date"
                  required
                  value={editYearStart}
                  onChange={(e) => setEditYearStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-year-end" className="text-xs font-medium">
                  End Date
                </label>
                <Input
                  id="edit-year-end"
                  type="date"
                  required
                  min={editYearStart || undefined}
                  value={editYearEnd}
                  onChange={(e) => setEditYearEnd(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editYearCurrent}
                onChange={(e) => setEditYearCurrent(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Set as current academic year
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submittingKind !== null}
                onClick={() => setEditingYear(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submittingKind !== null}>
                {submittingKind === "edit_academic_year" ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Guarded Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && submittingKind !== "delete" && submittingKind !== "toggle_department") {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              Confirm Deletion
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete{" "}
              <span className="font-semibold text-foreground">{deleteTarget?.label}</span>?
              Records referenced by existing academic or student data cannot be deleted.
            </DialogDescription>
          </DialogHeader>

          {deleteError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {deleteError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submittingKind !== null}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>

            {deleteTarget?.kind === "department" &&
              deleteError &&
              deleteTarget.isActive &&
              (() => {
                const dept = departments.find((d) => d.id === deleteTarget.id);
                if (!dept) return null;
                return (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={submittingKind !== null}
                    onClick={() => void toggleDepartmentActive(dept, true)}
                  >
                    {submittingKind === "toggle_department"
                      ? "Updating..."
                      : "Mark Inactive Instead"}
                  </Button>
                );
              })()}

            <Button
              type="button"
              variant="destructive"
              disabled={submittingKind !== null}
              onClick={() => void confirmDelete()}
            >
              {submittingKind === "delete" ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
