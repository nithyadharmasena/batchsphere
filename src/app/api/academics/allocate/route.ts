import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { calculateGPA, type ResultRecord } from "@/lib/academics/gpa";
import { simulateDepartmentAllocation } from "@/lib/academics/allocation";
import { getGpaPolicy } from "@/lib/settings";
import { recordAuditLog } from "@/lib/audit";

const allocateRequestSchema = z.object({
  cycleId: z.string().uuid(),
  action: z.enum(["simulate", "approve", "publish"]).optional().default("simulate"),
});

const PAGE_SIZE = 1000;
const STUDENT_ID_CHUNK_SIZE = 200;

interface RpcError {
  code?: string;
  message?: string;
}

interface AllocationRpcClient {
  rpc: (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: RpcError | null }>;
}

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

function mapAllocationRpcError(
  error: RpcError,
  action: "simulate" | "approve" | "publish"
): NextResponse {
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();

  if (code === "42501") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (code === "P0002") {
    return NextResponse.json(
      { error: "Department selection cycle not found." },
      { status: 404 }
    );
  }
  if (code === "55000") {
    if (msg.includes("already published")) {
      return NextResponse.json(
        { error: "This selection cycle has already been published." },
        { status: 409 }
      );
    }
    if (msg.includes("approved before publishing")) {
      return NextResponse.json(
        { error: "Allocations must be approved before publishing." },
        { status: 409 }
      );
    }
    if (msg.includes("simulated before approval")) {
      return NextResponse.json(
        { error: "Allocations must be simulated before approval." },
        { status: 409 }
      );
    }
    if (msg.includes("no draft allocations")) {
      return NextResponse.json(
        { error: "No draft allocations exist for this cycle." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Department selection cycle is not in a valid state for this action." },
      { status: 409 }
    );
  }
  if (code === "22023" || code === "22P02" || code === "23503" || code === "23505") {
    return NextResponse.json(
      { error: "Invalid allocation request data." },
      { status: 400 }
    );
  }

  console.error(
    `[academics/allocate] RPC failed during ${action}:`,
    error.message ?? "Unknown error"
  );
  return NextResponse.json(
    { error: "Failed to process department allocation." },
    { status: 500 }
  );
}

async function fetchEligibleStudents(supabase: SupabaseServerClient) {
  const students: Array<{
    id: string;
    registration_number: string;
    full_name: string;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("students")
      .select("id, registration_number, full_name")
      .eq("status", "active")
      .eq("verification_status", "verified")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return { data: null, error };
    }

    const batch = data ?? [];
    students.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }

  return { data: students, error: null };
}

async function fetchCyclePreferences(
  supabase: SupabaseServerClient,
  cycleId: string
) {
  const preferences: Array<{
    student_id: string;
    department_id: string;
    preference_rank: number;
  }> = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("department_preferences")
      .select("student_id, department_id, preference_rank")
      .eq("cycle_id", cycleId)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return { data: null, error };
    }

    const batch = data ?? [];
    preferences.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }

  return { data: preferences, error: null };
}

async function fetchPublishedResultsForCandidates(
  supabase: SupabaseServerClient,
  candidateIds: string[]
) {
  const resultsByStudent = new Map<string, ResultRecord[]>();

  for (let i = 0; i < candidateIds.length; i += STUDENT_ID_CHUNK_SIZE) {
    const chunk = candidateIds.slice(i, i + STUDENT_ID_CHUNK_SIZE);

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("results")
        .select(
          "student_id, module_id, semester_id, credits, grade_point, grade, created_at, updated_at, published_at, semester:semesters(semester_number)"
        )
        .eq("is_published", true)
        .in("student_id", chunk)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        return { data: null, error };
      }

      const batch = data ?? [];
      for (const r of batch) {
        const sem = r.semester as unknown as { semester_number?: number } | null;
        const arr = resultsByStudent.get(r.student_id) ?? [];
        arr.push({
          moduleId: r.module_id,
          semesterId: r.semester_id,
          credits: Number(r.credits),
          gradePoint: Number(r.grade_point),
          grade: r.grade,
          recordedAt: r.published_at ?? r.updated_at ?? r.created_at,
          semesterOrder: sem?.semester_number ?? null,
        });
        resultsByStudent.set(r.student_id, arr);
      }

      if (batch.length < PAGE_SIZE) {
        break;
      }
    }
  }

  return { data: resultsByStudent, error: null };
}

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "department_selection.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = allocateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid allocation request payload" },
      { status: 400 }
    );
  }

  const { cycleId, action } = parsed.data;
  const supabase = await createClient();
  const rpcClient = supabase as unknown as AllocationRpcClient;

  if (action === "approve") {
    const { error } = await rpcClient.rpc("approve_department_allocation_cycle", {
      p_cycle_id: cycleId,
    });
    if (error) {
      return mapAllocationRpcError(error, "approve");
    }

    const auditResult = await recordAuditLog({
      actorId: ctx.userId,
      action: "APPROVE_DEPT_ALLOCATION",
      entityType: "department_selection_cycle",
      entityId: cycleId,
    });
    if (!auditResult.ok) {
      console.warn(
        "[academics/allocate] Audit log failed on approve:",
        auditResult.error
      );
    }

    return NextResponse.json({ ok: true, status: "approved" });
  }

  if (action === "publish") {
    const { error } = await rpcClient.rpc("publish_department_allocation_cycle", {
      p_cycle_id: cycleId,
    });
    if (error) {
      return mapAllocationRpcError(error, "publish");
    }

    const auditResult = await recordAuditLog({
      actorId: ctx.userId,
      action: "PUBLISH_DEPT_ALLOCATION",
      entityType: "department_selection_cycle",
      entityId: cycleId,
    });
    if (!auditResult.ok) {
      console.warn(
        "[academics/allocate] Audit log failed on publish:",
        auditResult.error
      );
    }

    return NextResponse.json({ ok: true, status: "published" });
  }

  // Default: Simulate (creates draft allocations atomically, never auto-publishes)
  const { data: cycle, error: cycleError } = await supabase
    .from("department_selection_cycles")
    .select("id, status")
    .eq("id", cycleId)
    .maybeSingle();

  if (cycleError) {
    console.error("[academics/allocate] Failed to load cycle:", cycleError.message);
    return NextResponse.json(
      { error: "Failed to load department selection cycle." },
      { status: 500 }
    );
  }
  if (!cycle) {
    return NextResponse.json(
      { error: "Department selection cycle not found." },
      { status: 404 }
    );
  }
  if (cycle.status === "published") {
    return NextResponse.json(
      { error: "This selection cycle has already been published." },
      { status: 409 }
    );
  }

  const gpaPolicy = await getGpaPolicy();

  const [departmentsRes, eligibleStudentsRes, preferencesRes] = await Promise.all([
    supabase
      .from("departments")
      .select("id, code, name, capacity")
      .eq("is_active", true),
    fetchEligibleStudents(supabase),
    fetchCyclePreferences(supabase, cycleId),
  ]);

  if (departmentsRes.error) {
    console.error(
      "[academics/allocate] Failed to load departments:",
      departmentsRes.error.message
    );
    return NextResponse.json(
      { error: "Failed to load active departments." },
      { status: 500 }
    );
  }
  if (eligibleStudentsRes.error || !eligibleStudentsRes.data) {
    console.error(
      "[academics/allocate] Failed to load eligible students:",
      eligibleStudentsRes.error?.message ?? "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to load eligible students." },
      { status: 500 }
    );
  }
  if (preferencesRes.error || !preferencesRes.data) {
    console.error(
      "[academics/allocate] Failed to load department preferences:",
      preferencesRes.error?.message ?? "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to load department preferences." },
      { status: 500 }
    );
  }

  const eligibleById = new Map(
    eligibleStudentsRes.data.map((s) => [s.id, s])
  );

  const prefsByStudent = new Map<
    string,
    Array<{ departmentId: string; rank: number }>
  >();

  for (const p of preferencesRes.data) {
    if (!eligibleById.has(p.student_id)) continue;
    const list = prefsByStudent.get(p.student_id) ?? [];
    list.push({
      departmentId: p.department_id,
      rank: p.preference_rank,
    });
    prefsByStudent.set(p.student_id, list);
  }

  const candidateIds = Array.from(prefsByStudent.keys());
  const resultsRes = await fetchPublishedResultsForCandidates(supabase, candidateIds);
  if (resultsRes.error || !resultsRes.data) {
    console.error(
      "[academics/allocate] Failed to load published results:",
      resultsRes.error?.message ?? "Unknown error"
    );
    return NextResponse.json(
      { error: "Failed to load published student results." },
      { status: 500 }
    );
  }

  const candidates = candidateIds.map((studentId) => {
    const stu = eligibleById.get(studentId)!;
    const gpaSummary = calculateGPA(resultsRes.data.get(studentId) ?? [], {
      decimalPlaces: 3,
      repeatPolicy: gpaPolicy.repeat_grade_policy,
      includeFailed: gpaPolicy.include_failed_in_gpa,
    });
    return {
      studentId: stu.id,
      registrationNumber: stu.registration_number,
      fullName: stu.full_name,
      gpa: gpaSummary.gpa,
      preferences: prefsByStudent.get(studentId) ?? [],
    };
  });

  const simulation = simulateDepartmentAllocation(
    candidates,
    (departmentsRes.data ?? []).map((d) => ({
      departmentId: d.id,
      code: d.code,
      name: d.name,
      capacity: d.capacity,
    }))
  );

  const allocationRows = simulation.allocations.map((a) => ({
    student_id: a.studentId,
    department_id: a.allocatedDepartmentId,
    gpa_at_allocation: a.gpa,
    preference_matched: a.preferenceMatched,
  }));

  const { error: saveError } = await rpcClient.rpc("save_department_allocation_simulation", {
    p_cycle_id: cycleId,
    p_allocations: allocationRows,
  });
  if (saveError) {
    return mapAllocationRpcError(saveError, "simulate");
  }

  const auditResult = await recordAuditLog({
    actorId: ctx.userId,
    action: "SIMULATE_DEPT_ALLOCATION",
    entityType: "department_selection_cycle",
    entityId: cycleId,
    newValues: {
      totalCandidates: simulation.allocations.length,
      unallocated: simulation.unallocatedCount,
    },
  });
  if (!auditResult.ok) {
    console.warn(
      "[academics/allocate] Audit log failed on simulate:",
      auditResult.error
    );
  }

  return NextResponse.json({ ok: true, simulation });
}
