import { z } from "zod";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

const noControlChars = (label: string) =>
  z.string().refine((v) => !CONTROL_CHARS_RE.test(v), `${label} contains invalid control characters`);

export const studentImportRowSchema = z.object({
  registration_number: noControlChars("Registration number")
    .pipe(
      z
        .string()
        .trim()
        .min(2, "Registration number required")
        .max(40, "Registration number too long")
        .transform((v) => v.trim().toUpperCase())
    ),
  index_number: noControlChars("Index number")
    .pipe(z.string().trim().max(40, "Index number too long"))
    .optional()
    .nullable(),
  full_name: noControlChars("Full name")
    .pipe(z.string().trim().min(2, "Full name required").max(160, "Full name too long")),
  email: z
    .string()
    .trim()
    .email("Valid email required")
    .max(254, "Email too long")
    .transform((v) => v.trim().toLowerCase()),
  phone: noControlChars("Phone number")
    .pipe(z.string().trim().max(32, "Phone number too long"))
    .optional()
    .nullable(),
  department_code: noControlChars("Department code")
    .pipe(z.string().trim().max(16, "Department code too long"))
    .optional()
    .nullable(),
  status: z
    .enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"])
    .optional()
    .default("pending_verification"),
});

export type StudentImportRow = z.infer<typeof studentImportRowSchema>;

export interface ImportValidationResult {
  validRows: StudentImportRow[];
  duplicates: Array<{
    rowNumber: number;
    registration_number: string;
    email: string;
    index_number?: string | null;
    reason: string;
  }>;
  errors: Array<{ rowNumber: number; message: string }>;
}

export function validateStudentImportRows(
  rawRows: Array<Record<string, unknown>>,
  existingRegNumbers: Set<string>,
  existingEmails: Set<string>,
  existingIndexNumbers: Set<string> = new Set(),
  validDepartmentCodes?: Set<string>
): ImportValidationResult {
  const validRows: StudentImportRow[] = [];
  const duplicates: ImportValidationResult["duplicates"] = [];
  const errors: ImportValidationResult["errors"] = [];

  const seenReg = new Set<string>(
    Array.from(existingRegNumbers)
      .map((r) => r.trim().toUpperCase())
      .filter(Boolean)
  );
  const seenEmail = new Set<string>(
    Array.from(existingEmails)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  const seenIndex = new Set<string>(
    Array.from(existingIndexNumbers)
      .map((i) => i.trim().toLowerCase())
      .filter(Boolean)
  );

  rawRows.forEach((raw, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const rawIndexNumber = raw.index_number != null ? String(raw.index_number).trim() : "";
    const rawPhone = raw.phone != null ? String(raw.phone).trim() : "";
    const rawDeptCode = raw.department_code != null ? String(raw.department_code).trim() : "";
    const rawStatus = raw.status != null ? String(raw.status).trim().toLowerCase() : "";

    const normalized = {
      registration_number: String(
        raw.registration_number ?? raw.reg_no ?? raw.RegistrationNumber ?? ""
      )
        .trim()
        .toUpperCase(),
      index_number: rawIndexNumber !== "" ? rawIndexNumber : null,
      full_name: String(raw.full_name ?? raw.name ?? raw.FullName ?? "").trim(),
      email: String(raw.email ?? raw.Email ?? "").trim().toLowerCase(),
      phone: rawPhone !== "" ? rawPhone : null,
      department_code: rawDeptCode !== "" ? rawDeptCode.toUpperCase() : null,
      status: rawStatus !== "" ? rawStatus : "pending_verification",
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
    const emailKey = parsed.data.email.toLowerCase();
    const indexKey = parsed.data.index_number ? parsed.data.index_number.toLowerCase() : null;

    if (seenReg.has(regKey) || seenEmail.has(emailKey) || (indexKey !== null && seenIndex.has(indexKey))) {
      const reason = seenReg.has(regKey)
        ? "Duplicate registration number"
        : seenEmail.has(emailKey)
          ? "Duplicate email address"
          : "Duplicate index number";

      duplicates.push({
        rowNumber,
        registration_number: parsed.data.registration_number,
        email: parsed.data.email,
        index_number: parsed.data.index_number ?? null,
        reason,
      });
      return;
    }

    seenReg.add(regKey);
    seenEmail.add(emailKey);
    if (indexKey !== null) {
      seenIndex.add(indexKey);
    }
    validRows.push(parsed.data);
  });

  return { validRows, duplicates, errors };
}
