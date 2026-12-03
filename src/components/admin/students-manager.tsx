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
  ArrowUpDown,
  Eye,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, reg no, email..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-8"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="suspended">Suspended</option>
            <option value="graduated">Graduated</option>
          </select>

          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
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
                <Upload className="h-3.5 w-3.5" /> Import CSV/Excel
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href="/api/students/export">
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </a>
              </Button>
            </>
          )}

          {canEdit && (
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-3.5 w-3.5" /> Add Student
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Register New Student</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreateStudent} className="space-y-3">
                  <Input
                    required
                    placeholder="Registration Number (e.g. EG/2024/0001)"
                    value={regNo}
                    onChange={(e) => setRegNo(e.target.value)}
                  />
                  <Input
                    required
                    placeholder="Full Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                  <Input
                    required
                    type="email"
                    placeholder="University Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <Input
                    placeholder="Phone (optional)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  <select
                    value={deptId}
                    onChange={(e) => setDeptId(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">No Department Assigned</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" className="w-full" disabled={saving}>
                    {saving ? "Saving..." : "Register Student"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <button
                type="button"
                className="inline-flex items-center gap-1"
                onClick={() => {
                  setSortField("registration_number");
                  setSortAsc((v) => !v);
                }}
              >
                Reg No <ArrowUpDown className="h-3 w-3" />
              </button>
            </TableHead>
            <TableHead>
              <button
                type="button"
                className="inline-flex items-center gap-1"
                onClick={() => {
                  setSortField("full_name");
                  setSortAsc((v) => !v);
                }}
              >
                Name <ArrowUpDown className="h-3 w-3" />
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
              <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                No students match your current filters.
              </TableCell>
            </TableRow>
          ) : (
            paginated.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="font-mono text-xs font-medium">
                  {s.registration_number}
                </TableCell>
                <TableCell className="font-medium">{s.full_name}</TableCell>
                <TableCell className="text-muted-foreground">{s.email}</TableCell>
                <TableCell>{s.department?.code ?? "—"}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      s.status === "active"
                        ? "success"
                        : s.status === "pending_verification"
                        ? "warning"
                        : "destructive"
                    }
                  >
                    {s.status.replace(/_/g, " ")}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/admin/students/${s.id}`}>
                      <Eye className="h-3.5 w-3.5" /> View
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Showing {paginated.length} of {filtered.length} students
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span>
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {importHistory.length > 0 && (
        <div className="rounded-lg border p-4 space-y-2">
          <h3 className="text-sm font-medium">Recent Import History</h3>
          <div className="space-y-1 text-xs text-muted-foreground">
            {importHistory.map((h) => (
              <div key={h.id} className="flex justify-between">
                <span>{h.filename}</span>
                <span>
                  {h.imported_rows}/{h.total_rows} imported · {h.duplicate_rows} duplicates ·{" "}
                  {h.error_rows} errors
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
