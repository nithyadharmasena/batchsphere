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
  const clamped = Math.max(0, Math.min(100, marks));
  const sorted = [...scale].sort((a, b) => b.min_marks - a.min_marks);
  for (const rule of sorted) {
    if (clamped >= rule.min_marks && clamped <= rule.max_marks) {
      return { grade: rule.grade, gradePoint: rule.grade_point };
    }
  }
  const fallback = sorted[sorted.length - 1];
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
}

export interface GpaSummary {
  gpa: number;
  totalCredits: number;
  earnedCredits: number;
  totalWeightedPoints: number;
  moduleCount: number;
}

export function calculateGPA(
  results: ResultRecord[],
  options: { decimalPlaces?: number; repeatPolicy?: "highest" | "latest" | "all" } = {}
): GpaSummary {
  const decimalPlaces = options.decimalPlaces ?? 2;
  const repeatPolicy = options.repeatPolicy ?? "highest";

  let effectiveResults = results;

  if (repeatPolicy === "highest") {
    const byModule = new Map<string, ResultRecord>();
    results.forEach((r, idx) => {
      const key = r.moduleId ?? `anon-${idx}`;
      const existing = byModule.get(key);
      if (!existing || r.gradePoint > existing.gradePoint) {
        byModule.set(key, r);
      }
    });
    effectiveResults = Array.from(byModule.values());
  }

  let totalCredits = 0;
  let earnedCredits = 0;
  let totalWeightedPoints = 0;

  for (const r of effectiveResults) {
    if (r.credits <= 0) continue;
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
    moduleCount: effectiveResults.length,
  };
}
