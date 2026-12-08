"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  Plus,
  Upload,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Eye,
  Pencil,
  Trash2,
  FileSpreadsheet,
  Users,
  X,
  FilterX,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CsvImportWizard } from "@/components/admin/csv-import-wizard";
import {
  triggerFailureFeedback,
  triggerSuccessFeedback,
} from "@/components/ui/success-feedback";
import type {
  Department,
  Student,
  StudentCustomFieldDefinition,
  StudentImportBatch,
  StudentImportMapping,
  StudentStatus,
  VerificationStatus,
} from "@/types/database";

export type StudentSortField =
  | "registration_number"
  | "full_name"
  | "created_at"
  | "district";

interface Props {
  initialStudents: Student[];
  departments: Department[];
  customFields?: StudentCustomFieldDefinition[];
  savedMappings?: StudentImportMapping[];
  districts?: string[];
  genders?: string[];
  importHistory: Array<
    Pick<
      StudentImportBatch,
      | "id"
      | "filename"
      | "total_rows"
      | "imported_rows"
      | "duplicate_rows"
      | "error_rows"
      | "created_at"
    > &
      Partial<Pick<StudentImportBatch, "updated_rows" | "status" | "mapping_name">>
  >;
  canCreate?: boolean;
  canEdit: boolean;
  canImportExport: boolean;
  isDepartmentScoped?: boolean;
  assignedDepartmentId?: string | null;
  totalCount?: number;
  currentPage?: number;
  pageSize?: number;
  initialSearch?: string;
  initialStatus?: string;
  initialDept?: string;
  initialDistrict?: string;
  initialGender?: string;
  initialSortField?: StudentSortField;
  initialSortAsc?: boolean;
}

const DEFAULT_PAGE_SIZE = 20;
const NO_DEPARTMENT_SENTINEL = "__none__";
const UNSET_SELECT_SENTINEL = "__unset__";
const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMPORT_EXT_RE = /\.(csv|xlsx|xls)$/i;

interface StudentFormState {
  registration_number: string;
  student_id: string;
  index_number: string;
  name_with_initials: string;
  full_name: string;
  good_name: string;
  email: string;
  personal_email: string;
  nic_normalized: string;
  date_of_birth: string;
  gender: string;
  district: string;
  school: string;
  z_score: string;
  phone: string;
  whatsapp: string;
  guardian_name: string;
  guardian_phone: string;
  address: string;
  emergency_contact: string;
  bio: string;
  department_id: string;
  status: StudentStatus;
  verification_status: VerificationStatus;
  custom_fields: Record<string, string>;
}

function createEmptyFormState(defaultDepartmentId = ""): StudentFormState {
  return {
    registration_number: "",
    student_id: "",
    index_number: "",
    name_with_initials: "",
    full_name: "",
    good_name: "",
    email: "",
    personal_email: "",
    nic_normalized: "",
    date_of_birth: "",
    gender: "",
    district: "",
    school: "",
    z_score: "",
    phone: "",
    whatsapp: "",
    guardian_name: "",
    guardian_phone: "",
    address: "",
    emergency_contact: "",
    bio: "",
    department_id: defaultDepartmentId,
    status: "active",
    verification_status: "verified",
    custom_fields: {},
  };
}

function formStateFromStudent(
  student: Student,
  customFields: StudentCustomFieldDefinition[]
): StudentFormState {
  const cfValues: Record<string, string> = {};
  const rawCustom = student.custom_fields ?? {};
  for (const def of customFields) {
    const val = rawCustom[def.key];
    if (val === undefined || val === null) {
      cfValues[def.key] = "";
    } else if (typeof val === "boolean") {
      cfValues[def.key] = val ? "true" : "false";
    } else {
      cfValues[def.key] = String(val);
    }
  }

  return {
    registration_number: student.registration_number,
    student_id: student.student_id ?? "",
    index_number: student.index_number ?? "",
    name_with_initials: student.name_with_initials ?? "",
    full_name: student.full_name,
    good_name: student.good_name ?? "",
    email: student.email ?? "",
    personal_email: student.personal_email ?? "",
    nic_normalized: student.nic_normalized ?? "",
    date_of_birth: student.date_of_birth ?? "",
    gender: student.gender ?? "",
    district: student.district ?? "",
    school: student.school ?? "",
    z_score:
      student.z_score !== null && student.z_score !== undefined
        ? String(student.z_score)
        : "",
    phone: student.phone ?? "",
    whatsapp: student.whatsapp ?? "",
    guardian_name: student.guardian_name ?? "",
    guardian_phone: student.guardian_phone ?? "",
    address: student.address ?? "",
    emergency_contact: student.emergency_contact ?? "",
    bio: student.bio ?? "",
    department_id: student.department_id ?? "",
    status: student.status,
    verification_status: student.verification_status,
    custom_fields: cfValues,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const tokens = React.useMemo(
    () =>
      Array.from(
        new Set(
          query
            .trim()
            .replace(/\s+/g, " ")
            .split(" ")
            .map((t) => t.trim())
            .filter((t) => t.length >= 2)
        )
      ),
    [query]
  );

  if (!text || tokens.length === 0) {
    return <>{text}</>;
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = tokens.some(
          (tok) => part.toLowerCase() === tok.toLowerCase()
        );
        return isMatch ? (
          <mark
            key={idx}
            className="rounded bg-aurora-cyan/20 px-0.5 font-semibold text-foreground"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </>
  );
}

function formatCustomFieldDisplay(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function StudentsManager({
  initialStudents,
  departments,
  customFields = [],
  savedMappings = [],
  districts: providedDistricts,
  genders: providedGenders,
  importHistory,
  canCreate,
  canEdit,
  canImportExport,
  isDepartmentScoped = false,
  assignedDepartmentId = null,
  totalCount,
  currentPage = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  initialSearch = "",
  initialStatus = "all",
  initialDept = "all",
  initialDistrict = "all",
  initialGender = "all",
  initialSortField = "registration_number",
  initialSortAsc = true,
}: Props) {
  const router = useRouter();
  const effectiveCanCreate = canCreate ?? canEdit;
  const isServerPaginated = typeof totalCount === "number";
  const lockedDepartmentId =
    isDepartmentScoped && assignedDepartmentId ? assignedDepartmentId : null;
  const assignedDepartmentObj = React.useMemo(
    () =>
      lockedDepartmentId
        ? departments.find((d) => d.id === lockedDepartmentId) ?? null
        : null,
    [departments, lockedDepartmentId]
  );

  const [students, setStudents] = React.useState<Student[]>(initialStudents);
  const [search, setSearch] = React.useState(initialSearch);
  const [statusFilter, setStatusFilter] = React.useState(initialStatus);
  const [deptFilter, setDeptFilter] = React.useState(lockedDepartmentId ?? initialDept);
  const [districtFilter, setDistrictFilter] = React.useState(initialDistrict);
  const [genderFilter, setGenderFilter] = React.useState(initialGender);
  const [sortField, setSortField] = React.useState<StudentSortField>(initialSortField);
  const [sortAsc, setSortAsc] = React.useState(initialSortAsc);
  const [page, setPage] = React.useState(currentPage);

  const [importWizardOpen, setImportWizardOpen] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const quickFileInputRef = React.useRef<HTMLInputElement>(null);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingStudent, setEditingStudent] = React.useState<Student | null>(null);
  const [formState, setFormState] = React.useState<StudentFormState>(() =>
    createEmptyFormState(lockedDepartmentId ?? "")
  );
  const [saving, setSaving] = React.useState(false);

  const [detailStudent, setDetailStudent] = React.useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = React.useState<Student | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    setStudents(initialStudents);
  }, [initialStudents]);

  React.useEffect(() => {
    if (isServerPaginated) {
      setPage(currentPage);
    }
  }, [isServerPaginated, currentPage]);

  const districtOptions = React.useMemo(() => {
    if (providedDistricts && providedDistricts.length > 0) return providedDistricts;
    const set = new Set<string>();
    for (const s of students) {
      const d = s.district?.trim();
      if (d) set.add(d);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [providedDistricts, students]);

  const genderOptions = React.useMemo(() => {
    if (providedGenders && providedGenders.length > 0) return providedGenders;
    const set = new Set<string>(["Male", "Female", "Other"]);
    for (const s of students) {
      const g = s.gender?.trim();
      if (g) set.add(g);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [providedGenders, students]);

  const navigateWithParams = React.useCallback(
    (overrides: {
      page?: number;
      q?: string;
      status?: string;
      dept?: string;
      district?: string;
      gender?: string;
      sort?: StudentSortField;
      asc?: boolean;
    }) => {
      if (!isServerPaginated) return;
      const nextPage = overrides.page ?? page;
      const nextQ = (overrides.q ?? search).trim().replace(/\s+/g, " ");
      const nextStatus = overrides.status ?? statusFilter;
      const nextDept = lockedDepartmentId ?? (overrides.dept ?? deptFilter);
      const nextDistrict = overrides.district ?? districtFilter;
      const nextGender = overrides.gender ?? genderFilter;
      const nextSort = overrides.sort ?? sortField;
      const nextAsc = overrides.asc ?? sortAsc;

      const params = new URLSearchParams();
      if (nextPage > 1) params.set("page", String(nextPage));
      if (nextQ) params.set("q", nextQ);
      if (nextStatus !== "all") params.set("status", nextStatus);
      if (!lockedDepartmentId && nextDept !== "all") params.set("dept", nextDept);
      if (nextDistrict !== "all") params.set("district", nextDistrict);
      if (nextGender !== "all") params.set("gender", nextGender);
      if (nextSort !== "registration_number") params.set("sort", nextSort);
      if (!nextAsc) params.set("dir", "desc");

      const qs = params.toString();
      router.push(qs ? `/admin/students?${qs}` : "/admin/students", { scroll: false });
    },
    [
      isServerPaginated,
      lockedDepartmentId,
      page,
      search,
      statusFilter,
      deptFilter,
      districtFilter,
      genderFilter,
      sortField,
      sortAsc,
      router,
    ]
  );

  // Debounce server-side search queries (300ms) when typing
  const initialRenderRef = React.useRef(true);
  React.useEffect(() => {
    if (!isServerPaginated) return;
    if (initialRenderRef.current) {
      initialRenderRef.current = false;
      return;
    }
    const normalizedCurrent = search.trim().replace(/\s+/g, " ");
    const normalizedInitial = initialSearch.trim().replace(/\s+/g, " ");
    if (normalizedCurrent === normalizedInitial) return;
    const handle = setTimeout(() => {
      navigateWithParams({ q: normalizedCurrent, page: 1 });
    }, 300);
    return () => clearTimeout(handle);
  }, [search, isServerPaginated, initialSearch, navigateWithParams]);

  const clientFiltered = React.useMemo(() => {
    if (isServerPaginated) return students;
    const q = search.trim().replace(/\s+/g, " ").toLowerCase();
    const tokens = q ? q.split(" ").filter(Boolean) : [];
    return students
      .filter((s) => {
        if (statusFilter !== "all" && s.status !== statusFilter) return false;
        if (deptFilter !== "all" && s.department_id !== deptFilter) return false;
        if (districtFilter !== "all" && (s.district ?? "") !== districtFilter) return false;
        if (genderFilter !== "all" && (s.gender ?? "") !== genderFilter) return false;
        if (tokens.length === 0) return true;
        const haystack = [
          s.registration_number,
          s.student_id,
          s.index_number,
          s.name_with_initials,
          s.full_name,
          s.good_name,
          s.email,
          s.phone,
          s.whatsapp,
          s.district,
          s.school,
          s.nic_normalized,
          s.search_text,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .sort((a, b) => {
        const valA = String(a[sortField] ?? "");
        const valB = String(b[sortField] ?? "");
        const cmp = valA.localeCompare(valB);
        return sortAsc ? cmp : -cmp;
      });
  }, [
    isServerPaginated,
    students,
    search,
    statusFilter,
    deptFilter,
    districtFilter,
    genderFilter,
    sortField,
    sortAsc,
  ]);

  const effectiveTotal = isServerPaginated
    ? (totalCount ?? students.length)
    : clientFiltered.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));
  const clampedPage = Math.min(Math.max(1, page), totalPages);
  const paginated = isServerPaginated
    ? students
    : clientFiltered.slice((clampedPage - 1) * pageSize, clampedPage * pageSize);

  React.useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
      if (isServerPaginated) {
        navigateWithParams({ page: totalPages });
      }
    }
  }, [page, totalPages, isServerPaginated, navigateWithParams]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      statusFilter !== "all" ||
      (!lockedDepartmentId && deptFilter !== "all") ||
      districtFilter !== "all" ||
      genderFilter !== "all" ||
      sortField !== "registration_number" ||
      !sortAsc
  );

  const handleClearAllFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setDeptFilter(lockedDepartmentId ?? "all");
    setDistrictFilter("all");
    setGenderFilter("all");
    setSortField("registration_number");
    setSortAsc(true);
    setPage(1);
    navigateWithParams({
      q: "",
      status: "all",
      dept: lockedDepartmentId ?? "all",
      district: "all",
      gender: "all",
      sort: "registration_number",
      asc: true,
      page: 1,
    });
  };

  const openCreateModal = () => {
    setEditingStudent(null);
    setFormState(createEmptyFormState(lockedDepartmentId ?? ""));
    setFormOpen(true);
  };

  const openEditModal = (student: Student) => {
    setEditingStudent(student);
    setFormState(formStateFromStudent(student, customFields));
    setFormOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);

    try {
      const zScoreTrimmed = formState.z_score.trim();
      let parsedZScore: number | null = null;
      if (zScoreTrimmed) {
        const num = Number(zScoreTrimmed);
        if (!Number.isFinite(num)) {
          toast.error("Z-Score must be a valid number.");
          setSaving(false);
          return;
        }
        const rounded = Math.round(num * 10000) / 10000;
        if (rounded >= 100 || rounded <= -100) {
          toast.error("Z-Score must be strictly between -100 and 100.");
          setSaving(false);
          return;
        }
        parsedZScore = Object.is(rounded, -0) ? 0 : rounded;
      }

      const effectiveDepartmentId =
        lockedDepartmentId ?? (formState.department_id || null);

      let bodyPayload: Record<string, unknown>;

      if (editingStudent) {
        const changedFields: Record<string, unknown> = {};

        const nextRegNo = formState.registration_number.trim().toUpperCase();
        const prevRegNo = (editingStudent.registration_number ?? "").trim().toUpperCase();
        if (nextRegNo !== prevRegNo) changedFields.registration_number = nextRegNo;

        const nextStudentId = formState.student_id.trim().toUpperCase() || null;
        const prevStudentId = (editingStudent.student_id ?? "").trim().toUpperCase() || null;
        if (nextStudentId !== prevStudentId) changedFields.student_id = nextStudentId;

        const nextIndexNo = formState.index_number.trim() || null;
        const prevIndexNo = (editingStudent.index_number ?? "").trim() || null;
        if (nextIndexNo !== prevIndexNo) changedFields.index_number = nextIndexNo;

        const nextInitials = formState.name_with_initials.trim() || null;
        const prevInitials = (editingStudent.name_with_initials ?? "").trim() || null;
        if (nextInitials !== prevInitials) changedFields.name_with_initials = nextInitials;

        const nextFullName = formState.full_name.trim();
        const prevFullName = (editingStudent.full_name ?? "").trim();
        if (nextFullName !== prevFullName) changedFields.full_name = nextFullName;

        const nextGoodName = formState.good_name.trim() || null;
        const prevGoodName = (editingStudent.good_name ?? "").trim() || null;
        if (nextGoodName !== prevGoodName) changedFields.good_name = nextGoodName;

        const nextEmail = formState.email.trim().toLowerCase() || null;
        const prevEmail = (editingStudent.email ?? "").trim().toLowerCase() || null;
        if (nextEmail !== prevEmail) changedFields.email = nextEmail;

        const nextPersonalEmail = formState.personal_email.trim().toLowerCase() || null;
        const prevPersonalEmail =
          (editingStudent.personal_email ?? "").trim().toLowerCase() || null;
        if (nextPersonalEmail !== prevPersonalEmail) {
          changedFields.personal_email = nextPersonalEmail;
        }

        const nextNic = formState.nic_normalized.trim() || null;
        const prevNic = (editingStudent.nic_normalized ?? "").trim() || null;
        if (nextNic !== prevNic) changedFields.nic_normalized = nextNic;

        const nextDob = formState.date_of_birth.trim() || null;
        const prevDob = (editingStudent.date_of_birth ?? "").trim() || null;
        if (nextDob !== prevDob) changedFields.date_of_birth = nextDob;

        const nextGender = formState.gender.trim() || null;
        const prevGender = (editingStudent.gender ?? "").trim() || null;
        if (nextGender !== prevGender) changedFields.gender = nextGender;

        const nextDistrict = formState.district.trim() || null;
        const prevDistrict = (editingStudent.district ?? "").trim() || null;
        if (nextDistrict !== prevDistrict) changedFields.district = nextDistrict;

        const nextSchool = formState.school.trim() || null;
        const prevSchool = (editingStudent.school ?? "").trim() || null;
        if (nextSchool !== prevSchool) changedFields.school = nextSchool;

        const prevZScore =
          editingStudent.z_score !== null && editingStudent.z_score !== undefined
            ? Math.round(Number(editingStudent.z_score) * 10000) / 10000
            : null;
        if (parsedZScore !== prevZScore) changedFields.z_score = parsedZScore;

        const nextPhone = formState.phone.trim() || null;
        const prevPhone = (editingStudent.phone ?? "").trim() || null;
        if (nextPhone !== prevPhone) changedFields.phone = nextPhone;

        const nextWhatsapp = formState.whatsapp.trim() || null;
        const prevWhatsapp = (editingStudent.whatsapp ?? "").trim() || null;
        if (nextWhatsapp !== prevWhatsapp) changedFields.whatsapp = nextWhatsapp;

        const nextGuardianName = formState.guardian_name.trim() || null;
        const prevGuardianName = (editingStudent.guardian_name ?? "").trim() || null;
        if (nextGuardianName !== prevGuardianName) {
          changedFields.guardian_name = nextGuardianName;
        }

        const nextGuardianPhone = formState.guardian_phone.trim() || null;
        const prevGuardianPhone = (editingStudent.guardian_phone ?? "").trim() || null;
        if (nextGuardianPhone !== prevGuardianPhone) {
          changedFields.guardian_phone = nextGuardianPhone;
        }

        const nextAddress = formState.address.trim() || null;
        const prevAddress = (editingStudent.address ?? "").trim() || null;
        if (nextAddress !== prevAddress) changedFields.address = nextAddress;

        const nextEmergency = formState.emergency_contact.trim() || null;
        const prevEmergency = (editingStudent.emergency_contact ?? "").trim() || null;
        if (nextEmergency !== prevEmergency) changedFields.emergency_contact = nextEmergency;

        const prevBio = editingStudent.bio ?? "";
        if (formState.bio !== prevBio) changedFields.bio = formState.bio;

        const prevDepartmentId = editingStudent.department_id ?? null;
        if (effectiveDepartmentId !== prevDepartmentId) {
          changedFields.department_id = effectiveDepartmentId;
        }

        if (formState.status !== editingStudent.status) {
          changedFields.status = formState.status;
        }

        if (formState.verification_status !== editingStudent.verification_status) {
          changedFields.verification_status = formState.verification_status;
        }

        const changedCustomFields: Record<string, string | number | boolean | null> = {};
        const prevCustom = editingStudent.custom_fields ?? {};
        for (const def of customFields) {
          const raw = (formState.custom_fields[def.key] ?? "").trim();
          const prevRaw = prevCustom[def.key];
          const prevWasEmpty =
            prevRaw === undefined || prevRaw === null || String(prevRaw).trim() === "";

          if (!raw) {
            if (!prevWasEmpty) {
              changedCustomFields[def.key] = null;
            }
            continue;
          }

          if (def.field_type === "number") {
            const num = Number(raw);
            if (!Number.isFinite(num)) {
              toast.error(`"${def.label}" must be a valid number.`);
              setSaving(false);
              return;
            }
            const prevNum = prevWasEmpty ? Number.NaN : Number(prevRaw);
            if (prevWasEmpty || !Number.isFinite(prevNum) || num !== prevNum) {
              changedCustomFields[def.key] = num;
            }
          } else if (def.field_type === "boolean") {
            const nextBool = raw === "true";
            const prevBool =
              typeof prevRaw === "boolean"
                ? prevRaw
                : String(prevRaw ?? "").toLowerCase() === "true";
            if (prevWasEmpty || nextBool !== prevBool) {
              changedCustomFields[def.key] = nextBool;
            }
          } else {
            const prevStr = prevWasEmpty ? "" : String(prevRaw).trim();
            if (raw !== prevStr) {
              changedCustomFields[def.key] = raw;
            }
          }
        }

        if (Object.keys(changedCustomFields).length > 0) {
          changedFields.custom_fields = changedCustomFields;
        }

        if (Object.keys(changedFields).length === 0) {
          toast.info("No changes to save.");
          setFormOpen(false);
          setEditingStudent(null);
          setFormState(createEmptyFormState(lockedDepartmentId ?? ""));
          setSaving(false);
          return;
        }

        bodyPayload = {
          id: editingStudent.id,
          ...changedFields,
        };
      } else {
        const customPayload: Record<string, string | number | boolean | null> = {};
        for (const def of customFields) {
          const raw = (formState.custom_fields[def.key] ?? "").trim();
          if (!raw) continue;
          if (def.field_type === "number") {
            const num = Number(raw);
            if (!Number.isFinite(num)) {
              toast.error(`"${def.label}" must be a valid number.`);
              setSaving(false);
              return;
            }
            customPayload[def.key] = num;
          } else if (def.field_type === "boolean") {
            customPayload[def.key] = raw === "true";
          } else {
            customPayload[def.key] = raw;
          }
        }

        bodyPayload = {
          registration_number: formState.registration_number.trim().toUpperCase(),
          student_id: formState.student_id.trim().toUpperCase() || null,
          index_number: formState.index_number.trim() || null,
          name_with_initials: formState.name_with_initials.trim() || null,
          full_name: formState.full_name.trim(),
          good_name: formState.good_name.trim() || null,
          email: formState.email.trim().toLowerCase() || null,
          personal_email: formState.personal_email.trim().toLowerCase() || null,
          nic_normalized: formState.nic_normalized.trim() || null,
          date_of_birth: formState.date_of_birth.trim() || null,
          gender: formState.gender.trim() || null,
          district: formState.district.trim() || null,
          school: formState.school.trim() || null,
          z_score: parsedZScore,
          phone: formState.phone.trim() || null,
          whatsapp: formState.whatsapp.trim() || null,
          guardian_name: formState.guardian_name.trim() || null,
          guardian_phone: formState.guardian_phone.trim() || null,
          address: formState.address.trim() || null,
          emergency_contact: formState.emergency_contact.trim() || null,
          bio: formState.bio,
          department_id: effectiveDepartmentId,
          status: formState.status,
          verification_status: formState.verification_status,
          custom_fields: customPayload,
        };
      }

      const res = await fetch("/api/admin/students", {
        method: editingStudent ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });

      const result = await res.json().catch(() => null);
      if (!res.ok) {
        const fieldErrors = result?.details?.fieldErrors
          ? Object.values(result.details.fieldErrors).flat().filter(Boolean)
          : [];
        const errorMessage =
          (typeof fieldErrors[0] === "string" && fieldErrors[0]) ||
          result?.error ||
          "Failed to save student record";
        toast.error(errorMessage);
        triggerFailureFeedback({
          title: editingStudent ? "Unable to Update Student" : "Unable to Register Student",
          description: errorMessage,
        });
        return;
      }

      const savedStudent = (result?.student as Student | undefined) ?? null;
      if (savedStudent) {
        setStudents((prev) =>
          editingStudent
            ? prev.map((item) => (item.id === savedStudent.id ? savedStudent : item))
            : [savedStudent, ...prev]
        );
        if (detailStudent?.id === savedStudent.id) {
          setDetailStudent(savedStudent);
        }
      }

      const wasEditing = Boolean(editingStudent);
      const feedbackName = savedStudent?.full_name ?? formState.full_name.trim();
      const feedbackReg =
        savedStudent?.registration_number ?? formState.registration_number.trim().toUpperCase();

      setFormOpen(false);
      setEditingStudent(null);
      setFormState(createEmptyFormState(lockedDepartmentId ?? ""));
      triggerSuccessFeedback({
        title: wasEditing ? "Student Profile Updated" : "Student Registered",
        description: `${feedbackName} (${feedbackReg})`,
      });
      router.refresh();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to save student record";
      toast.error(errorMessage);
      triggerFailureFeedback({
        title: editingStudent ? "Unable to Update Student" : "Unable to Register Student",
        description: errorMessage,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!deletingStudent || deleting) return;
    setDeleting(true);
    const targetStudent = deletingStudent;
    try {
      const res = await fetch("/api/admin/students", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: targetStudent.id }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        const errorMessage = result?.error ?? "Failed to delete student";
        toast.error(errorMessage);
        triggerFailureFeedback({
          title: "Unable to Delete Student",
          description: errorMessage,
        });
        return;
      }
      setStudents((prev) => prev.filter((item) => item.id !== targetStudent.id));
      if (detailStudent?.id === targetStudent.id) {
        setDetailStudent(null);
      }
      setDeletingStudent(null);
      triggerSuccessFeedback({
        title: "Student Removed",
        description: `${targetStudent.full_name} (${targetStudent.registration_number})`,
      });
      router.refresh();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to delete student";
      toast.error(errorMessage);
      triggerFailureFeedback({
        title: "Unable to Delete Student",
        description: errorMessage,
      });
    } finally {
      setDeleting(false);
    }
  };

  // Direct quick-import fallback preserving dynamic papaparse / xlsx imports
  const handleQuickSpreadsheetUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || importing) return;

    if (!ALLOWED_IMPORT_EXT_RE.test(file.name)) {
      toast.error("Please select a .csv, .xlsx, or .xls spreadsheet file.");
      if (quickFileInputRef.current) quickFileInputRef.current.value = "";
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      toast.error("Import file exceeds the 5 MB size limit.");
      if (quickFileInputRef.current) quickFileInputRef.current.value = "";
      return;
    }

    setImporting(true);
    try {
      let rows: Array<Record<string, unknown>> = [];
      if (file.name.toLowerCase().endsWith(".csv")) {
        const [{ default: Papa }, text] = await Promise.all([
          import("papaparse"),
          file.text(),
        ]);
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        rows = parsed.data;
      } else {
        const [XLSX, buffer] = await Promise.all([import("xlsx"), file.arrayBuffer()]);
        const wb = XLSX.read(buffer, { type: "array" });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) {
          throw new Error("The uploaded spreadsheet has no sheets.");
        }
        const sheet = wb.Sheets[firstSheetName];
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      }

      const res = await fetch("/api/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, rows }),
      });

      const result = await res.json();
      if (!res.ok) {
        const errorMessage = result.error ?? "Import failed";
        toast.error(errorMessage);
        triggerFailureFeedback({
          title: "Spreadsheet Import Failed",
          description: errorMessage,
        });
        return;
      }

      toast.success(
        `Imported ${result.imported} students (${result.updated ?? 0} updated, ${result.duplicates.length} duplicates, ${result.errors.length} errors)`
      );
      triggerSuccessFeedback({
        title: "Spreadsheet Import Complete",
        description: `${result.imported} inserted, ${result.updated ?? 0} updated.`,
      });
      router.refresh();
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Failed to parse or import the selected file.";
      toast.error(errorMessage);
      triggerFailureFeedback({
        title: "Spreadsheet Import Failed",
        description: errorMessage,
      });
    } finally {
      setImporting(false);
      if (quickFileInputRef.current) quickFileInputRef.current.value = "";
    }
  };

  const sortSelectValue = `${sortField}:${sortAsc ? "asc" : "desc"}`;

  const renderSortIcon = (field: StudentSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3" aria-hidden="true" />;
    }
    return sortAsc ? (
      <ArrowUp className="h-3 w-3" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3" aria-hidden="true" />
    );
  };

  const toggleColumnSort = (field: StudentSortField) => {
    const nextAsc = sortField === field ? !sortAsc : true;
    setSortField(field);
    setSortAsc(nextAsc);
    setPage(1);
    navigateWithParams({ sort: field, asc: nextAsc, page: 1 });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Search students across name, initials, registration number, NIC, phone, district, school, or custom fields"
                placeholder="Search name, reg no, ID, NIC, phone, district, school..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="pl-8 pr-8"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                    navigateWithParams({ q: "", page: 1 });
                  }}
                  className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground hover:text-foreground aurora-ring"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canImportExport && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setImportWizardOpen(true)}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Import CSV/Excel
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <a href="/api/students/export">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </a>
                  </Button>
                </>
              )}

              {effectiveCanCreate && (
                <Button type="button" size="sm" onClick={openCreateModal}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Student
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value);
                setPage(1);
                navigateWithParams({ status: value, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Filter by status" className="w-full sm:w-[175px]">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="pending_verification">Pending Verification</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="graduated">Graduated</SelectItem>
                <SelectItem value="withdrawn">Withdrawn</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={lockedDepartmentId ?? deptFilter}
              disabled={Boolean(lockedDepartmentId)}
              onValueChange={(value) => {
                if (lockedDepartmentId) return;
                setDeptFilter(value);
                setPage(1);
                navigateWithParams({ dept: value, page: 1 });
              }}
            >
              <SelectTrigger
                aria-label={lockedDepartmentId ? "Assigned department" : "Filter by department"}
                className="w-full sm:w-[215px]"
              >
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent>
                {!lockedDepartmentId && <SelectItem value="all">All Departments</SelectItem>}
                {(lockedDepartmentId
                  ? departments.filter((d) => d.id === lockedDepartmentId)
                  : departments
                ).map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={districtFilter}
              onValueChange={(value) => {
                setDistrictFilter(value);
                setPage(1);
                navigateWithParams({ district: value, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Filter by district" className="w-full sm:w-[175px]">
                <SelectValue placeholder="All Districts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Districts</SelectItem>
                {districtOptions.map((district) => (
                  <SelectItem key={district} value={district}>
                    {district}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={genderFilter}
              onValueChange={(value) => {
                setGenderFilter(value);
                setPage(1);
                navigateWithParams({ gender: value, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Filter by gender" className="w-full sm:w-[155px]">
                <SelectValue placeholder="All Genders" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Genders</SelectItem>
                {genderOptions.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={sortSelectValue}
              onValueChange={(value) => {
                const [field, dir] = value.split(":") as [StudentSortField, "asc" | "desc"];
                const asc = dir !== "desc";
                setSortField(field);
                setSortAsc(asc);
                setPage(1);
                navigateWithParams({ sort: field, asc, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Sort students" className="w-full sm:w-[195px]">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="registration_number:asc">Reg No (A → Z)</SelectItem>
                <SelectItem value="registration_number:desc">Reg No (Z → A)</SelectItem>
                <SelectItem value="full_name:asc">Full Name (A → Z)</SelectItem>
                <SelectItem value="full_name:desc">Full Name (Z → A)</SelectItem>
                <SelectItem value="district:asc">District (A → Z)</SelectItem>
                <SelectItem value="district:desc">District (Z → A)</SelectItem>
                <SelectItem value="created_at:desc">Newest Added</SelectItem>
                <SelectItem value="created_at:asc">Oldest Added</SelectItem>
              </SelectContent>
            </Select>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearAllFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <FilterX className="h-3.5 w-3.5" aria-hidden="true" /> Clear All Filters
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead
              aria-sort={
                sortField === "registration_number"
                  ? sortAsc
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded aurora-ring"
                onClick={() => toggleColumnSort("registration_number")}
              >
                Reg / ID {renderSortIcon("registration_number")}
              </button>
            </TableHead>
            <TableHead
              aria-sort={
                sortField === "full_name"
                  ? sortAsc
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded aurora-ring"
                onClick={() => toggleColumnSort("full_name")}
              >
                Student {renderSortIcon("full_name")}
              </button>
            </TableHead>
            <TableHead>Contact</TableHead>
            <TableHead
              aria-sort={
                sortField === "district"
                  ? sortAsc
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded aurora-ring"
                onClick={() => toggleColumnSort("district")}
              >
                Dept / District {renderSortIcon("district")}
              </button>
            </TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paginated.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-14 text-center">
                <div className="mx-auto flex max-w-md flex-col items-center justify-center">
                  <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-border/70 bg-muted/40">
                    <Users className="h-5 w-5 text-muted-foreground/70" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    No matching students found
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {search.trim()
                      ? `No records matched "${search.trim()}" with the current filters.`
                      : "Try adjusting your status, department, district, or gender filters."}
                  </p>
                  {hasActiveFilters && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={handleClearAllFilters}
                    >
                      <FilterX className="h-3.5 w-3.5" aria-hidden="true" /> Clear All Filters
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            paginated.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="max-w-[180px]">
                  <div
                    className="truncate font-mono text-xs font-medium"
                    title={s.registration_number}
                  >
                    <HighlightMatch text={s.registration_number} query={search} />
                  </div>
                  {(s.student_id || s.index_number) && (
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                      {s.student_id && (
                        <span>
                          ID: <HighlightMatch text={s.student_id} query={search} />
                        </span>
                      )}
                      {s.student_id && s.index_number && " · "}
                      {s.index_number && (
                        <span>
                          Idx: <HighlightMatch text={s.index_number} query={search} />
                        </span>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-[240px] min-w-0">
                  <div className="truncate font-medium" title={s.full_name}>
                    <HighlightMatch text={s.full_name} query={search} />
                  </div>
                  {(s.name_with_initials || s.good_name) && (
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {s.name_with_initials && (
                        <HighlightMatch text={s.name_with_initials} query={search} />
                      )}
                      {s.name_with_initials && s.good_name && " · "}
                      {s.good_name && (
                        <span>
                          “<HighlightMatch text={s.good_name} query={search} />”
                        </span>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-[230px] min-w-0">
                  <div
                    className="truncate text-xs text-foreground"
                    title={s.email ?? undefined}
                  >
                    {s.email ? <HighlightMatch text={s.email} query={search} /> : "—"}
                  </div>
                  {(s.phone || s.whatsapp) && (
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      <HighlightMatch text={s.phone ?? s.whatsapp ?? ""} query={search} />
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-[190px] min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {s.department?.code ? (
                      <Badge
                        variant="secondary"
                        className="max-w-full truncate"
                        title={`${s.department.code} — ${s.department.name}`}
                      >
                        {s.department.code}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                    {s.district && (
                      <span className="min-w-0 truncate text-xs text-muted-foreground">
                        <HighlightMatch text={s.district} query={search} />
                      </span>
                    )}
                  </div>
                  {s.school && (
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={s.school}>
                      <HighlightMatch text={s.school} query={search} />
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      s.status === "active"
                        ? "success"
                        : s.status === "pending_verification"
                          ? "warning"
                          : s.status === "suspended"
                            ? "destructive"
                            : "secondary"
                    }
                    className="whitespace-nowrap capitalize"
                  >
                    {s.status.replace(/_/g, " ")}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <div className="inline-flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Quick view ${s.full_name}`}
                      onClick={() => setDetailStudent(s)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    {canEdit && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${s.full_name}`}
                          onClick={() => openEditModal(s)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${s.full_name}`}
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeletingStudent(s)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" size="sm" asChild>
                      <Link
                        href={`/admin/students/${s.id}`}
                        aria-label={`Open full profile for ${s.full_name}`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/75 bg-card/70 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="tabular-nums">
          Showing {paginated.length} of {effectiveTotal} students
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Previous page"
            disabled={clampedPage <= 1}
            onClick={() => {
              const nextPage = Math.max(1, clampedPage - 1);
              setPage(nextPage);
              navigateWithParams({ page: nextPage });
            }}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="min-w-[80px] text-center font-medium tabular-nums text-foreground">
            Page {clampedPage} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Next page"
            disabled={clampedPage >= totalPages}
            onClick={() => {
              const nextPage = Math.min(totalPages, clampedPage + 1);
              setPage(nextPage);
              navigateWithParams({ page: nextPage });
            }}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {importHistory.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileSpreadsheet className="h-4 w-4 text-aurora-cyan" aria-hidden="true" />
              Recent Import History
            </CardTitle>
            {canImportExport && (
              <div>
                <input
                  ref={quickFileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={handleQuickSpreadsheetUpload}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={importing}
                  onClick={() => quickFileInputRef.current?.click()}
                >
                  {importing ? "Importing..." : "Quick Direct Upload"}
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="pt-3">
            <div className="divide-y divide-border/60 text-xs text-muted-foreground">
              {importHistory.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{h.filename}</span>
                    {h.mapping_name && (
                      <Badge variant="outline" className="text-[10px]">
                        {h.mapping_name}
                      </Badge>
                    )}
                    {h.status && h.status !== "completed" && (
                      <Badge variant="destructive" className="text-[10px] capitalize">
                        {h.status.replace(/_/g, " ")}
                      </Badge>
                    )}
                  </div>
                  <span className="tabular-nums">
                    {h.imported_rows}/{h.total_rows} imported
                    {typeof h.updated_rows === "number" && h.updated_rows > 0
                      ? ` · ${h.updated_rows} updated`
                      : ""}{" "}
                    · {h.duplicate_rows} duplicates · {h.error_rows} errors
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* CsvImportWizard integration */}
      {canImportExport && (
        <CsvImportWizard
          departments={departments}
          customFields={customFields}
          savedMappings={savedMappings}
          importHistory={importHistory}
          isDepartmentScoped={isDepartmentScoped}
          assignedDepartment={
            assignedDepartmentObj
              ? {
                  id: assignedDepartmentObj.id,
                  code: assignedDepartmentObj.code,
                  name: assignedDepartmentObj.name,
                }
              : null
          }
          onImportSuccess={() => router.refresh()}
          open={importWizardOpen}
          onOpenChange={setImportWizardOpen}
        />
      )}

      {/* Create / Edit Student Modal */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) {
            setEditingStudent(null);
            setFormState(createEmptyFormState(lockedDepartmentId ?? ""));
          }
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingStudent ? `Edit Student — ${editingStudent.registration_number}` : "Register New Student"}
            </DialogTitle>
            <DialogDescription>
              {editingStudent
                ? "Update standard student profile attributes and custom fields."
                : "Create a new student record with extended attributes and custom fields."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveStudent} className="space-y-5">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Identity & Registration
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="stu-regno" className="block text-xs font-medium text-muted-foreground">
                    Registration Number *
                  </label>
                  <Input
                    id="stu-regno"
                    required
                    placeholder="EG/2024/0001"
                    value={formState.registration_number}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, registration_number: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-id" className="block text-xs font-medium text-muted-foreground">
                    Student ID
                  </label>
                  <Input
                    id="stu-id"
                    placeholder="Optional internal ID"
                    value={formState.student_id}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, student_id: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-fullname" className="block text-xs font-medium text-muted-foreground">
                    Full Name *
                  </label>
                  <Input
                    id="stu-fullname"
                    required
                    placeholder="Full Name"
                    value={formState.full_name}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, full_name: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-initials" className="block text-xs font-medium text-muted-foreground">
                    Name with Initials
                  </label>
                  <Input
                    id="stu-initials"
                    placeholder="A.B.C. Perera"
                    value={formState.name_with_initials}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, name_with_initials: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-goodname" className="block text-xs font-medium text-muted-foreground">
                    Good / Preferred Name
                  </label>
                  <Input
                    id="stu-goodname"
                    placeholder="Preferred name"
                    value={formState.good_name}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, good_name: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-index" className="block text-xs font-medium text-muted-foreground">
                    Index Number
                  </label>
                  <Input
                    id="stu-index"
                    placeholder="Exam index number"
                    value={formState.index_number}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, index_number: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-nic" className="block text-xs font-medium text-muted-foreground">
                    NIC Number
                  </label>
                  <Input
                    id="stu-nic"
                    placeholder="e.g. 200112345678 or 991234567V"
                    value={formState.nic_normalized}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, nic_normalized: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-dob" className="block text-xs font-medium text-muted-foreground">
                    Date of Birth
                  </label>
                  <Input
                    id="stu-dob"
                    type="date"
                    value={formState.date_of_birth}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, date_of_birth: e.target.value }))
                    }
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-border/60 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Academic & Background
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="stu-dept" className="block text-xs font-medium text-muted-foreground">
                    Department
                  </label>
                  <Select
                    value={lockedDepartmentId ?? (formState.department_id || NO_DEPARTMENT_SENTINEL)}
                    disabled={Boolean(lockedDepartmentId)}
                    onValueChange={(value) => {
                      if (lockedDepartmentId) return;
                      setFormState((p) => ({
                        ...p,
                        department_id: value === NO_DEPARTMENT_SENTINEL ? "" : value,
                      }));
                    }}
                  >
                    <SelectTrigger id="stu-dept" aria-label="Department">
                      <SelectValue placeholder="No Department Assigned" />
                    </SelectTrigger>
                    <SelectContent>
                      {!lockedDepartmentId && (
                        <SelectItem value={NO_DEPARTMENT_SENTINEL}>
                          No Department Assigned
                        </SelectItem>
                      )}
                      {(lockedDepartmentId
                        ? departments.filter((d) => d.id === lockedDepartmentId)
                        : departments
                      ).map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-status" className="block text-xs font-medium text-muted-foreground">
                    Status
                  </label>
                  <Select
                    value={formState.status}
                    onValueChange={(value) =>
                      setFormState((p) => ({ ...p, status: value as StudentStatus }))
                    }
                  >
                    <SelectTrigger id="stu-status" aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="pending_verification">Pending Verification</SelectItem>
                      <SelectItem value="suspended">Suspended</SelectItem>
                      <SelectItem value="graduated">Graduated</SelectItem>
                      <SelectItem value="withdrawn">Withdrawn</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-gender" className="block text-xs font-medium text-muted-foreground">
                    Gender
                  </label>
                  <Select
                    value={formState.gender || UNSET_SELECT_SENTINEL}
                    onValueChange={(value) =>
                      setFormState((p) => ({
                        ...p,
                        gender: value === UNSET_SELECT_SENTINEL ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="stu-gender" aria-label="Gender">
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET_SELECT_SENTINEL}>Unspecified</SelectItem>
                      <SelectItem value="Male">Male</SelectItem>
                      <SelectItem value="Female">Female</SelectItem>
                      <SelectItem value="Other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-zscore" className="block text-xs font-medium text-muted-foreground">
                    Z-Score
                  </label>
                  <Input
                    id="stu-zscore"
                    type="number"
                    step="0.0001"
                    placeholder="e.g. 1.8425"
                    value={formState.z_score}
                    onChange={(e) => setFormState((p) => ({ ...p, z_score: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-district" className="block text-xs font-medium text-muted-foreground">
                    District
                  </label>
                  <Input
                    id="stu-district"
                    placeholder="e.g. Colombo"
                    value={formState.district}
                    onChange={(e) => setFormState((p) => ({ ...p, district: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-school" className="block text-xs font-medium text-muted-foreground">
                    School
                  </label>
                  <Input
                    id="stu-school"
                    placeholder="Previous school"
                    value={formState.school}
                    onChange={(e) => setFormState((p) => ({ ...p, school: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-border/60 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Contact & Guardian
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="stu-email" className="block text-xs font-medium text-muted-foreground">
                    University Email (optional)
                  </label>
                  <Input
                    id="stu-email"
                    type="email"
                    placeholder="student@uni.edu"
                    value={formState.email}
                    onChange={(e) => setFormState((p) => ({ ...p, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-personal-email" className="block text-xs font-medium text-muted-foreground">
                    Personal Email
                  </label>
                  <Input
                    id="stu-personal-email"
                    type="email"
                    placeholder="personal@example.com"
                    value={formState.personal_email}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, personal_email: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-phone" className="block text-xs font-medium text-muted-foreground">
                    Phone
                  </label>
                  <Input
                    id="stu-phone"
                    placeholder="+94 77 000 0000"
                    value={formState.phone}
                    onChange={(e) => setFormState((p) => ({ ...p, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-whatsapp" className="block text-xs font-medium text-muted-foreground">
                    WhatsApp
                  </label>
                  <Input
                    id="stu-whatsapp"
                    placeholder="+94 77 000 0000"
                    value={formState.whatsapp}
                    onChange={(e) => setFormState((p) => ({ ...p, whatsapp: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-guardian-name" className="block text-xs font-medium text-muted-foreground">
                    Guardian Name
                  </label>
                  <Input
                    id="stu-guardian-name"
                    placeholder="Parent / guardian name"
                    value={formState.guardian_name}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, guardian_name: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stu-guardian-phone" className="block text-xs font-medium text-muted-foreground">
                    Guardian Phone
                  </label>
                  <Input
                    id="stu-guardian-phone"
                    placeholder="Guardian contact"
                    value={formState.guardian_phone}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, guardian_phone: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="stu-address" className="block text-xs font-medium text-muted-foreground">
                    Address
                  </label>
                  <Input
                    id="stu-address"
                    placeholder="Residential address"
                    value={formState.address}
                    onChange={(e) => setFormState((p) => ({ ...p, address: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            {customFields.length > 0 && (
              <div className="space-y-3 border-t border-border/60 pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Custom Batch Fields
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {customFields.map((def) => {
                    const value = formState.custom_fields[def.key] ?? "";
                    const inputId = `stu-cf-${def.key}`;
                    return (
                      <div key={def.id} className="space-y-1.5">
                        <label
                          htmlFor={inputId}
                          className="block text-xs font-medium text-muted-foreground"
                        >
                          {def.label}
                        </label>
                        {def.field_type === "select" ? (
                          <Select
                            value={value || UNSET_SELECT_SENTINEL}
                            onValueChange={(nextVal) =>
                              setFormState((p) => ({
                                ...p,
                                custom_fields: {
                                  ...p.custom_fields,
                                  [def.key]: nextVal === UNSET_SELECT_SENTINEL ? "" : nextVal,
                                },
                              }))
                            }
                          >
                            <SelectTrigger id={inputId} aria-label={def.label}>
                              <SelectValue placeholder="Select value" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={UNSET_SELECT_SENTINEL}>Not set</SelectItem>
                              {def.options.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {opt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : def.field_type === "boolean" ? (
                          <Select
                            value={value || UNSET_SELECT_SENTINEL}
                            onValueChange={(nextVal) =>
                              setFormState((p) => ({
                                ...p,
                                custom_fields: {
                                  ...p.custom_fields,
                                  [def.key]: nextVal === UNSET_SELECT_SENTINEL ? "" : nextVal,
                                },
                              }))
                            }
                          >
                            <SelectTrigger id={inputId} aria-label={def.label}>
                              <SelectValue placeholder="Not set" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={UNSET_SELECT_SENTINEL}>Not set</SelectItem>
                              <SelectItem value="true">Yes</SelectItem>
                              <SelectItem value="false">No</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            id={inputId}
                            type={
                              def.field_type === "number"
                                ? "number"
                                : def.field_type === "date"
                                  ? "date"
                                  : "text"
                            }
                            step={def.field_type === "number" ? "any" : undefined}
                            value={value}
                            onChange={(e) =>
                              setFormState((p) => ({
                                ...p,
                                custom_fields: {
                                  ...p.custom_fields,
                                  [def.key]: e.target.value,
                                },
                              }))
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? "Saving..."
                  : editingStudent
                    ? "Save Changes"
                    : "Register Student"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Student Detail Modal */}
      <Dialog
        open={Boolean(detailStudent)}
        onOpenChange={(open) => {
          if (!open) setDetailStudent(null);
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          {detailStudent && (
            <>
              <DialogHeader>
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pr-6">
                  <div className="min-w-0 flex-1">
                    <DialogTitle className="break-words">{detailStudent.full_name}</DialogTitle>
                    <DialogDescription className="break-words font-mono text-xs">
                      {detailStudent.registration_number}
                      {detailStudent.student_id ? ` · ${detailStudent.student_id}` : ""}
                      {detailStudent.index_number ? ` · Index ${detailStudent.index_number}` : ""}
                    </DialogDescription>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Badge className="capitalize">
                      {detailStudent.status.replace(/_/g, " ")}
                    </Badge>
                    <Badge variant="outline" className="capitalize">
                      {detailStudent.verification_status}
                    </Badge>
                  </div>
                </div>
              </DialogHeader>

              <div className="grid gap-4 text-xs sm:grid-cols-2">
                <div className="min-w-0 space-y-2 rounded-lg border border-border/70 bg-card/50 p-3.5">
                  <p className="font-semibold uppercase tracking-wider text-muted-foreground">
                    Identity & Academics
                  </p>
                  <dl className="space-y-1.5">
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Name w/ Initials</dt>
                      <dd className="min-w-0 break-words text-right font-medium">
                        {detailStudent.name_with_initials ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Good Name</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.good_name ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">NIC</dt>
                      <dd className="min-w-0 break-all text-right font-mono font-medium">
                        {detailStudent.nic_normalized ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Date of Birth</dt>
                      <dd className="min-w-0 text-right font-medium">
                        {detailStudent.date_of_birth ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Gender</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.gender ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Department</dt>
                      <dd className="min-w-0 break-words text-right font-medium">
                        {detailStudent.department
                          ? `${detailStudent.department.code} — ${detailStudent.department.name}`
                          : "Unassigned"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">District</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.district ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">School</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.school ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Z-Score</dt>
                      <dd className="min-w-0 text-right font-mono font-medium">
                        {detailStudent.z_score !== null && detailStudent.z_score !== undefined
                          ? detailStudent.z_score
                          : "—"}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="min-w-0 space-y-2 rounded-lg border border-border/70 bg-card/50 p-3.5">
                  <p className="font-semibold uppercase tracking-wider text-muted-foreground">
                    Contact & Guardian
                  </p>
                  <dl className="space-y-1.5">
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Uni Email</dt>
                      <dd className="min-w-0 break-all text-right font-medium">
                        {detailStudent.email ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Personal Email</dt>
                      <dd className="min-w-0 break-all text-right font-medium">
                        {detailStudent.personal_email ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Phone</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.phone ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">WhatsApp</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.whatsapp ?? "—"}</dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Guardian</dt>
                      <dd className="min-w-0 break-words text-right font-medium">
                        {detailStudent.guardian_name ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Guardian Phone</dt>
                      <dd className="min-w-0 break-words text-right font-medium">
                        {detailStudent.guardian_phone ?? "—"}
                      </dd>
                    </div>
                    <div className="flex min-w-0 justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">Address</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{detailStudent.address ?? "—"}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              {(customFields.length > 0 ||
                Object.keys(detailStudent.custom_fields ?? {}).length > 0) && (
                <div className="space-y-2 rounded-lg border border-border/70 bg-card/50 p-3.5 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-muted-foreground">
                    Custom Fields
                  </p>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {customFields.map((def) => (
                      <div key={def.id} className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{def.label}</dt>
                        <dd className="text-right font-medium">
                          {formatCustomFieldDisplay(detailStudent.custom_fields?.[def.key])}
                        </dd>
                      </div>
                    ))}
                    {Object.entries(detailStudent.custom_fields ?? {})
                      .filter(([k]) => !customFields.some((def) => def.key === k))
                      .map(([k, val]) => (
                        <div key={k} className="flex justify-between gap-2">
                          <dt className="font-mono text-muted-foreground">{k}</dt>
                          <dd className="text-right font-medium">
                            {formatCustomFieldDisplay(val)}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const target = detailStudent;
                      setDetailStudent(null);
                      openEditModal(target);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit Record
                  </Button>
                )}
                <Button size="sm" asChild>
                  <Link href={`/admin/students/${detailStudent.id}`}>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open Academic Profile
                  </Link>
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deletingStudent)}
        onOpenChange={(open) => {
          if (!open) setDeletingStudent(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Student Record?</DialogTitle>
            <DialogDescription>
              This permanently removes{" "}
              <span className="font-medium text-foreground">
                {deletingStudent?.full_name} ({deletingStudent?.registration_number})
              </span>{" "}
              and associated sessions. This action is audit-logged and cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingStudent(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleDeleteStudent}
            >
              {deleting ? "Deleting..." : "Delete Student"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
