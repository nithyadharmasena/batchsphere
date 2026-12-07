import type { GradeRule } from "@/types/database";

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
  const match = scale.find(
    (r) => r.grade.toUpperCase() === grade.trim().toUpperCase()
  );
  return match ? match.grade_point : null;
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
