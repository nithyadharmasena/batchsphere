import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { calculateGPA } from "@/lib/academics/gpa";
import { simulateDepartmentAllocation } from "@/lib/academics/allocation";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx || !hasPermission(ctx, "department_selection.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { cycleId, action } = await request.json();
  if (!cycleId) {
    return NextResponse.json({ error: "cycleId is required" }, { status: 400 });
  }

  const supabase = await createClient();

  if (action === "approve") {
    await supabase
      .from("department_allocations")
      .update({ status: "approved" })
      .eq("cycle_id", cycleId);
    await supabase
      .from("department_selection_cycles")
      .update({
        status: "pending_approval",
        approved_by: ctx.userId,
        approved_at: new Date().toISOString(),
      })
      .eq("id", cycleId);

    await recordAuditLog({
      actorId: ctx.userId,
      action: "APPROVE_DEPT_ALLOCATION",
      entityType: "department_selection_cycle",
      entityId: cycleId,
    });
    return NextResponse.json({ ok: true, status: "approved" });
  }

  if (action === "publish") {
    const { data: cycle } = await supabase
      .from("department_selection_cycles")
      .select("approved_at")
      .eq("id", cycleId)
      .single();

    if (!cycle?.approved_at) {
      return NextResponse.json(
        { error: "Allocations must be approved before publishing." },
        { status: 400 }
      );
    }

    const { data: allocs } = await supabase
      .from("department_allocations")
      .select("student_id, department_id")
      .eq("cycle_id", cycleId);

    await supabase
      .from("department_allocations")
      .update({ status: "published" })
      .eq("cycle_id", cycleId);

    for (const a of allocs ?? []) {
      if (a.department_id) {
        await supabase
          .from("students")
          .update({ department_id: a.department_id })
          .eq("id", a.student_id);
      }
    }

    await supabase
      .from("department_selection_cycles")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", cycleId);

    await recordAuditLog({
      actorId: ctx.userId,
      action: "PUBLISH_DEPT_ALLOCATION",
      entityType: "department_selection_cycle",
      entityId: cycleId,
    });
    return NextResponse.json({ ok: true, status: "published" });
  }

  // Default: Simulate (creates draft allocations, never auto-publishes!)
  const [{ data: departments }, { data: preferences }, { data: results }] =
    await Promise.all([
      supabase.from("departments").select("id, code, name, capacity").eq("is_active", true),
      supabase
        .from("department_preferences")
        .select("student_id, department_id, preference_rank, student:students(id, registration_number, full_name)")
        .eq("cycle_id", cycleId),
      supabase.from("results").select("student_id, module_id, credits, grade_point, grade"),
    ]);

  const resultsByStudent = new Map<string, Array<{ moduleId: string; credits: number; gradePoint: number; grade: string }>>();
  for (const r of results ?? []) {
    const arr = resultsByStudent.get(r.student_id) ?? [];
    arr.push({
      moduleId: r.module_id,
      credits: Number(r.credits),
      gradePoint: Number(r.grade_point),
      grade: r.grade,
    });
    resultsByStudent.set(r.student_id, arr);
  }

  const candidateMap = new Map<
    string,
    {
      studentId: string;
      registrationNumber: string;
      fullName: string;
      gpa: number;
      preferences: Array<{ departmentId: string; rank: number }>;
    }
  >();

  for (const p of preferences ?? []) {
    const stu = p.student as unknown as {
      id: string;
      registration_number: string;
      full_name: string;
    } | null;
    if (!stu) continue;

    if (!candidateMap.has(stu.id)) {
      const gpaSummary = calculateGPA(resultsByStudent.get(stu.id) ?? [], {
        decimalPlaces: 3,
      });
      candidateMap.set(stu.id, {
        studentId: stu.id,
        registrationNumber: stu.registration_number,
        fullName: stu.full_name,
        gpa: gpaSummary.gpa,
        preferences: [],
      });
    }

    candidateMap.get(stu.id)!.preferences.push({
      departmentId: p.department_id,
      rank: p.preference_rank,
    });
  }

  const simulation = simulateDepartmentAllocation(
    Array.from(candidateMap.values()),
    (departments ?? []).map((d) => ({
      departmentId: d.id,
      code: d.code,
      name: d.name,
      capacity: d.capacity,
    }))
  );

  // Persist draft allocations
  await supabase.from("department_allocations").delete().eq("cycle_id", cycleId);
  if (simulation.allocations.length > 0) {
    await supabase.from("department_allocations").insert(
      simulation.allocations.map((a) => ({
        cycle_id: cycleId,
        student_id: a.studentId,
        department_id: a.allocatedDepartmentId,
        gpa_at_allocation: a.gpa,
        preference_matched: a.preferenceMatched,
        status: "draft",
      }))
    );
  }

  await supabase
    .from("department_selection_cycles")
    .update({ status: "simulated", approved_by: null, approved_at: null })
    .eq("id", cycleId);

  await recordAuditLog({
    actorId: ctx.userId,
    action: "SIMULATE_DEPT_ALLOCATION",
    entityType: "department_selection_cycle",
    entityId: cycleId,
    newValues: { totalCandidates: simulation.allocations.length, unallocated: simulation.unallocatedCount },
  });

  return NextResponse.json({ ok: true, simulation });
}
