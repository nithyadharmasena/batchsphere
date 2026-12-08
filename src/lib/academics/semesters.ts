import type { SemesterStatus } from "@/types/database";

export const STANDARD_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type StandardSemesterNumber = (typeof STANDARD_SEMESTERS)[number];

export const MIN_SEMESTER_NUMBER = 1;
export const MAX_SEMESTER_NUMBER = 12;

export const SEMESTER_STATUS_OPTIONS: readonly {
  value: SemesterStatus;
  label: string;
}[] = [
  { value: "planned", label: "Planned" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
] as const;

export interface SemesterYearClassification {
  yearNumber: number | null;
  yearLabel: string;
  phaseLabel: string;
  shortPhase: string;
  isCommonFoundation: boolean;
  isExtended: boolean;
}

export function isCommonFoundationSemester(
  semesterNumber: number | null | undefined
): boolean {
  return semesterNumber === 1 || semesterNumber === 2;
}

export function isStandardSemesterNumber(
  semesterNumber: number | null | undefined
): semesterNumber is StandardSemesterNumber {
  return (
    typeof semesterNumber === "number" &&
    Number.isInteger(semesterNumber) &&
    semesterNumber >= 1 &&
    semesterNumber <= 8
  );
}

export function formatStandardSemesterName(semesterNumber: number): string {
  return `Semester ${semesterNumber}`;
}

export function getSemesterYearClassification(
  semesterNumber: number | null | undefined
): SemesterYearClassification {
  if (
    typeof semesterNumber !== "number" ||
    !Number.isFinite(semesterNumber) ||
    semesterNumber < 1
  ) {
    return {
      yearNumber: null,
      yearLabel: "Unassigned",
      phaseLabel: "Unassigned Semester",
      shortPhase: "Unassigned",
      isCommonFoundation: false,
      isExtended: false,
    };
  }

  const num = Math.trunc(semesterNumber);
  if (num === 1 || num === 2) {
    return {
      yearNumber: 1,
      yearLabel: "Year 1",
      phaseLabel: "Year 1 — Common Foundation",
      shortPhase: "Common Foundation",
      isCommonFoundation: true,
      isExtended: false,
    };
  }
  if (num === 3 || num === 4) {
    return {
      yearNumber: 2,
      yearLabel: "Year 2",
      phaseLabel: "Year 2 — Department Curriculum",
      shortPhase: "Department",
      isCommonFoundation: false,
      isExtended: false,
    };
  }
  if (num === 5 || num === 6) {
    return {
      yearNumber: 3,
      yearLabel: "Year 3",
      phaseLabel: "Year 3 — Department Curriculum",
      shortPhase: "Department",
      isCommonFoundation: false,
      isExtended: false,
    };
  }
  if (num === 7 || num === 8) {
    return {
      yearNumber: 4,
      yearLabel: "Year 4",
      phaseLabel: "Year 4 — Final Year",
      shortPhase: "Final Year",
      isCommonFoundation: false,
      isExtended: false,
    };
  }

  return {
    yearNumber: Math.ceil(num / 2),
    yearLabel: "Extended",
    phaseLabel: "Extended / Additional Semester",
    shortPhase: "Extended",
    isCommonFoundation: false,
    isExtended: true,
  };
}

export function resolveModuleDefaultScope(
  semesterNumber: number | null | undefined
): {
  defaultIsCommon: boolean;
  requiresDepartmentByDefault: boolean;
} {
  const isCommon = isCommonFoundationSemester(semesterNumber);
  return {
    defaultIsCommon: isCommon,
    requiresDepartmentByDefault:
      typeof semesterNumber === "number" &&
      Number.isFinite(semesterNumber) &&
      semesterNumber >= 3,
  };
}

/**
 * Computes deterministic YYYY-MM-DD start and end dates for a 6-month semester
 * offset from an academic year's start date using UTC calendar arithmetic.
 */
export function computeStandardSemesterDates(
  academicYearStartDate: string | null | undefined,
  semesterNumber: number
): { start_date: string; end_date: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
    (academicYearStartDate ?? "").trim()
  );
  const baseYear = match ? Number(match[1]) : 2025;
  const baseMonthIndex = match ? Number(match[2]) - 1 : 0;
  const baseDay = match ? Number(match[3]) : 1;

  const semOffsetMonths = Math.max(0, Math.trunc(semesterNumber) - 1) * 6;
  const startUtc = new Date(
    Date.UTC(baseYear, baseMonthIndex + semOffsetMonths, baseDay)
  );
  const endUtc = new Date(
    Date.UTC(baseYear, baseMonthIndex + semOffsetMonths + 6, baseDay - 1)
  );

  const toIsoDate = (dt: Date): string => dt.toISOString().slice(0, 10);
  return {
    start_date: toIsoDate(startUtc),
    end_date: toIsoDate(endUtc),
  };
}

export function sortSemestersAsc<
  T extends {
    semester_number: number;
    start_date?: string | null;
    name?: string;
  },
>(semesters: readonly T[]): T[] {
  return [...semesters].sort((a, b) => {
    if (a.semester_number !== b.semester_number) {
      return a.semester_number - b.semester_number;
    }
    const aDate = a.start_date ?? "";
    const bDate = b.start_date ?? "";
    if (aDate !== bDate) {
      return aDate.localeCompare(bDate);
    }
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

export interface SemesterYearGroup<T> {
  key: string;
  yearNumber: number | null;
  title: string;
  isCommonFoundation: boolean;
  isExtended: boolean;
  semesters: T[];
}

export function groupSemestersByYear<
  T extends {
    semester_number: number;
    start_date?: string | null;
    name?: string;
  },
>(semesters: readonly T[]): SemesterYearGroup<T>[] {
  const sorted = sortSemestersAsc(semesters);
  const groups = new Map<string, SemesterYearGroup<T>>();

  for (const sem of sorted) {
    const info = getSemesterYearClassification(sem.semester_number);
    const key = info.isExtended
      ? "extended"
      : info.yearNumber !== null
        ? `year-${info.yearNumber}`
        : "unassigned";

    const existing = groups.get(key);
    if (existing) {
      existing.semesters.push(sem);
    } else {
      groups.set(key, {
        key,
        yearNumber: info.yearNumber,
        title: info.phaseLabel,
        isCommonFoundation: info.isCommonFoundation,
        isExtended: info.isExtended,
        semesters: [sem],
      });
    }
  }

  return Array.from(groups.values());
}
