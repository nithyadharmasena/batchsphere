import { z } from "zod";

export const studentImportRowSchema = z.object({
  registration_number: z.string().trim().min(2, "Registration number required"),
  index_number: z.string().trim().optional().nullable(),
  full_name: z.string().trim().min(2, "Full name required"),
  email: z.string().trim().email("Valid email required"),
  phone: z.string().trim().optional().nullable(),
  department_code: z.string().trim().optional().nullable(),
  status: z
    .enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"])
    .optional()
    .default("pending_verification"),
});

export type StudentImportRow = z.infer<typeof studentImportRowSchema>;

export interface ImportValidationResult {
  validRows: StudentImportRow[];
  duplicates: Array<{ rowNumber: number; registration_number: string; email: string; reason: string }>;
  errors: Array<{ rowNumber: number; message: string }>;
}

export function validateStudentImportRows(
  rawRows: Array<Record<string, unknown>>,
  existingRegNumbers: Set<string>,
  existingEmails: Set<string>
): ImportValidationResult {
  const validRows: StudentImportRow[] = [];
  const duplicates: ImportValidationResult["duplicates"] = [];
  const errors: ImportValidationResult["errors"] = [];

  const seenReg = new Set<string>(Array.from(existingRegNumbers).map((r) => r.toLowerCase()));
  const seenEmail = new Set<string>(Array.from(existingEmails).map((e) => e.toLowerCase()));

  rawRows.forEach((raw, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const normalized = {
      registration_number: String(
        raw.registration_number ?? raw.reg_no ?? raw.RegistrationNumber ?? ""
      ).trim(),
      index_number: raw.index_number ? String(raw.index_number).trim() : null,
      full_name: String(raw.full_name ?? raw.name ?? raw.FullName ?? "").trim(),
      email: String(raw.email ?? raw.Email ?? "").trim().toLowerCase(),
      phone: raw.phone ? String(raw.phone).trim() : null,
      department_code: raw.department_code
        ? String(raw.department_code).trim().toUpperCase()
        : null,
      status: raw.status ? String(raw.status).trim().toLowerCase() : "pending_verification",
    };

    const parsed = studentImportRowSchema.safeParse(normalized);
    if (!parsed.success) {
      errors.push({
        rowNumber,
        message: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; "),
      });
      return;
    }

    const regKey = parsed.data.registration_number.toLowerCase();
    const emailKey = parsed.data.email.toLowerCase();

    if (seenReg.has(regKey) || seenEmail.has(emailKey)) {
      duplicates.push({
        rowNumber,
        registration_number: parsed.data.registration_number,
        email: parsed.data.email,
        reason: seenReg.has(regKey)
          ? "Duplicate registration number"
          : "Duplicate email address",
      });
      return;
    }

    seenReg.add(regKey);
    seenEmail.add(emailKey);
    validRows.push(parsed.data);
  });

  return { validRows, duplicates, errors };
}
