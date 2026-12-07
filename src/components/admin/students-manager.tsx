"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import * as XLSX from "xlsx";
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
  FileSpreadsheet,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Department, Student } from "@/types/database";

interface Props {
  initialStudents: Student[];
  departments: Department[];
  importHistory: Array<{
    id: string;
    filename: string;
    total_rows: number;
    imported_rows: number;
    duplicate_rows: number;
    error_rows: number;
    created_at: string;
  }>;
  canEdit: boolean;
  canImportExport: boolean;
}

const PAGE_SIZE = 15;
const NO_DEPARTMENT_SENTINEL = "__none__";

export function StudentsManager({
  initialStudents,
  departments,
  importHistory,
  canEdit,
  canImportExport,
}: Props) {
  const router = useRouter();
  const [students, setStudents] = React.useState<Student[]>(initialStudents);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [deptFilter, setDeptFilter] = React.useState("all");
  const [sortField, setSortField] = React.useState<"registration_number" | "full_name">("registration_number");
  const [sortAsc, setSortAsc] = React.useState(true);
  const [page, setPage] = React.useState(1);

  const [addOpen, setAddOpen] = React.useState(false);
  const [regNo, setRegNo] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [deptId, setDeptId] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (statusFilter !== "all" && s.status !== statusFilter) return false;
        if (deptFilter !== "all" && s.department_id !== deptFilter) return false;
        if (!q) return true;
        return (
          s.full_name.toLowerCase().includes(q) ||
          s.registration_number.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const cmp = a[sortField].localeCompare(b[sortField]);
        return sortAsc ? cmp : -cmp;
      });
  }, [students, search, statusFilter, deptFilter, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("students")
        .insert({
          registration_number: regNo.trim().toUpperCase(),
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || null,
          department_id: deptId || null,
          status: "active",
          verification_status: "verified",
        })
        .select("*, department:departments(*)")
        .single();

      if (error) {
        toast.error(error.message);
        return;
      }

      setStudents((prev) => [data as Student, ...prev]);
      setAddOpen(false);
      setRegNo("");
      setFullName("");
      setEmail("");
      setPhone("");
      setDeptId("");
      toast.success("Student registered");
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleBulkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      let rows: Array<Record<string, unknown>> = [];
      if (file.name.endsWith(".csv")) {
        const text = await file.text();
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        rows = parsed.data;
      } else {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(sheet);
      }

      const res = await fetch("/api/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, rows }),
      });

      const result = await res.json();
      if (!res.ok) {
        toast.error(result.error ?? "Import failed");
        return;
      }

      toast.success(
        `Imported ${result.imported} students (${result.duplicates.length} duplicates, ${result.errors.length} errors)`
      );
      router.refresh();
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="Search students by name, registration number, or email"
                placeholder="Search name, reg no, email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="pl-8"
              />
            </div>

            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by status" className="w-full sm:w-[185px]">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="pending_verification">Pending Verification</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="graduated">Graduated</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={deptFilter}
              onValueChange={(value) => {
                setDeptFilter(value);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter by department" className="w-full sm:w-[225px]">
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
          {canImportExport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={handleBulkFile}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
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

          {canEdit && (
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Student
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Register New Student</DialogTitle>
                  <DialogDescription>
                    Create a new student record in the batch directory.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreateStudent} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-student-regno"
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Registration Number
                    </label>
                    <Input
                      id="add-student-regno"
                      required
                      placeholder="Registration Number (e.g. EG/2024/0001)"
                      value={regNo}
                      onChange={(e) => setRegNo(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-student-name"
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Full Name
                    </label>
                    <Input
                      id="add-student-name"
                      required
                      placeholder="Full Name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-student-email"
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      University Email
                    </label>
                    <Input
                      id="add-student-email"
                      required
                      type="email"
                      placeholder="University Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-student-phone"
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Phone (optional)
                    </label>
                    <Input
                      id="add-student-phone"
                      placeholder="Phone (optional)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-student-department"
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Department
                    </label>
                    <Select
                      value={deptId || NO_DEPARTMENT_SENTINEL}
                      onValueChange={(value) =>
                        setDeptId(value === NO_DEPARTMENT_SENTINEL ? "" : value)
                      }
                    >
                      <SelectTrigger id="add-student-department" aria-label="Department">
                        <SelectValue placeholder="No Department Assigned" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_DEPARTMENT_SENTINEL}>No Department Assigned</SelectItem>
                        {departments.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.code} — {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" className="w-full" disabled={saving}>
                    {saving ? "Saving..." : "Register Student"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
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
                onClick={() => {
                  setSortField("registration_number");
                  setSortAsc((v) => !v);
                }}
              >
                Reg No{" "}
                {sortField === "registration_number" ? (
                  sortAsc ? (
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  )
                ) : (
                  <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                )}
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
                onClick={() => {
                  setSortField("full_name");
                  setSortAsc((v) => !v);
                }}
              >
                Name{" "}
                {sortField === "full_name" ? (
                  sortAsc ? (
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  )
                ) : (
                  <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Department</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paginated.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center">
                <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                  <Users className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">No matching students found</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Try adjusting your search query or status/department filters.
                  </p>
                </div>
              </TableCell>
            </TableRow>
          ) : (
            paginated.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs font-medium">
                  {s.registration_number}
                </TableCell>
                <TableCell className="max-w-[220px] truncate font-medium" title={s.full_name}>
                  {s.full_name}
                </TableCell>
                <TableCell
                  className="max-w-[240px] truncate text-muted-foreground"
                  title={s.email}
                >
                  {s.email}
                </TableCell>
                <TableCell className="whitespace-nowrap">{s.department?.code ?? "—"}</TableCell>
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
                    className="capitalize whitespace-nowrap"
                  >
                    {s.status.replace(/_/g, " ")}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/admin/students/${s.id}`}>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/75 bg-card/70 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="tabular-nums">
          Showing {paginated.length} of {filtered.length} students
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="min-w-[80px] text-center font-medium tabular-nums text-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label="Next page"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {importHistory.length > 0 && (
        <Card>
          <CardHeader className="border-b border-border/60 pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileSpreadsheet className="h-4 w-4 text-aurora-cyan" aria-hidden="true" />
              Recent Import History
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            <div className="divide-y divide-border/60 text-xs text-muted-foreground">
              {importHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <span className="font-medium text-foreground">{h.filename}</span>
                  <span className="tabular-nums">
                    {h.imported_rows}/{h.total_rows} imported · {h.duplicate_rows} duplicates ·{" "}
                    {h.error_rows} errors
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
