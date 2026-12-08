import type {
  GpaPolicySettings,
  GradeRule,
  ModuleType,
  ResultStatus,
} from "@/types/database";

export const DEFAULT_GRADING_SCALE: GradeRule[] = [
  { grade: "A+", min_marks: 85, max_marks: 100, grade_point: 4.0 },
  { grade: "A", min_marks: 75, max_marks: 84.99, grade_point: 4.0 },
  { grade: "A-", min_marks: 70, max_marks: 74.99, grade_point: 3.7 },
  { grade: "B+", min_marks: 65, max_marks: 69.99, grade_point: 3.3 },
  { grade: "B", min_marks: 60, max_marks: 64.99, grade_point: 3.0 },
  { grade: "B-", min_marks: 55, max_marks: 59.99, grade_point: 2.7 },
  { grade: "C+", min_marks: 50, max_marks: 54.99, grade_point: 2.3 },
  { grade: "C", min_marks: 45, max_marks: 49.99, grade_point: 2.0 },
  { grade: "C-", min_marks: 40, max_marks: 44.99, grade_point: 1.7 },
  { grade: "D+", min_marks: 35, max_marks: 39.99, grade_point: 1.3 },
  { grade: "D", min_marks: 30, max_marks: 34.99, grade_point: 1.0 },
  { grade: "E", min_marks: 0, max_marks: 29.99, grade_point: 0.0 },
];

export function resolveGradeFromMarks(
  marks: number,
  scale: GradeRule[] = DEFAULT_GRADING_SCALE
): { grade: string; gradePoint: number } {
  const sorted = [...scale].sort((a, b) => b.min_marks - a.min_marks);
  const fallback = sorted[sorted.length - 1];

  if (!Number.isFinite(marks)) {
    return {
      grade: fallback?.grade ?? "E",
      gradePoint: fallback?.grade_point ?? 0,
    };
  }

  const clamped = Math.max(0, Math.min(100, marks));
  for (const rule of sorted) {
    if (clamped >= rule.min_marks) {
      return { grade: rule.grade, gradePoint: rule.grade_point };
    }
  }

  return {
    grade: fallback?.grade ?? "E",
    gradePoint: fallback?.grade_point ?? 0,
  };
}

export function resolveGradePointFromLetter(
  grade: string,
  scale: GradeRule[] = DEFAULT_GRADING_SCALE
): number | null {
  const normalized = grade.trim().toUpperCase();
  if (!normalized) return null;

  const match = scale.find((r) => r.grade.trim().toUpperCase() === normalized);
  if (match) {
    return match.grade_point;
  }

  // Accept F as 0.0 equivalent when scale defines E (or another 0.0 fail letter), and vice versa
  if (normalized === "F" || normalized === "E") {
    const zeroRule = scale.find((r) => r.grade_point === 0);
    if (zeroRule) return 0;
  }

  return null;
}

export function resolveCanonicalGradeLetter(
  grade: string,
  scale: GradeRule[] = DEFAULT_GRADING_SCALE
): { grade: string; gradePoint: number } | null {
  const normalized = grade.trim().toUpperCase();
  if (!normalized) return null;

  const match = scale.find((r) => r.grade.trim().toUpperCase() === normalized);
  if (match) {
    return { grade: match.grade.trim(), gradePoint: match.grade_point };
  }

  if (normalized === "F" || normalized === "E") {
    const zeroRule = scale.find((r) => r.grade_point === 0);
    if (zeroRule) {
      return { grade: normalized, gradePoint: 0 };
    }
  }

  return null;
}

export function resolveSpecialStatusFromToken(
  token: string
): { status: Exclude<ResultStatus, "graded">; grade: string } | null {
  const normalized = token.trim().toUpperCase();
  if (
    normalized === "I" ||
    normalized === "INC" ||
    normalized === "INCOMPLETE"
  ) {
    return { status: "incomplete", grade: "I" };
  }
  if (
    normalized === "W" ||
    normalized === "WD" ||
    normalized === "WITHDRAWN"
  ) {
    return { status: "withdrawn", grade: "W" };
  }
  if (normalized === "AB" || normalized === "ABS" || normalized === "ABSENT") {
    return { status: "absent", grade: "AB" };
  }
  if (
    normalized === "EX" ||
    normalized === "EXEMPT" ||
    normalized === "EXEMPTED"
  ) {
    return { status: "exempt", grade: "EX" };
  }
  return null;
}

export function defaultGradeTokenForStatus(
  status: ResultStatus,
  fallbackGrade = "E"
): string {
  switch (status) {
    case "incomplete":
      return "I";
    case "withdrawn":
      return "W";
    case "absent":
      return "AB";
    case "exempt":
      return "EX";
    default:
      return fallbackGrade;
  }
}

export interface ResultRecord {
  moduleId?: string;
  semesterId?: string;
  credits: number;
  gradePoint: number;
  grade: string;
  recordedAt?: string | null;
  semesterOrder?: number | null;
}

export interface GpaSummary {
  gpa: number;
  totalCredits: number;
  earnedCredits: number;
  totalWeightedPoints: number;
  moduleCount: number;
}

export type RepeatPolicy = "highest" | "latest" | "all";

export interface CalculateGpaOptions {
  decimalPlaces?: number;
  repeatPolicy?: RepeatPolicy;
  includeFailed?: boolean;
}

function isLaterResult(
  candidate: ResultRecord,
  existing: ResultRecord,
  candidateIdx: number,
  existingIdx: number
): boolean {
  const candOrder = candidate.semesterOrder;
  const existOrder = existing.semesterOrder;
  if (
    typeof candOrder === "number" &&
    Number.isFinite(candOrder) &&
    typeof existOrder === "number" &&
    Number.isFinite(existOrder) &&
    candOrder !== existOrder
  ) {
    return candOrder > existOrder;
  }

  const candTime = candidate.recordedAt ? Date.parse(candidate.recordedAt) : NaN;
  const existTime = existing.recordedAt ? Date.parse(existing.recordedAt) : NaN;
  if (Number.isFinite(candTime) && Number.isFinite(existTime) && candTime !== existTime) {
    return candTime > existTime;
  }

  return candidateIdx > existingIdx;
}

function isFailedResult(record: ResultRecord): boolean {
  const normalizedGrade = record.grade.trim().toUpperCase();
  return record.gradePoint <= 0 || normalizedGrade === "E" || normalizedGrade === "F";
}

export function calculateGPA(
  results: ResultRecord[],
  optionsOrRepeatPolicy: CalculateGpaOptions | RepeatPolicy = {}
): GpaSummary {
  const options: CalculateGpaOptions =
    typeof optionsOrRepeatPolicy === "string"
      ? { repeatPolicy: optionsOrRepeatPolicy }
      : optionsOrRepeatPolicy;

  const rawDecimalPlaces = options.decimalPlaces ?? 2;
  const decimalPlaces = Number.isFinite(rawDecimalPlaces)
    ? Math.max(0, Math.min(6, Math.trunc(rawDecimalPlaces)))
    : 2;
  const repeatPolicy = options.repeatPolicy ?? "highest";
  const includeFailed = options.includeFailed ?? true;

  let effectiveResults = results;

  if (repeatPolicy === "highest") {
    const byModule = new Map<string, { record: ResultRecord; idx: number }>();
    results.forEach((r, idx) => {
      const key = r.moduleId ?? `anon-${idx}`;
      const existing = byModule.get(key);
      if (
        !existing ||
        r.gradePoint > existing.record.gradePoint ||
        (r.gradePoint === existing.record.gradePoint &&
          isLaterResult(r, existing.record, idx, existing.idx))
      ) {
        byModule.set(key, { record: r, idx });
      }
    });
    effectiveResults = Array.from(byModule.values(), (entry) => entry.record);
  } else if (repeatPolicy === "latest") {
    const byModule = new Map<string, { record: ResultRecord; idx: number }>();
    results.forEach((r, idx) => {
      const key = r.moduleId ?? `anon-${idx}`;
      const existing = byModule.get(key);
      if (!existing || isLaterResult(r, existing.record, idx, existing.idx)) {
        byModule.set(key, { record: r, idx });
      }
    });
    effectiveResults = Array.from(byModule.values(), (entry) => entry.record);
  }

  if (!includeFailed) {
    effectiveResults = effectiveResults.filter((r) => !isFailedResult(r));
  }

  let totalCredits = 0;
  let earnedCredits = 0;
  let totalWeightedPoints = 0;
  let countedModules = 0;

  for (const r of effectiveResults) {
    if (!Number.isFinite(r.credits) || r.credits <= 0 || !Number.isFinite(r.gradePoint)) {
      continue;
    }
    countedModules += 1;
    totalCredits += r.credits;
    totalWeightedPoints += r.credits * r.gradePoint;
    if (r.gradePoint > 0) {
      earnedCredits += r.credits;
    }
  }

  const rawGpa = totalCredits > 0 ? totalWeightedPoints / totalCredits : 0;
  const factor = Math.pow(10, decimalPlaces);
  const gpa = Math.round(rawGpa * factor) / factor;

  return {
    gpa,
    totalCredits,
    earnedCredits,
    totalWeightedPoints: Math.round(totalWeightedPoints * 100) / 100,
    moduleCount: countedModules,
  };
}

// ============================================================================
// Comprehensive Credit-Weighted Semester & Cumulative GPA Engine (Agent 9)
// ============================================================================

export type GpaExclusionReason =
  | null
  | "non_gpa_module"
  | "exempt"
  | "incomplete"
  | "withdrawn"
  | "absent"
  | "failed_excluded"
  | "superseded_attempt"
  | "invalid_credits";

export interface GpaCalculationEntry {
  id?: string;
  moduleId?: string | null;
  moduleCode?: string | null;
  moduleTitle?: string | null;
  moduleType?: ModuleType | null;
  countsTowardGpa?: boolean | null;
  isCommon?: boolean | null;
  departmentId?: string | null;
  semesterId?: string | null;
  semesterNumber?: number | null;
  semesterName?: string | null;
  credits: number;
  marks?: number | null;
  grade: string;
  gradePoint: number;
  resultStatus?: ResultStatus | null;
  attemptNumber?: number | null;
  recordedAt?: string | null;
}

export interface TraceableModuleGpaRow {
  id?: string;
  moduleKey: string;
  moduleId: string | null;
  moduleCode: string;
  moduleTitle: string;
  moduleType: ModuleType;
  countsTowardGpa: boolean;
  isCommon: boolean;
  departmentId: string | null;
  semesterId: string | null;
  semesterNumber: number | null;
  semesterName: string;
  credits: number;
  marks: number | null;
  grade: string;
  effectiveGradePoint: number;
  weightedPoints: number;
  resultStatus: ResultStatus;
  attemptNumber: number;
  includedInGpa: boolean;
  includedInSemesterGpa: boolean;
  earnedCredit: boolean;
  exclusionReason: GpaExclusionReason;
}

export interface SemesterGpaBreakdown {
  semesterKey: string;
  semesterId: string | null;
  semesterNumber: number | null;
  semesterName: string;
  gpa: number;
  gpaCredits: number;
  earnedCredits: number;
  totalCredits: number;
  nonGpaCredits: number;
  exemptCredits: number;
  totalWeightedPoints: number;
  moduleCount: number;
  gpaModuleCount: number;
  incompleteCount: number;
  withdrawnCount: number;
  absentCount: number;
  exemptCount: number;
}

export interface CumulativeAndSemesterGpaResult {
  cumulativeGpa: number;
  totalGpaCredits: number;
  totalEarnedCredits: number;
  totalAttemptedCredits: number;
  nonGpaCredits: number;
  exemptCredits: number;
  totalWeightedPoints: number;
  countedModuleCount: number;
  totalEntryCount: number;
  incompleteCount: number;
  withdrawnCount: number;
  absentCount: number;
  exemptCount: number;
  semesters: SemesterGpaBreakdown[];
  standardSemesters: SemesterGpaBreakdown[];
  rows: TraceableModuleGpaRow[];
}

interface NormalizedInternalEntry {
  idx: number;
  raw: GpaCalculationEntry;
  moduleKey: string;
  semesterKey: string;
  semesterId: string | null;
  semesterNumber: number | null;
  semesterName: string;
  moduleType: ModuleType;
  countsTowardGpa: boolean;
  isCommon: boolean;
  credits: number;
  validCredits: boolean;
  grade: string;
  resultStatus: ResultStatus;
  attemptNumber: number;
  effectiveGradePoint: number;
  isFailed: boolean;
  preRepeatExclusion: GpaExclusionReason;
}

function roundToPlaces(value: number, places: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}

function isLaterGpaAttempt(
  candidate: NormalizedInternalEntry,
  existing: NormalizedInternalEntry
): boolean {
  if (candidate.attemptNumber !== existing.attemptNumber) {
    return candidate.attemptNumber > existing.attemptNumber;
  }

  if (
    candidate.semesterNumber !== null &&
    existing.semesterNumber !== null &&
    candidate.semesterNumber !== existing.semesterNumber
  ) {
    return candidate.semesterNumber > existing.semesterNumber;
  }

  const candTime = candidate.raw.recordedAt
    ? Date.parse(candidate.raw.recordedAt)
    : NaN;
  const existTime = existing.raw.recordedAt
    ? Date.parse(existing.raw.recordedAt)
    : NaN;
  if (
    Number.isFinite(candTime) &&
    Number.isFinite(existTime) &&
    candTime !== existTime
  ) {
    return candTime > existTime;
  }

  return candidate.idx > existing.idx;
}

function selectEffectiveEntriesByRepeatPolicy(
  candidates: NormalizedInternalEntry[],
  repeatPolicy: RepeatPolicy
): Set<number> {
  if (repeatPolicy === "all") {
    return new Set(candidates.map((c) => c.idx));
  }

  const chosen = new Map<string, NormalizedInternalEntry>();

  for (const cand of candidates) {
    const existing = chosen.get(cand.moduleKey);
    if (!existing) {
      chosen.set(cand.moduleKey, cand);
      continue;
    }

    if (repeatPolicy === "highest") {
      if (
        cand.effectiveGradePoint > existing.effectiveGradePoint ||
        (cand.effectiveGradePoint === existing.effectiveGradePoint &&
          isLaterGpaAttempt(cand, existing))
      ) {
        chosen.set(cand.moduleKey, cand);
      }
    } else if (repeatPolicy === "latest") {
      if (isLaterGpaAttempt(cand, existing)) {
        chosen.set(cand.moduleKey, cand);
      }
    }
  }

  return new Set(Array.from(chosen.values(), (c) => c.idx));
}

export function calculateSemesterAndCumulativeGPA(
  entries: GpaCalculationEntry[],
  policy?: Partial<GpaPolicySettings>
): CumulativeAndSemesterGpaResult {
  const rawPlaces = policy?.decimal_places ?? 2;
  const decimalPlaces = Number.isFinite(rawPlaces)
    ? Math.max(0, Math.min(6, Math.trunc(rawPlaces)))
    : 2;
  const repeatPolicy: RepeatPolicy = policy?.repeat_grade_policy ?? "highest";
  const includeFailed = policy?.include_failed_in_gpa ?? true;
  const excludeIncomplete = policy?.exclude_incomplete_from_gpa !== false;
  const excludeWithdrawn = policy?.exclude_withdrawn_from_gpa !== false;
  const includeAbsentAsZero = Boolean(policy?.include_absent_as_zero);

  const normalizedEntries: NormalizedInternalEntry[] = entries.map(
    (entry, idx) => {
      const credits = Number(entry.credits);
      const validCredits = Number.isFinite(credits) && credits > 0;
      const moduleType: ModuleType = entry.moduleType ?? "core";
      const countsTowardGpa =
        entry.countsTowardGpa !== false && moduleType !== "non_gpa";

      const semesterNumber =
        typeof entry.semesterNumber === "number" &&
        Number.isFinite(entry.semesterNumber) &&
        entry.semesterNumber >= 1
          ? Math.trunc(entry.semesterNumber)
          : null;

      const semesterId = entry.semesterId ?? null;
      const semesterName =
        entry.semesterName?.trim() ||
        (semesterNumber !== null
          ? `Semester ${semesterNumber}`
          : "Unassigned Semester");

      const semesterKey =
        semesterNumber !== null
          ? `sem-num:${semesterNumber}`
          : semesterId
            ? `sem-id:${semesterId}`
            : "sem-unassigned";

      const isCommon =
        typeof entry.isCommon === "boolean"
          ? entry.isCommon
          : entry.departmentId === null || entry.departmentId === undefined
            ? semesterNumber === null ||
              semesterNumber === 1 ||
              semesterNumber === 2
            : false;

      const rawGrade = (entry.grade ?? "").trim();
      const inferredSpecial = resolveSpecialStatusFromToken(rawGrade);
      const resultStatus: ResultStatus =
        entry.resultStatus ?? inferredSpecial?.status ?? "graded";

      const grade =
        rawGrade || defaultGradeTokenForStatus(resultStatus, "E");
      const upperGrade = grade.toUpperCase();

      const attemptNumber =
        typeof entry.attemptNumber === "number" &&
        Number.isFinite(entry.attemptNumber) &&
        entry.attemptNumber >= 1
          ? Math.trunc(entry.attemptNumber)
          : 1;

      const moduleKey =
        entry.moduleId?.trim() ||
        entry.moduleCode?.trim().toUpperCase() ||
        `anon-${idx}`;

      let effectiveGradePoint = Number.isFinite(entry.gradePoint)
        ? Number(entry.gradePoint)
        : 0;
      let preRepeatExclusion: GpaExclusionReason = null;

      if (!validCredits) {
        preRepeatExclusion = "invalid_credits";
      } else if (!countsTowardGpa) {
        preRepeatExclusion = "non_gpa_module";
      } else if (resultStatus === "exempt") {
        preRepeatExclusion = "exempt";
        effectiveGradePoint = 0;
      } else if (resultStatus === "incomplete") {
        if (excludeIncomplete) {
          preRepeatExclusion = "incomplete";
          effectiveGradePoint = 0;
        }
      } else if (resultStatus === "withdrawn") {
        if (excludeWithdrawn) {
          preRepeatExclusion = "withdrawn";
          effectiveGradePoint = 0;
        }
      } else if (resultStatus === "absent") {
        const hasRecordedFailGrade =
          upperGrade === "E" || upperGrade === "F";
        if (includeAbsentAsZero || hasRecordedFailGrade) {
          effectiveGradePoint = 0;
        } else {
          preRepeatExclusion = "absent";
          effectiveGradePoint = 0;
        }
      }

      const isFailed =
        effectiveGradePoint <= 0 ||
        upperGrade === "E" ||
        upperGrade === "F" ||
        (resultStatus === "absent" && includeAbsentAsZero);

      return {
        idx,
        raw: entry,
        moduleKey,
        semesterKey,
        semesterId,
        semesterNumber,
        semesterName,
        moduleType,
        countsTowardGpa,
        isCommon,
        credits: validCredits ? credits : 0,
        validCredits,
        grade,
        resultStatus,
        attemptNumber,
        effectiveGradePoint,
        isFailed,
        preRepeatExclusion,
      };
    }
  );

  // Cumulative repeat selection across all GPA-evaluatable attempts
  const gpaCandidates = normalizedEntries.filter(
    (e) => e.preRepeatExclusion === null
  );
  const winningCumulativeIdxs = selectEffectiveEntriesByRepeatPolicy(
    gpaCandidates,
    repeatPolicy
  );

  // Per-semester repeat selection (deduplicates only multiple sittings within the same semester)
  const candidatesBySemester = new Map<string, NormalizedInternalEntry[]>();
  for (const cand of gpaCandidates) {
    const list = candidatesBySemester.get(cand.semesterKey) ?? [];
    list.push(cand);
    candidatesBySemester.set(cand.semesterKey, list);
  }
  const winningSemesterIdxs = new Set<number>();
  for (const semList of candidatesBySemester.values()) {
    const winners = selectEffectiveEntriesByRepeatPolicy(semList, repeatPolicy);
    winners.forEach((id) => winningSemesterIdxs.add(id));
  }

  let totalGpaCredits = 0;
  let totalWeightedPoints = 0;
  let countedModuleCount = 0;
  let incompleteCount = 0;
  let withdrawnCount = 0;
  let absentCount = 0;
  let exemptCount = 0;

  const earnedByModule = new Map<string, number>();
  const attemptedByModule = new Map<string, number>();
  const nonGpaByModule = new Map<string, number>();
  const exemptByModule = new Map<string, number>();

  const rows: TraceableModuleGpaRow[] = [];

  for (const item of normalizedEntries) {
    if (item.resultStatus === "incomplete") incompleteCount += 1;
    if (item.resultStatus === "withdrawn") withdrawnCount += 1;
    if (item.resultStatus === "absent") absentCount += 1;
    if (item.resultStatus === "exempt") exemptCount += 1;

    if (item.validCredits && item.resultStatus !== "withdrawn") {
      const prevAttempted = attemptedByModule.get(item.moduleKey) ?? 0;
      if (item.credits > prevAttempted) {
        attemptedByModule.set(item.moduleKey, item.credits);
      }
    }

    if (
      item.validCredits &&
      !item.countsTowardGpa &&
      item.resultStatus !== "withdrawn" &&
      item.resultStatus !== "incomplete" &&
      item.resultStatus !== "absent"
    ) {
      nonGpaByModule.set(
        item.moduleKey,
        Math.max(nonGpaByModule.get(item.moduleKey) ?? 0, item.credits)
      );
    }

    if (item.validCredits && item.resultStatus === "exempt") {
      exemptByModule.set(
        item.moduleKey,
        Math.max(exemptByModule.get(item.moduleKey) ?? 0, item.credits)
      );
    }

    let exclusionReason: GpaExclusionReason = item.preRepeatExclusion;
    let includedInGpa = false;

    if (exclusionReason === null) {
      if (!winningCumulativeIdxs.has(item.idx)) {
        exclusionReason = "superseded_attempt";
      } else if (!includeFailed && item.isFailed) {
        exclusionReason = "failed_excluded";
      } else {
        includedInGpa = true;
      }
    }

    const includedInSemesterGpa =
      item.preRepeatExclusion === null &&
      winningSemesterIdxs.has(item.idx) &&
      (includeFailed || !item.isFailed);

    const passedNonGpa =
      item.validCredits &&
      !item.countsTowardGpa &&
      item.resultStatus === "graded" &&
      (item.effectiveGradePoint > 0 ||
        ["P", "PASS", "S", "SAT"].includes(item.grade.toUpperCase()));

    const earnedCredit =
      item.validCredits &&
      ((item.resultStatus === "exempt") ||
        passedNonGpa ||
        (item.countsTowardGpa &&
          item.resultStatus === "graded" &&
          item.effectiveGradePoint > 0));

    if (earnedCredit) {
      earnedByModule.set(
        item.moduleKey,
        Math.max(earnedByModule.get(item.moduleKey) ?? 0, item.credits)
      );
    }

    const weightedPoints = includedInGpa
      ? roundToPlaces(item.credits * item.effectiveGradePoint, 4)
      : 0;

    if (includedInGpa) {
      countedModuleCount += 1;
      totalGpaCredits += item.credits;
      totalWeightedPoints += item.credits * item.effectiveGradePoint;
    }

    rows.push({
      id: item.raw.id,
      moduleKey: item.moduleKey,
      moduleId: item.raw.moduleId ?? null,
      moduleCode: item.raw.moduleCode?.trim() || "—",
      moduleTitle: item.raw.moduleTitle?.trim() || "Untitled Module",
      moduleType: item.moduleType,
      countsTowardGpa: item.countsTowardGpa,
      isCommon: item.isCommon,
      departmentId: item.raw.departmentId ?? null,
      semesterId: item.semesterId,
      semesterNumber: item.semesterNumber,
      semesterName: item.semesterName,
      credits: item.credits,
      marks:
        typeof item.raw.marks === "number" && Number.isFinite(item.raw.marks)
          ? item.raw.marks
          : null,
      grade: item.grade,
      effectiveGradePoint: item.effectiveGradePoint,
      weightedPoints,
      resultStatus: item.resultStatus,
      attemptNumber: item.attemptNumber,
      includedInGpa,
      includedInSemesterGpa,
      earnedCredit,
      exclusionReason,
    });
  }

  // Build per-semester breakdown
  const semGroups = new Map<
    string,
    {
      semesterKey: string;
      semesterId: string | null;
      semesterNumber: number | null;
      semesterName: string;
      rows: TraceableModuleGpaRow[];
    }
  >();

  for (const row of rows) {
    const key =
      row.semesterNumber !== null
        ? `sem-num:${row.semesterNumber}`
        : row.semesterId
          ? `sem-id:${row.semesterId}`
          : "sem-unassigned";
    const existing = semGroups.get(key);
    if (existing) {
      if (!existing.semesterId && row.semesterId) {
        existing.semesterId = row.semesterId;
      }
      existing.rows.push(row);
    } else {
      semGroups.set(key, {
        semesterKey: key,
        semesterId: row.semesterId,
        semesterNumber: row.semesterNumber,
        semesterName: row.semesterName,
        rows: [row],
      });
    }
  }

  const buildSemesterBreakdown = (
    semesterKey: string,
    semesterId: string | null,
    semesterNumber: number | null,
    semesterName: string,
    semRows: TraceableModuleGpaRow[]
  ): SemesterGpaBreakdown => {
    let gpaCredits = 0;
    let semWeighted = 0;
    let gpaModuleCount = 0;
    let semInc = 0;
    let semWd = 0;
    let semAbs = 0;
    let semEx = 0;

    const semEarnedByMod = new Map<string, number>();
    const semTotalByMod = new Map<string, number>();
    const semNonGpaByMod = new Map<string, number>();
    const semExemptByMod = new Map<string, number>();

    for (const r of semRows) {
      if (r.resultStatus === "incomplete") semInc += 1;
      if (r.resultStatus === "withdrawn") semWd += 1;
      if (r.resultStatus === "absent") semAbs += 1;
      if (r.resultStatus === "exempt") semEx += 1;

      if (r.credits > 0 && r.resultStatus !== "withdrawn") {
        semTotalByMod.set(
          r.moduleKey,
          Math.max(semTotalByMod.get(r.moduleKey) ?? 0, r.credits)
        );
      }
      if (
        r.credits > 0 &&
        !r.countsTowardGpa &&
        r.resultStatus !== "withdrawn" &&
        r.resultStatus !== "incomplete" &&
        r.resultStatus !== "absent"
      ) {
        semNonGpaByMod.set(
          r.moduleKey,
          Math.max(semNonGpaByMod.get(r.moduleKey) ?? 0, r.credits)
        );
      }
      if (r.credits > 0 && r.resultStatus === "exempt") {
        semExemptByMod.set(
          r.moduleKey,
          Math.max(semExemptByMod.get(r.moduleKey) ?? 0, r.credits)
        );
      }
      if (r.earnedCredit) {
        semEarnedByMod.set(
          r.moduleKey,
          Math.max(semEarnedByMod.get(r.moduleKey) ?? 0, r.credits)
        );
      }
      if (r.includedInSemesterGpa) {
        gpaModuleCount += 1;
        gpaCredits += r.credits;
        semWeighted += r.credits * r.effectiveGradePoint;
      }
    }

    const sumMap = (m: Map<string, number>) =>
      roundToPlaces(
        Array.from(m.values()).reduce((acc, v) => acc + v, 0),
        2
      );

    return {
      semesterKey,
      semesterId,
      semesterNumber,
      semesterName,
      gpa: gpaCredits > 0 ? roundToPlaces(semWeighted / gpaCredits, decimalPlaces) : 0,
      gpaCredits: roundToPlaces(gpaCredits, 2),
      earnedCredits: sumMap(semEarnedByMod),
      totalCredits: sumMap(semTotalByMod),
      nonGpaCredits: sumMap(semNonGpaByMod),
      exemptCredits: sumMap(semExemptByMod),
      totalWeightedPoints: roundToPlaces(semWeighted, 2),
      moduleCount: semRows.length,
      gpaModuleCount,
      incompleteCount: semInc,
      withdrawnCount: semWd,
      absentCount: semAbs,
      exemptCount: semEx,
    };
  };

  const semesters = Array.from(semGroups.values())
    .map((g) =>
      buildSemesterBreakdown(
        g.semesterKey,
        g.semesterId,
        g.semesterNumber,
        g.semesterName,
        g.rows
      )
    )
    .sort((a, b) => {
      const aNum = a.semesterNumber ?? 999;
      const bNum = b.semesterNumber ?? 999;
      if (aNum !== bNum) return aNum - bNum;
      return a.semesterName.localeCompare(b.semesterName);
    });

  const standardSemesters: SemesterGpaBreakdown[] = [1, 2, 3, 4, 5, 6, 7, 8].map(
    (num) => {
      const existing = semesters.find((s) => s.semesterNumber === num);
      if (existing) return existing;
      return buildSemesterBreakdown(
        `sem-num:${num}`,
        null,
        num,
        `Semester ${num}`,
        []
      );
    }
  );

  const sumValues = (m: Map<string, number>) =>
    roundToPlaces(
      Array.from(m.values()).reduce((acc, v) => acc + v, 0),
      2
    );

  const cumulativeGpa =
    totalGpaCredits > 0
      ? roundToPlaces(totalWeightedPoints / totalGpaCredits, decimalPlaces)
      : 0;

  return {
    cumulativeGpa,
    totalGpaCredits: roundToPlaces(totalGpaCredits, 2),
    totalEarnedCredits: sumValues(earnedByModule),
    totalAttemptedCredits: sumValues(attemptedByModule),
    nonGpaCredits: sumValues(nonGpaByModule),
    exemptCredits: sumValues(exemptByModule),
    totalWeightedPoints: roundToPlaces(totalWeightedPoints, 2),
    countedModuleCount,
    totalEntryCount: rows.length,
    incompleteCount,
    withdrawnCount,
    absentCount,
    exemptCount,
    semesters,
    standardSemesters,
    rows,
  };
}
