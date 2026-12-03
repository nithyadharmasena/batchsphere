export interface AllocationCandidate {
  studentId: string;
  registrationNumber: string;
  fullName: string;
  gpa: number;
  preferences: Array<{
    departmentId: string;
    rank: number;
  }>;
}

export interface DepartmentCapacity {
  departmentId: string;
  code: string;
  name: string;
  capacity: number;
}

export interface AllocationOutcome {
  studentId: string;
  registrationNumber: string;
  fullName: string;
  gpa: number;
  allocatedDepartmentId: string | null;
  preferenceMatched: number | null;
}

export interface AllocationSimulationSummary {
  allocations: AllocationOutcome[];
  departmentStats: Array<{
    departmentId: string;
    code: string;
    name: string;
    capacity: number;
    filled: number;
    remaining: number;
    minGpa: number | null;
    maxGpa: number | null;
  }>;
  unallocatedCount: number;
}

/**
 * Merit-based (GPA-ranked) department allocation simulation.
 * Sorts candidates by GPA descending (tie-broken by registration number ascending),
 * then assigns each student to their highest-ranked department with remaining capacity.
 */
export function simulateDepartmentAllocation(
  candidates: AllocationCandidate[],
  departments: DepartmentCapacity[]
): AllocationSimulationSummary {
  const remainingCapacity = new Map<string, number>();
  const deptGpas = new Map<string, number[]>();

  for (const dept of departments) {
    remainingCapacity.set(dept.departmentId, Math.max(0, dept.capacity));
    deptGpas.set(dept.departmentId, []);
  }

  const sortedCandidates = [...candidates].sort((a, b) => {
    if (b.gpa !== a.gpa) return b.gpa - a.gpa;
    return a.registrationNumber.localeCompare(b.registrationNumber);
  });

  const allocations: AllocationOutcome[] = [];
  let unallocatedCount = 0;

  for (const candidate of sortedCandidates) {
    const orderedPrefs = [...candidate.preferences].sort((a, b) => a.rank - b.rank);
    let allocatedDepartmentId: string | null = null;
    let preferenceMatched: number | null = null;

    for (const pref of orderedPrefs) {
      const seats = remainingCapacity.get(pref.departmentId) ?? 0;
      if (seats > 0) {
        remainingCapacity.set(pref.departmentId, seats - 1);
        allocatedDepartmentId = pref.departmentId;
        preferenceMatched = pref.rank;
        deptGpas.get(pref.departmentId)?.push(candidate.gpa);
        break;
      }
    }

    if (!allocatedDepartmentId) {
      unallocatedCount++;
    }

    allocations.push({
      studentId: candidate.studentId,
      registrationNumber: candidate.registrationNumber,
      fullName: candidate.fullName,
      gpa: candidate.gpa,
      allocatedDepartmentId,
      preferenceMatched,
    });
  }

  const departmentStats = departments.map((dept) => {
    const gpas = deptGpas.get(dept.departmentId) ?? [];
    const remaining = remainingCapacity.get(dept.departmentId) ?? 0;
    return {
      departmentId: dept.departmentId,
      code: dept.code,
      name: dept.name,
      capacity: dept.capacity,
      filled: gpas.length,
      remaining,
      minGpa: gpas.length > 0 ? Math.min(...gpas) : null,
      maxGpa: gpas.length > 0 ? Math.max(...gpas) : null,
    };
  });

  return {
    allocations,
    departmentStats,
    unallocatedCount,
  };
}
