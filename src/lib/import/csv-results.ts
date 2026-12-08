import { z } from "zod";
import {
  DEFAULT_GRADING_SCALE,
  resolveCanonicalGradeLetter,
  resolveGradeFromMarks,
  resolveSpecialStatusFromToken,
} from "@/lib/academics/gpa";
import type { GradeRule, ResultStatus } from "@/types/database";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export type CanonicalResultField =
  | "registration_number"
  | "student_id"
  | "index_number"
  | "module_code"
  | "marks"
  | "grade"
  | "credits"
  | "result_status"
  | "attempt_number";

export const RESULT_COLUMN_ALIASES: Record<CanonicalResultField, string[]> = {
  registration_number: [
    "registration_number",
    "registration number",
    "registration no",
    "reg no",
    "reg_no",
    "reg number",
    "regno",
    "student reg no",
    "student registration number",
  ],
  student_id: ["student_id", "student id", "studentid", "sid", "stu id"],
  index_number: ["index_number", "index number", "index no", "index_no", "index"],
  module_code: [
    "module_code",
    "module code",
    "course_code",
    "course code",
    "subject_code",
    "subject code",
    "module",
    "course",
    "code",
  ],
  marks: ["marks", "mark", "score", "total", "total_marks", "percentage", "percent"],
  grade: ["grade", "letter_grade", "letter grade", "final_grade", "final grade"],
  credits: ["credits", "credit", "credit_hours", "credits_earned"],
  result_status: ["result_status", "status", "attempt_status"],
  attempt_number: ["attempt_number", "attempt", "attempt_no", "attempts"],
};

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

export function autoDetectResultColumnMappings(
  headers: string[]
): Record<string, CanonicalResultField | "__ignore__"> {
  const mapping: Record<string, CanonicalResultField | "__ignore__"> = {};
  const usedTargets = new Set<CanonicalResultField>();

  for (const header of headers) {
    const norm = normalizeHeaderKey(header);
    let matched: CanonicalResultField | null = null;
    for (const [field, aliases] of Object.entries(RESULT_COLUMN_ALIASES) as Array<
      [CanonicalResultField, string[]]
    >) {
      if (usedTargets.has(field)) continue;
      if (aliases.some((alias) => normalizeHeaderKey(alias) === norm)) {
        matched = field;
        break;
      }
    }
    if (matched) {
      usedTargets.add(matched);
      mapping[header] = matched;
    } else {
      mapping[header] = "__ignore__";
    }
  }

  return mapping;
}

export interface ResultImportRowInput {
  rowNumber: number;
  registration_number?: string | null;
  student_id?: string | null;
  index_number?: string | null;
  module_code?: string | null;
  marks?: number | string | null;
  grade?: string | null;
  credits?: number | string | null;
  result_status?: string | null;
  attempt_number?: number | string | null;
}

export interface ResultStudentLookup {
  id: string;
  registration_number: string;
  student_id: string | null;
  index_number: string | null;
  full_name: string;
  department_id: string | null;
}

export interface ResultModuleLookup {
  id: string;
  code: string;
  title: string;
  credits: number;
  department_id: string | null;
  semester_id: string | null;
  semester_number: number | null;
  is_common: boolean;
  is_archived: boolean;
}

export interface ValidatedResultImportRow {
  rowNumber: number;
  student: ResultStudentLookup;
  module: ResultModuleLookup;
  marks: number | null;
  grade: string;
  grade_point: number;
  credits: number;
  result_status: ResultStatus;
  attempt_number: number;
  action: "insert" | "update" | "skip_existing";
  existingResultId?: string;
}

export interface ResultImportRowError {
  rowNumber: number;
  identifier: string;
  message: string;
}

export interface ResultImportDuplicate {
  rowNumber: number;
  identifier: string;
  moduleCode: string;
  reason: string;
  inFile: boolean;
}

export interface ResultImportValidationSummary {
  totalRows: number;
  inserts: ValidatedResultImportRow[];
  updates: ValidatedResultImportRow[];
  skippedExisting: ValidatedResultImportRow[];
  duplicates: ResultImportDuplicate[];
  errors: ResultImportRowError[];
}

const rawIdentifierSchema = z
  .string()
  .trim()
  .max(64, "Identifier too long")
  .refine((v) => !CONTROL_CHARS_RE.test(v), "Contains invalid control characters");

function cleanString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str.length > 0 ? str : null;
}

function parseFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function extractResultRowFromMapping(
  rawRow: Record<string, unknown>,
  rowNumber: number,
  mapping?: Record<string, string>
): ResultImportRowInput {
  if (!mapping) {
    return {
      rowNumber,
      registration_number: cleanString(
        rawRow.registration_number ?? rawRow.reg_no ?? rawRow.RegistrationNumber
      ),
      student_id: cleanString(rawRow.student_id ?? rawRow.StudentID),
      index_number: cleanString(rawRow.index_number ?? rawRow.IndexNumber),
      module_code: cleanString(rawRow.module_code ?? rawRow.course_code ?? rawRow.code),
      marks: (rawRow.marks ?? rawRow.score ?? null) as number | string | null,
      grade: cleanString(rawRow.grade),
      credits: (rawRow.credits ?? null) as number | string | null,
      result_status: cleanString(rawRow.result_status ?? rawRow.status),
      attempt_number: (rawRow.attempt_number ?? rawRow.attempt ?? null) as
        | number
        | string
        | null,
    };
  }

  const extracted: ResultImportRowInput = { rowNumber };
  for (const [header, target] of Object.entries(mapping)) {
    if (!target || target === "__ignore__") continue;
    const val = rawRow[header];
    switch (target as CanonicalResultField) {
      case "registration_number":
        extracted.registration_number = cleanString(val);
        break;
      case "student_id":
        extracted.student_id = cleanString(val);
        break;
      case "index_number":
        extracted.index_number = cleanString(val);
        break;
      case "module_code":
        extracted.module_code = cleanString(val);
        break;
      case "marks":
        extracted.marks = (val ?? null) as number | string | null;
        break;
      case "grade":
        extracted.grade = cleanString(val);
        break;
      case "credits":
        extracted.credits = (val ?? null) as number | string | null;
        break;
      case "result_status":
        extracted.result_status = cleanString(val);
        break;
      case "attempt_number":
        extracted.attempt_number = (val ?? null) as number | string | null;
        break;
    }
  }
  return extracted;
}

export function validateAndPrepareResultImportRows(params: {
  rows: ResultImportRowInput[];
  semesterId: string;
  semesterNumber: number;
  departmentId: string | null;
  defaultModule: ResultModuleLookup | null;
  studentsByReg: Map<string, ResultStudentLookup>;
  studentsByStudentId: Map<string, ResultStudentLookup>;
  studentsByIndex: Map<string, ResultStudentLookup>;
  modulesByCode: Map<string, ResultModuleLookup>;
  existingResultsByKey: Map<string, { id: string }>;
  gradingScale?: GradeRule[];
  updateExisting?: boolean;
  isDepartmentScoped?: boolean;
  assignedDepartmentId?: string | null;
}): ResultImportValidationSummary {
  const {
    rows,
    semesterNumber,
    departmentId,
    defaultModule,
    studentsByReg,
    studentsByStudentId,
    studentsByIndex,
    modulesByCode,
    existingResultsByKey,
    gradingScale = DEFAULT_GRADING_SCALE,
    updateExisting = false,
    isDepartmentScoped = false,
    assignedDepartmentId = null,
  } = params;

  const inserts: ValidatedResultImportRow[] = [];
  const updates: ValidatedResultImportRow[] = [];
  const skippedExisting: ValidatedResultImportRow[] = [];
  const duplicates: ResultImportDuplicate[] = [];
  const errors: ResultImportRowError[] = [];

  const seenStudentModuleKeys = new Set<string>();

  for (const row of rows) {
    const reg = cleanString(row.registration_number);
    const stuId = cleanString(row.student_id);
    const idx = cleanString(row.index_number);
    const identifier = reg ?? stuId ?? idx ?? `Row ${row.rowNumber}`;

    if (!reg && !stuId && !idx) {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message:
          "Missing student identifier (Registration Number, Student ID, or Index Number required).",
      });
      continue;
    }

    for (const val of [reg, stuId, idx]) {
      if (val && !rawIdentifierSchema.safeParse(val).success) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: "Student identifier contains invalid characters or exceeds 64 characters.",
        });
        continue;
      }
    }

    // Match student uniquely across provided identifiers
    const matchedStudents = new Map<string, ResultStudentLookup>();
    if (reg) {
      const m = studentsByReg.get(reg.toUpperCase());
      if (m) matchedStudents.set(m.id, m);
    }
    if (stuId) {
      const m = studentsByStudentId.get(stuId.toUpperCase());
      if (m) matchedStudents.set(m.id, m);
    }
    if (idx) {
      const m = studentsByIndex.get(idx.toLowerCase());
      if (m) matchedStudents.set(m.id, m);
    }

    if (matchedStudents.size === 0) {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message: `Student not found for identifier "${identifier}".`,
      });
      continue;
    }
    if (matchedStudents.size > 1) {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message:
          "Identifier conflict: Registration Number, Student ID, and Index Number match different students.",
      });
      continue;
    }

    const student = Array.from(matchedStudents.values())[0];

    if (isDepartmentScoped && assignedDepartmentId) {
      if (student.department_id && student.department_id !== assignedDepartmentId) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message:
            "Department Representatives cannot import results for students in other departments.",
        });
        continue;
      }
    }

    // Resolve module (from row module_code or selected defaultModule)
    const modCodeRaw = cleanString(row.module_code);
    let targetModule: ResultModuleLookup | null = null;
    if (modCodeRaw) {
      targetModule = modulesByCode.get(modCodeRaw.toUpperCase()) ?? null;
      if (!targetModule) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: `Module "${modCodeRaw}" not found.`,
        });
        continue;
      }
    } else if (defaultModule) {
      targetModule = defaultModule;
    } else {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message: "Module code is missing and no target module was selected.",
      });
      continue;
    }

    if (targetModule.is_archived) {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message: `Module ${targetModule.code} is archived and cannot receive new imports.`,
      });
      continue;
    }

    // Enforce Semester 1-2 common vs Semester 3+ department rules
    if (semesterNumber >= 3 && departmentId && targetModule.department_id) {
      if (targetModule.department_id !== departmentId) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: `Module ${targetModule.code} belongs to a different department than the selected department.`,
        });
        continue;
      }
    }

    // In-file duplicate check per (student, module)
    const dedupeKey = `${student.id}:${targetModule.id}`;
    if (seenStudentModuleKeys.has(dedupeKey)) {
      duplicates.push({
        rowNumber: row.rowNumber,
        identifier: student.registration_number,
        moduleCode: targetModule.code,
        reason: `Duplicate result row for ${student.registration_number} and ${targetModule.code} in CSV.`,
        inFile: true,
      });
      continue;
    }
    seenStudentModuleKeys.add(dedupeKey);

    // Validate credits
    const rawCredits = parseFiniteNumber(row.credits);
    let resolvedCredits = Number(targetModule.credits);
    if (rawCredits !== null) {
      if (Number.isNaN(rawCredits) || rawCredits <= 0 || rawCredits > 30) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: "Credits must be a valid positive number (up to 30).",
        });
        continue;
      }
      resolvedCredits = rawCredits;
    }

    // Validate attempt_number
    const rawAttempt = parseFiniteNumber(row.attempt_number);
    let attemptNumber = 1;
    if (rawAttempt !== null) {
      if (Number.isNaN(rawAttempt) || !Number.isInteger(rawAttempt) || rawAttempt < 1 || rawAttempt > 20) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: "Attempt number must be a positive integer between 1 and 20.",
        });
        continue;
      }
      attemptNumber = rawAttempt;
    }

    // Validate marks, grade, and result_status
    const rawMarks = parseFiniteNumber(row.marks);
    const rawGrade = cleanString(row.grade);
    const rawStatus = cleanString(row.result_status);

    let resolvedStatus: ResultStatus = "graded";
    let resolvedMarks: number | null = null;
    let resolvedGrade = "";
    let resolvedGradePoint = 0;

    const statusToken = rawStatus ? resolveSpecialStatusFromToken(rawStatus) : null;
    const gradeSpecialToken = rawGrade ? resolveSpecialStatusFromToken(rawGrade) : null;

    if (statusToken || gradeSpecialToken) {
      const special = statusToken ?? gradeSpecialToken!;
      resolvedStatus = special.status;
      resolvedGrade = special.grade;
      resolvedGradePoint = 0;
      resolvedMarks = null;
    } else if (rawMarks !== null) {
      if (Number.isNaN(rawMarks) || rawMarks < 0 || rawMarks > 100) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: "Marks must be a finite number between 0 and 100.",
        });
        continue;
      }
      resolvedMarks = Math.round(rawMarks * 100) / 100;
      const fromMarks = resolveGradeFromMarks(resolvedMarks, gradingScale);
      if (rawGrade) {
        const canonical = resolveCanonicalGradeLetter(rawGrade, gradingScale);
        if (!canonical) {
          errors.push({
            rowNumber: row.rowNumber,
            identifier,
            message: `Unrecognized grade "${rawGrade}" for active grading scale.`,
          });
          continue;
        }
        resolvedGrade = canonical.grade;
        resolvedGradePoint = canonical.gradePoint;
      } else {
        resolvedGrade = fromMarks.grade;
        resolvedGradePoint = fromMarks.gradePoint;
      }
    } else if (rawGrade) {
      const canonical = resolveCanonicalGradeLetter(rawGrade, gradingScale);
      if (!canonical) {
        errors.push({
          rowNumber: row.rowNumber,
          identifier,
          message: `Unrecognized grade "${rawGrade}" for active grading scale.`,
        });
        continue;
      }
      resolvedGrade = canonical.grade;
      resolvedGradePoint = canonical.gradePoint;
      resolvedMarks = null;
    } else {
      errors.push({
        rowNumber: row.rowNumber,
        identifier,
        message: "Either Marks (0-100) or Grade must be provided.",
      });
      continue;
    }

    const existing = existingResultsByKey.get(dedupeKey);
    if (existing) {
      if (updateExisting) {
        updates.push({
          rowNumber: row.rowNumber,
          student,
          module: targetModule,
          marks: resolvedMarks,
          grade: resolvedGrade,
          grade_point: resolvedGradePoint,
          credits: resolvedCredits,
          result_status: resolvedStatus,
          attempt_number: attemptNumber,
          action: "update",
          existingResultId: existing.id,
        });
      } else {
        const item: ValidatedResultImportRow = {
          rowNumber: row.rowNumber,
          student,
          module: targetModule,
          marks: resolvedMarks,
          grade: resolvedGrade,
          grade_point: resolvedGradePoint,
          credits: resolvedCredits,
          result_status: resolvedStatus,
          attempt_number: attemptNumber,
          action: "skip_existing",
          existingResultId: existing.id,
        };
        skippedExisting.push(item);
        duplicates.push({
          rowNumber: row.rowNumber,
          identifier: student.registration_number,
          moduleCode: targetModule.code,
          reason: `Existing result found for ${student.registration_number} in ${targetModule.code}. Enable "Update existing results" to overwrite.`,
          inFile: false,
        });
      }
    } else {
      inserts.push({
        rowNumber: row.rowNumber,
        student,
        module: targetModule,
        marks: resolvedMarks,
        grade: resolvedGrade,
        grade_point: resolvedGradePoint,
        credits: resolvedCredits,
        result_status: resolvedStatus,
        attempt_number: attemptNumber,
        action: "insert",
      });
    }
  }

  return {
    totalRows: rows.length,
    inserts,
    updates,
    skippedExisting,
    duplicates,
    errors,
  };
}
