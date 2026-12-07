import { z } from "zod";
import {
  isValidNicOrId,
  normalizeGenderValue,
  normalizeNicValue,
  parseDateValue,
} from "@/lib/import/column-mapper";
import type { StudentCustomFieldDefinition } from "@/types/database";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const MULTILINE_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const noControlChars = (label: string) =>
  z
    .string()
    .refine(
      (v) => !CONTROL_CHARS_RE.test(v),
      `${label} contains invalid control characters`
    );

const optionalBoundedText = (label: string, maxLen: number) =>
  noControlChars(label)
    .pipe(z.string().trim().max(maxLen, `${label} too long`))
    .optional()
    .nullable();

export const studentImportRowSchema = z.object({
  registration_number: noControlChars("Registration number").pipe(
    z
      .string()
      .trim()
      .min(2, "Registration number required")
      .max(40, "Registration number too long")
      .transform((v) => v.trim().toUpperCase())
  ),
  student_id: noControlChars("Student ID")
    .pipe(
      z
        .string()
        .trim()
        .max(40, "Student ID too long")
        .transform((v) => v.trim().toUpperCase())
    )
    .optional()
    .nullable(),
  index_number: noControlChars("Index number")
    .pipe(z.string().trim().max(40, "Index number too long"))
    .optional()
    .nullable(),
  name_with_initials: optionalBoundedText("Name with initials", 160),
  full_name: noControlChars("Full name").pipe(
    z.string().trim().min(2, "Full name required").max(160, "Full name too long")
  ),
  good_name: optionalBoundedText("Good name", 80),
  nic_normalized: noControlChars("NIC")
    .pipe(
      z
        .string()
        .trim()
        .max(32, "NIC too long")
        .refine((v) => isValidNicOrId(v), "Invalid NIC or national ID format")
    )
    .optional()
    .nullable(),
  date_of_birth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date of birth must be YYYY-MM-DD")
    .optional()
    .nullable(),
  gender: optionalBoundedText("Gender", 32),
  department_code: noControlChars("Department code")
    .pipe(z.string().trim().max(16, "Department code too long"))
    .optional()
    .nullable(),
  district: optionalBoundedText("District", 80),
  school: optionalBoundedText("School", 160),
  z_score: z
    .number()
    .finite("Z-Score must be a valid number")
    .min(-5, "Z-Score out of range")
    .max(10, "Z-Score out of range")
    .optional()
    .nullable(),
  phone: noControlChars("Phone number")
    .pipe(z.string().trim().max(32, "Phone number too long"))
    .optional()
    .nullable(),
  whatsapp: optionalBoundedText("WhatsApp number", 32),
  email: z
    .string()
    .trim()
    .email("Valid email required")
    .max(254, "Email too long")
    .transform((v) => v.trim().toLowerCase())
    .optional()
    .nullable()
    .default(null),
  personal_email: z
    .string()
    .trim()
    .email("Valid personal email required")
    .max(254, "Personal email too long")
    .transform((v) => v.trim().toLowerCase())
    .optional()
    .nullable(),
  address: z
    .string()
    .refine(
      (v) => !MULTILINE_CONTROL_CHARS_RE.test(v),
      "Address contains invalid control characters"
    )
    .pipe(z.string().trim().max(500, "Address too long"))
    .optional()
    .nullable(),
  guardian_name: optionalBoundedText("Guardian name", 160),
  guardian_phone: optionalBoundedText("Guardian phone", 32),
  status: z
    .enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"])
    .optional()
    .default("pending_verification"),
  custom_fields: z
    .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
    .default({}),
});

export type StudentImportRow = z.infer<typeof studentImportRowSchema>;

export interface ImportRowDuplicate {
  rowNumber: number;
  registration_number: string;
  email: string | null;
  index_number?: string | null;
  student_id?: string | null;
  nic_normalized?: string | null;
  reason: string;
  inFile?: boolean;
}

export interface ImportRowUpdate {
  rowNumber: number;
  row: StudentImportRow;
  matchedBy:
    | "registration_number"
    | "student_id"
    | "nic_normalized"
    | "email"
    | "index_number";
  matchKey: string;
  statusProvided?: boolean;
}

export interface ImportRowWarning {
  rowNumber: number;
  message: string;
}

export interface ImportValidationResult {
  validRows: StudentImportRow[];
  updates: ImportRowUpdate[];
  duplicates: ImportRowDuplicate[];
  errors: Array<{ rowNumber: number; message: string }>;
  warnings: ImportRowWarning[];
}

export interface ValidateStudentImportOptions {
  existingStudentIds?: Set<string>;
  existingNics?: Set<string>;
  allowOverwriteExisting?: boolean;
  customFieldDefinitions?: StudentCustomFieldDefinition[];
  rowWarnings?: Map<number, string[]>;
}

function rawStringPreservingControlChars(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  return s.trim() === "" && !CONTROL_CHARS_RE.test(s) ? null : s;
}

function parseZScore(raw: unknown): { value: number | null; error?: string } {
  if (raw === null || raw === undefined) return { value: null };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, error: "z_score: Invalid number" };
    return { value: Math.round(raw * 10000) / 10000 };
  }
  const str = String(raw).trim();
  if (!str) return { value: null };
  if (CONTROL_CHARS_RE.test(str)) {
    return { value: null, error: "z_score: Contains invalid control characters" };
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return { value: null, error: `z_score: "${str}" is not a valid number` };
  }
  return { value: Math.round(num * 10000) / 10000 };
}

function validateAndCoerceCustomFields(
  rawCustom: unknown,
  definitions?: StudentCustomFieldDefinition[]
): {
  value: Record<string, string | number | boolean | null>;
  errors: string[];
  warnings: string[];
} {
  const result: Record<string, string | number | boolean | null> = {};
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rawCustom || typeof rawCustom !== "object" || Array.isArray(rawCustom)) {
    return { value: result, errors, warnings };
  }

  const defByKey = new Map<string, StudentCustomFieldDefinition>(
    (definitions ?? []).map((d) => [d.key, d])
  );

  const entries = Object.entries(rawCustom as Record<string, unknown>);
  if (entries.length > 50) {
    errors.push("custom_fields: Too many custom fields in row");
    return { value: result, errors, warnings };
  }

  for (const [key, rawVal] of entries) {
    if (!/^[a-z][a-z0-9_]{1,48}$/.test(key)) {
      warnings.push(`Ignored invalid custom field key "${key}".`);
      continue;
    }

    if (rawVal === null || rawVal === undefined) continue;
    if (typeof rawVal === "string" && rawVal.trim() === "" && !CONTROL_CHARS_RE.test(rawVal)) {
      continue;
    }

    if (typeof rawVal === "string" && CONTROL_CHARS_RE.test(rawVal)) {
      errors.push(`custom_fields.${key}: Contains invalid control characters`);
      continue;
    }

    const def = defByKey.get(key);
    if (!def) {
      if (definitions) {
        warnings.push(`Unknown custom field "${key}" was skipped.`);
        continue;
      }
      if (typeof rawVal === "string") result[key] = rawVal.trim().slice(0, 500);
      else if (typeof rawVal === "number" && Number.isFinite(rawVal)) result[key] = rawVal;
      else if (typeof rawVal === "boolean") result[key] = rawVal;
      continue;
    }

    switch (def.field_type) {
      case "text": {
        const str = String(rawVal).trim();
        if (str.length > 500) {
          errors.push(`custom_fields.${key}: Value exceeds 500 characters`);
        } else {
          result[key] = str;
        }
        break;
      }
      case "number": {
        const num = typeof rawVal === "number" ? rawVal : Number(String(rawVal).trim());
        if (!Number.isFinite(num)) {
          errors.push(`custom_fields.${key}: Expected a valid number for "${def.label}"`);
        } else {
          result[key] = num;
        }
        break;
      }
      case "date": {
        const parsedDate = parseDateValue(rawVal);
        if (!parsedDate.valid || !parsedDate.value) {
          errors.push(`custom_fields.${key}: Invalid date for "${def.label}"`);
        } else {
          result[key] = parsedDate.value;
        }
        break;
      }
      case "boolean": {
        if (typeof rawVal === "boolean") {
          result[key] = rawVal;
        } else {
          const lower = String(rawVal).trim().toLowerCase();
          if (["true", "1", "yes", "y"].includes(lower)) result[key] = true;
          else if (["false", "0", "no", "n"].includes(lower)) result[key] = false;
          else errors.push(`custom_fields.${key}: Expected true/false for "${def.label}"`);
        }
        break;
      }
      case "select": {
        const str = String(rawVal).trim();
        if (Array.isArray(def.options) && def.options.length > 0) {
          const matched = def.options.find(
            (opt) => opt.trim().toLowerCase() === str.toLowerCase()
          );
          if (!matched) {
            errors.push(
              `custom_fields.${key}: "${str}" is not a valid option for "${def.label}"`
            );
          } else {
            result[key] = matched;
          }
        } else {
          result[key] = str;
        }
        break;
      }
    }
  }

  return { value: result, errors, warnings };
}

export function validateStudentImportRows(
  rawRows: Array<Record<string, unknown>>,
  existingRegNumbers: Set<string>,
  existingEmails: Set<string>,
  existingIndexNumbers: Set<string> = new Set(),
  validDepartmentCodes?: Set<string>,
  options: ValidateStudentImportOptions = {}
): ImportValidationResult {
  const validRows: StudentImportRow[] = [];
  const updates: ImportRowUpdate[] = [];
  const duplicates: ImportValidationResult["duplicates"] = [];
  const errors: ImportValidationResult["errors"] = [];
  const warnings: ImportRowWarning[] = [];

  const allowOverwrite = Boolean(options.allowOverwriteExisting);

  const dbReg = new Set<string>(
    Array.from(existingRegNumbers)
      .map((r) => r.trim().toUpperCase())
      .filter(Boolean)
  );
  const dbEmail = new Set<string>(
    Array.from(existingEmails)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  const dbIndex = new Set<string>(
    Array.from(existingIndexNumbers)
      .map((i) => i.trim().toLowerCase())
      .filter(Boolean)
  );
  const dbStudentId = new Set<string>(
    Array.from(options.existingStudentIds ?? [])
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
  const dbNic = new Set<string>(
    Array.from(options.existingNics ?? [])
      .map((n) => normalizeNicValue(n) ?? "")
      .filter(Boolean)
  );

  const seenInFileReg = new Set<string>();
  const seenInFileEmail = new Set<string>();
  const seenInFileIndex = new Set<string>();
  const seenInFileStudentId = new Set<string>();
  const seenInFileNic = new Set<string>();

  rawRows.forEach((raw, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const extraWarnings = options.rowWarnings?.get(rowNumber) ?? [];
    for (const w of extraWarnings) {
      warnings.push({ rowNumber, message: w });
    }

    const rawReg = String(
      raw.registration_number ?? raw.reg_no ?? raw.RegistrationNumber ?? ""
    );
    const rawFullName = String(raw.full_name ?? raw.name ?? raw.FullName ?? "");
    const rawEmailVal = raw.email ?? raw.Email;
    const rawEmailStr =
      rawEmailVal !== null && rawEmailVal !== undefined ? String(rawEmailVal) : "";
    const emailNormalized =
      rawEmailStr.trim() === "" && !CONTROL_CHARS_RE.test(rawEmailStr)
        ? null
        : rawEmailStr.trim().toLowerCase();

    if (CONTROL_CHARS_RE.test(rawEmailStr)) {
      errors.push({
        rowNumber,
        message: "email: Email contains invalid control characters",
      });
      return;
    }

    const rawPersonalEmailVal = raw.personal_email;
    const rawPersonalEmailStr =
      rawPersonalEmailVal !== null && rawPersonalEmailVal !== undefined
        ? String(rawPersonalEmailVal)
        : "";
    if (CONTROL_CHARS_RE.test(rawPersonalEmailStr)) {
      errors.push({
        rowNumber,
        message: "personal_email: Personal email contains invalid control characters",
      });
      return;
    }
    const personalEmailNormalized =
      rawPersonalEmailStr.trim() === "" ? null : rawPersonalEmailStr.trim().toLowerCase();

    const rawDeptCode = rawStringPreservingControlChars(raw.department_code);
    const rawStatus =
      raw.status != null ? String(raw.status).trim().toLowerCase() : "";

    const rawNicVal = raw.nic_normalized ?? raw.nic;
    const rawNicStr = rawNicVal !== null && rawNicVal !== undefined ? String(rawNicVal) : "";
    if (CONTROL_CHARS_RE.test(rawNicStr)) {
      errors.push({
        rowNumber,
        message: "nic_normalized: NIC contains invalid control characters",
      });
      return;
    }
    const nicNormalized = normalizeNicValue(rawNicVal);

    const parsedDob = parseDateValue(raw.date_of_birth);
    if (!parsedDob.valid) {
      errors.push({
        rowNumber,
        message: `date_of_birth: ${parsedDob.error ?? "Invalid date of birth"}`,
      });
      return;
    }

    const parsedZScore = parseZScore(raw.z_score);
    if (parsedZScore.error) {
      errors.push({ rowNumber, message: parsedZScore.error });
      return;
    }

    const customValidation = validateAndCoerceCustomFields(
      raw.custom_fields,
      options.customFieldDefinitions
    );
    if (customValidation.errors.length > 0) {
      errors.push({
        rowNumber,
        message: customValidation.errors.join("; "),
      });
      return;
    }
    for (const cw of customValidation.warnings) {
      warnings.push({ rowNumber, message: cw });
    }

    const rawAddress =
      raw.address !== null && raw.address !== undefined
        ? String(raw.address).replace(/\r?\n/g, ", ")
        : null;

    const normalized = {
      registration_number: CONTROL_CHARS_RE.test(rawReg)
        ? rawReg
        : rawReg.trim().toUpperCase(),
      student_id: rawStringPreservingControlChars(raw.student_id),
      index_number: rawStringPreservingControlChars(raw.index_number),
      name_with_initials: rawStringPreservingControlChars(raw.name_with_initials),
      full_name: CONTROL_CHARS_RE.test(rawFullName) ? rawFullName : rawFullName.trim(),
      good_name: rawStringPreservingControlChars(raw.good_name),
      nic_normalized: nicNormalized,
      date_of_birth: parsedDob.value,
      gender: normalizeGenderValue(raw.gender),
      department_code:
        rawDeptCode !== null
          ? CONTROL_CHARS_RE.test(rawDeptCode)
            ? rawDeptCode
            : rawDeptCode.trim().toUpperCase()
          : null,
      district: rawStringPreservingControlChars(raw.district),
      school: rawStringPreservingControlChars(raw.school),
      z_score: parsedZScore.value,
      phone: rawStringPreservingControlChars(raw.phone),
      whatsapp: rawStringPreservingControlChars(raw.whatsapp),
      email: emailNormalized,
      personal_email: personalEmailNormalized,
      address: rawAddress && rawAddress.trim() !== "" ? rawAddress.trim() : null,
      guardian_name: rawStringPreservingControlChars(raw.guardian_name),
      guardian_phone: rawStringPreservingControlChars(raw.guardian_phone),
      status: rawStatus !== "" ? rawStatus : "pending_verification",
      custom_fields: customValidation.value,
    };

    const parsed = studentImportRowSchema.safeParse(normalized);
    if (!parsed.success) {
      errors.push({
        rowNumber,
        message: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; "),
      });
      return;
    }

    if (
      validDepartmentCodes &&
      parsed.data.department_code &&
      !validDepartmentCodes.has(parsed.data.department_code)
    ) {
      errors.push({
        rowNumber,
        message: `department_code: Unknown department code "${parsed.data.department_code}"`,
      });
      return;
    }

    const regKey = parsed.data.registration_number.toUpperCase();
    const studentIdKey = parsed.data.student_id
      ? parsed.data.student_id.toUpperCase()
      : null;
    const nicKey = parsed.data.nic_normalized ?? null;
    const emailKey = parsed.data.email ? parsed.data.email.toLowerCase() : null;
    const indexKey = parsed.data.index_number
      ? parsed.data.index_number.toLowerCase()
      : null;

    // 1. Always reject duplicates within the uploaded file itself
    if (
      seenInFileReg.has(regKey) ||
      (studentIdKey !== null && seenInFileStudentId.has(studentIdKey)) ||
      (nicKey !== null && seenInFileNic.has(nicKey)) ||
      (emailKey !== null && seenInFileEmail.has(emailKey)) ||
      (indexKey !== null && seenInFileIndex.has(indexKey))
    ) {
      const reason = seenInFileReg.has(regKey)
        ? "Duplicate registration number in file"
        : studentIdKey !== null && seenInFileStudentId.has(studentIdKey)
          ? "Duplicate student ID in file"
          : nicKey !== null && seenInFileNic.has(nicKey)
            ? "Duplicate NIC in file"
            : emailKey !== null && seenInFileEmail.has(emailKey)
              ? "Duplicate email address in file"
              : "Duplicate index number in file";

      duplicates.push({
        rowNumber,
        registration_number: parsed.data.registration_number,
        email: parsed.data.email ?? null,
        index_number: parsed.data.index_number ?? null,
        student_id: parsed.data.student_id ?? null,
        nic_normalized: parsed.data.nic_normalized ?? null,
        reason,
        inFile: true,
      });
      return;
    }

    // 2. Check existing database records
    const matchedDbBy: ImportRowUpdate["matchedBy"] | null = dbReg.has(regKey)
      ? "registration_number"
      : studentIdKey !== null && dbStudentId.has(studentIdKey)
        ? "student_id"
        : nicKey !== null && dbNic.has(nicKey)
          ? "nic_normalized"
          : emailKey !== null && dbEmail.has(emailKey)
            ? "email"
            : indexKey !== null && dbIndex.has(indexKey)
              ? "index_number"
              : null;

    if (matchedDbBy) {
      seenInFileReg.add(regKey);
      if (studentIdKey !== null) seenInFileStudentId.add(studentIdKey);
      if (nicKey !== null) seenInFileNic.add(nicKey);
      if (emailKey !== null) seenInFileEmail.add(emailKey);
      if (indexKey !== null) seenInFileIndex.add(indexKey);

      if (allowOverwrite) {
        const matchKey =
          matchedDbBy === "registration_number"
            ? regKey
            : matchedDbBy === "student_id"
              ? studentIdKey!
              : matchedDbBy === "nic_normalized"
                ? nicKey!
                : matchedDbBy === "email"
                  ? emailKey!
                  : indexKey!;

        updates.push({
          rowNumber,
          row: parsed.data,
          matchedBy: matchedDbBy,
          matchKey,
          statusProvided: rawStatus !== "",
        });
        return;
      }

      const reason =
        matchedDbBy === "registration_number"
          ? "Duplicate registration number"
          : matchedDbBy === "student_id"
            ? "Duplicate student ID"
            : matchedDbBy === "nic_normalized"
              ? "Duplicate NIC"
              : matchedDbBy === "email"
                ? "Duplicate email address"
                : "Duplicate index number";

      duplicates.push({
        rowNumber,
        registration_number: parsed.data.registration_number,
        email: parsed.data.email ?? null,
        index_number: parsed.data.index_number ?? null,
        student_id: parsed.data.student_id ?? null,
        nic_normalized: parsed.data.nic_normalized ?? null,
        reason,
        inFile: false,
      });
      return;
    }

    seenInFileReg.add(regKey);
    if (studentIdKey !== null) seenInFileStudentId.add(studentIdKey);
    if (nicKey !== null) seenInFileNic.add(nicKey);
    if (emailKey !== null) seenInFileEmail.add(emailKey);
    if (indexKey !== null) seenInFileIndex.add(indexKey);

    validRows.push(parsed.data);
  });

  return { validRows, updates, duplicates, errors, warnings };
}
