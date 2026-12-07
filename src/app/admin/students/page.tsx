import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission, hasPermission } from "@/lib/auth/permissions";
import { StudentsManager } from "@/components/admin/students-manager";
import type { Department, Student, StudentStatus } from "@/types/database";

const PAGE_SIZE = 15;
const studentStatusFilterSchema = z.enum([
  "all",
  "active",
  "pending_verification",
  "suspended",
  "graduated",
  "withdrawn",
]);
const uuidSchema = z.string().uuid();

export default async function AdminStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    q?: string;
    status?: string;
    dept?: string;
    sort?: string;
    dir?: string;
  }>;
}) {
  const ctx = await requirePermission("students.view");
  const sp = await searchParams;

  const parsedPage = Number.parseInt(sp.page ?? "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const searchQuery = (sp.q ?? "").trim();
  const parsedStatus = studentStatusFilterSchema.safeParse(sp.status);
  const statusFilter: "all" | StudentStatus = parsedStatus.success ? parsedStatus.data : "all";
  const deptFilter =
    sp.dept && sp.dept !== "all" && uuidSchema.safeParse(sp.dept).success ? sp.dept : "all";
  const sortField: "registration_number" | "full_name" =
    sp.sort === "full_name" ? "full_name" : "registration_number";
  const sortAsc = sp.dir !== "desc";

  const supabase = await createClient();

  let studentsQuery = supabase
    .from("students")
    .select("*, department:departments(*)", { count: "exact" });

  if (statusFilter !== "all") {
    studentsQuery = studentsQuery.eq("status", statusFilter);
  }
  if (deptFilter !== "all") {
    studentsQuery = studentsQuery.eq("department_id", deptFilter);
  }
  if (searchQuery) {
    const safeQ = searchQuery.replace(/[%_\\]/g, "\\$&").replace(/[(),]/g, " ").trim();
    if (safeQ) {
      studentsQuery = studentsQuery.or(
        `full_name.ilike.%${safeQ}%,registration_number.ilike.%${safeQ}%,email.ilike.%${safeQ}%`
      );
    }
  }

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const [
    { data: students, count, error: studentsError },
    { data: departments },
    { data: importHistory },
  ] = await Promise.all([
    studentsQuery.order(sortField, { ascending: sortAsc }).range(from, to),
    supabase.from("departments").select("*").order("code"),
    supabase
      .from("student_import_batches")
      .select("id, filename, total_rows, imported_rows, duplicate_rows, error_rows, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Directory</h1>
        <p className="text-sm text-muted-foreground">
          Manage batch students, bulk CSV/Excel imports, statuses, and profiles.
        </p>
      </div>

      {studentsError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Failed to load students: {studentsError.message}
        </div>
      )}

      <StudentsManager
        initialStudents={(students ?? []) as Student[]}
        departments={(departments ?? []) as Department[]}
        importHistory={importHistory ?? []}
        canEdit={hasPermission(ctx, "students.edit") || hasPermission(ctx, "students.create")}
        canImportExport={hasPermission(ctx, "students.import_export")}
        totalCount={count ?? (students?.length ?? 0)}
        currentPage={page}
        pageSize={PAGE_SIZE}
        initialSearch={searchQuery}
        initialStatus={statusFilter}
        initialDept={deptFilter}
        initialSortField={sortField}
        initialSortAsc={sortAsc}
      />
    </div>
  );
}
