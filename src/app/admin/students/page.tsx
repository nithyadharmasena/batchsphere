import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission, hasPermission } from "@/lib/auth/permissions";
import { getDepartmentScope } from "@/lib/auth/department-scope";
import { escapeLikePattern } from "@/lib/auth/redirects";
import { StudentsManager } from "@/components/admin/students-manager";
import type {
  Department,
  Student,
  StudentCustomFieldDefinition,
  StudentImportBatch,
  StudentImportMapping,
  StudentStatus,
} from "@/types/database";

const PAGE_SIZE = 20;

const studentStatusFilterSchema = z.enum([
  "all",
  "active",
  "pending_verification",
  "suspended",
  "graduated",
  "withdrawn",
]);

const sortFieldSchema = z.enum([
  "registration_number",
  "full_name",
  "created_at",
  "district",
]);

export type StudentSortField = z.infer<typeof sortFieldSchema>;

const uuidSchema = z.string().uuid();

function buildAdminSearchTokenOrFilter(token: string): string {
  const safeToken = escapeLikePattern(
    token.replace(/["(),]/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  );
  const pattern = `%${safeToken}%`;
  const clauses = [
    `search_text.ilike.${pattern}`,
    `registration_number.ilike.${pattern}`,
    `student_id.ilike.${pattern}`,
    `index_number.ilike.${pattern}`,
    `name_with_initials.ilike.${pattern}`,
    `full_name.ilike.${pattern}`,
    `good_name.ilike.${pattern}`,
    `email.ilike.${pattern}`,
    `phone.ilike.${pattern}`,
    `whatsapp.ilike.${pattern}`,
    `district.ilike.${pattern}`,
    `school.ilike.${pattern}`,
  ];
  const nicCandidate = token.replace(/[\s-]+/g, "").toUpperCase();
  if (/^[A-Z0-9]{2,32}$/.test(nicCandidate)) {
    clauses.push(`nic_normalized.ilike.%${escapeLikePattern(nicCandidate)}%`);
  }
  return clauses.join(",");
}

export default async function AdminStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    q?: string;
    status?: string;
    dept?: string;
    district?: string;
    gender?: string;
    sort?: string;
    dir?: string;
  }>;
}) {
  const ctx = await requirePermission("students.view");
  const deptScope = getDepartmentScope(ctx);

  if (deptScope.scoped && deptScope.missingAssignment) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Student Directory</h1>
          <p className="text-sm text-muted-foreground">
            Department-scoped student directory, search, and profile management.
          </p>
        </div>
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300"
        >
          No department is assigned to your Department Representative account. Please contact a
          Super Admin to assign your department before accessing student records.
        </div>
      </div>
    );
  }

  const sp = await searchParams;

  const parsedPage = Number.parseInt(sp.page ?? "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const searchQuery = (sp.q ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  const parsedStatus = studentStatusFilterSchema.safeParse(sp.status);
  const statusFilter: "all" | StudentStatus = parsedStatus.success ? parsedStatus.data : "all";
  const requestedDeptFilter =
    sp.dept && sp.dept !== "all" && uuidSchema.safeParse(sp.dept).success ? sp.dept : "all";
  const deptFilter =
    deptScope.scoped && deptScope.departmentId ? deptScope.departmentId : requestedDeptFilter;
  const districtFilter =
    sp.district && sp.district !== "all" ? sp.district.trim().slice(0, 100) : "all";
  const genderFilter =
    sp.gender && sp.gender !== "all" ? sp.gender.trim().slice(0, 40) : "all";

  const parsedSort = sortFieldSchema.safeParse(sp.sort);
  const sortField: StudentSortField = parsedSort.success
    ? parsedSort.data
    : "registration_number";
  const sortAsc = sp.dir !== "desc";

  const canImportExport = hasPermission(ctx, "students.import_export");
  const canCreate = hasPermission(ctx, "students.create");
  const canEdit = hasPermission(ctx, "students.edit");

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
  if (districtFilter !== "all") {
    studentsQuery = studentsQuery.eq("district", districtFilter);
  }
  if (genderFilter !== "all") {
    studentsQuery = studentsQuery.eq("gender", genderFilter);
  }

  if (searchQuery) {
    const collapsedNic = searchQuery.replace(/[\s-]+/g, "").toUpperCase();
    const isDirectNicQuery =
      /^\d{9}[VX]$/.test(collapsedNic) || /^\d{12}$/.test(collapsedNic);

    if (isDirectNicQuery) {
      studentsQuery = studentsQuery.or(
        `nic_normalized.ilike.%${escapeLikePattern(collapsedNic)}%,search_text.ilike.%${escapeLikePattern(searchQuery.toLowerCase())}%`
      );
    } else {
      const tokens = searchQuery
        .replace(/["(),]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4);
      for (const token of tokens) {
        studentsQuery = studentsQuery.or(buildAdminSearchTokenOrFilter(token));
      }
    }
  }

  if (sortField === "district") {
    studentsQuery = studentsQuery
      .order("district", { ascending: sortAsc, nullsFirst: false })
      .order("registration_number", { ascending: true });
  } else {
    studentsQuery = studentsQuery.order(sortField, { ascending: sortAsc });
    if (sortField !== "registration_number") {
      studentsQuery = studentsQuery.order("registration_number", { ascending: true });
    }
  }

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  let facetQuery = supabase
    .from("students")
    .select("district, gender")
    .or("district.not.is.null,gender.not.is.null")
    .limit(2000);
  if (deptScope.scoped && deptScope.departmentId) {
    facetQuery = facetQuery.eq("department_id", deptScope.departmentId);
  }

  const [
    { data: students, count, error: studentsError },
    { data: departments },
    { data: importHistory },
    { data: customFieldDefinitions },
    { data: importMappings },
    { data: facetRows },
  ] = await Promise.all([
    studentsQuery.range(from, to),
    supabase.from("departments").select("*").order("code"),
    supabase
      .from("student_import_batches")
      .select(
        "id, filename, total_rows, imported_rows, updated_rows, duplicate_rows, error_rows, status, mapping_name, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("student_custom_field_definitions")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    canImportExport
      ? supabase.from("student_import_mappings").select("*").order("name", { ascending: true })
      : Promise.resolve({ data: [] as StudentImportMapping[] }),
    facetQuery,
  ]);

  const districtSet = new Set<string>();
  const genderSet = new Set<string>();
  for (const row of facetRows ?? []) {
    const d = row.district?.trim();
    if (d) districtSet.add(d);
    const g = row.gender?.trim();
    if (g) genderSet.add(g);
  }
  if (districtFilter !== "all") districtSet.add(districtFilter);
  if (genderFilter !== "all") genderSet.add(genderFilter);

  const districts = Array.from(districtSet).sort((a, b) => a.localeCompare(b));
  const genders = Array.from(genderSet).sort((a, b) => a.localeCompare(b));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Directory</h1>
        <p className="text-sm text-muted-foreground">
          Intelligent multi-field search, flexible CSV/Excel imports, custom fields, and student
          profiles.
        </p>
      </div>

      {studentsError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load students right now. Please refresh to try again.
        </div>
      )}

      <StudentsManager
        initialStudents={(students ?? []) as Student[]}
        departments={(departments ?? []) as Department[]}
        customFields={(customFieldDefinitions ?? []) as StudentCustomFieldDefinition[]}
        savedMappings={(importMappings ?? []) as StudentImportMapping[]}
        districts={districts}
        genders={genders}
        importHistory={(importHistory ?? []) as Array<
          Pick<
            StudentImportBatch,
            | "id"
            | "filename"
            | "total_rows"
            | "imported_rows"
            | "updated_rows"
            | "duplicate_rows"
            | "error_rows"
            | "status"
            | "mapping_name"
            | "created_at"
          >
        >}
        canCreate={canCreate}
        canEdit={canEdit}
        canImportExport={canImportExport}
        isDepartmentScoped={deptScope.scoped}
        assignedDepartmentId={deptScope.departmentId}
        totalCount={count ?? (students?.length ?? 0)}
        currentPage={page}
        pageSize={PAGE_SIZE}
        initialSearch={searchQuery}
        initialStatus={statusFilter}
        initialDept={deptFilter}
        initialDistrict={districtFilter}
        initialGender={genderFilter}
        initialSortField={sortField}
        initialSortAsc={sortAsc}
      />
    </div>
  );
}
