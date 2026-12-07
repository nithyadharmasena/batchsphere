import type { StudentCustomFieldDefinition } from "@/types/database";

export type CanonicalStudentField =
  | "registration_number"
  | "student_id"
  | "index_number"
  | "name_with_initials"
  | "full_name"
  | "good_name"
  | "nic"
  | "date_of_birth"
  | "gender"
  | "department_code"
  | "district"
  | "school"
  | "z_score"
  | "phone"
  | "whatsapp"
  | "email"
  | "personal_email"
  | "address"
  | "guardian_name"
  | "guardian_phone"
  | "status";

export interface CanonicalFieldMeta {
  key: CanonicalStudentField;
  label: string;
  requiredForInsert: boolean;
  description: string;
  aliases: string[];
}

export const IGNORE_MAPPING_VALUE = "__ignore__";
export const CUSTOM_MAPPING_PREFIX = "custom:";

export const CANONICAL_STUDENT_FIELDS: CanonicalFieldMeta[] = [
  {
    key: "registration_number",
    label: "Registration Number",
    requiredForInsert: true,
    description: "Unique university registration number (e.g. EG/2024/0001)",
    aliases: [
      "registration_number",
      "registration number",
      "registration no",
      "reg no",
      "reg. no",
      "reg number",
      "reg. number",
      "regno",
      "reg_no",
      "registration_no",
      "student reg no",
      "student reg number",
      "student registration number",
      "student registration no",
      "reg num",
    ],
  },
  {
    key: "student_id",
    label: "Student ID",
    requiredForInsert: false,
    description: "Alternate or university internal student identifier",
    aliases: [
      "student_id",
      "student id",
      "studentid",
      "sid",
      "stu id",
      "batch id",
      "member id",
    ],
  },
  {
    key: "index_number",
    label: "Index Number",
    requiredForInsert: false,
    description: "Examination index number",
    aliases: [
      "index_number",
      "index number",
      "index no",
      "index. no",
      "index_no",
      "exam index",
      "exam index number",
      "index",
    ],
  },
  {
    key: "name_with_initials",
    label: "Name with Initials",
    requiredForInsert: false,
    description: "Formal name with initials (e.g. A.B.C. Perera)",
    aliases: [
      "name_with_initials",
      "name with initials",
      "name w initials",
      "initials name",
      "initial name",
      "name_initials",
      "initials",
    ],
  },
  {
    key: "full_name",
    label: "Full Name",
    requiredForInsert: true,
    description: "Student's full name",
    aliases: [
      "full_name",
      "full name",
      "fullname",
      "student name",
      "name",
      "complete name",
      "full_names",
    ],
  },
  {
    key: "good_name",
    label: "Good / Preferred Name",
    requiredForInsert: false,
    description: "Preferred or commonly called name",
    aliases: [
      "good_name",
      "good name",
      "preferred name",
      "calling name",
      "short name",
      "display name",
      "nickname",
      "known as",
    ],
  },
  {
    key: "nic",
    label: "NIC / National ID",
    requiredForInsert: false,
    description: "Old 9-digit+V/X or 12-digit Sri Lankan NIC / alphanumeric ID",
    aliases: [
      "nic",
      "nic_normalized",
      "nic no",
      "nic number",
      "nic_no",
      "nic_number",
      "national id",
      "national id number",
      "national identity card",
      "identity card",
      "id card",
      "id no",
    ],
  },
  {
    key: "date_of_birth",
    label: "Date of Birth",
    requiredForInsert: false,
    description: "Birth date (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY)",
    aliases: [
      "date_of_birth",
      "date of birth",
      "dob",
      "d.o.b",
      "birth date",
      "birthdate",
      "birthday",
      "birth_date",
    ],
  },
  {
    key: "gender",
    label: "Gender",
    requiredForInsert: false,
    description: "Student gender",
    aliases: ["gender", "sex", "m/f"],
  },
  {
    key: "department_code",
    label: "Department Code",
    requiredForInsert: false,
    description: "Department code (e.g. CSE, EEE, ME)",
    aliases: [
      "department_code",
      "department code",
      "dept_code",
      "dept code",
      "department",
      "dept",
      "field",
      "specialization",
      "stream",
    ],
  },
  {
    key: "district",
    label: "District",
    requiredForInsert: false,
    description: "Home / admission district",
    aliases: ["district", "home district", "hometown district", "admission district"],
  },
  {
    key: "school",
    label: "School",
    requiredForInsert: false,
    description: "Previous school / college",
    aliases: ["school", "high school", "previous school", "al school", "a/l school", "college"],
  },
  {
    key: "z_score",
    label: "Z-Score",
    requiredForInsert: false,
    description: "A/L Z-Score (numeric)",
    aliases: ["z_score", "z score", "z-score", "zscore", "al z score", "a/l z score"],
  },
  {
    key: "phone",
    label: "Phone",
    requiredForInsert: false,
    description: "Primary phone / mobile number",
    aliases: [
      "phone",
      "phone number",
      "phone no",
      "mobile",
      "mobile no",
      "mobile number",
      "contact",
      "contact no",
      "contact number",
      "telephone",
      "tel",
    ],
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    requiredForInsert: false,
    description: "WhatsApp contact number",
    aliases: [
      "whatsapp",
      "whatsapp no",
      "whatsapp number",
      "whatsapp_no",
      "whatsapp_number",
      "wa",
      "wa number",
    ],
  },
  {
    key: "email",
    label: "University Email",
    requiredForInsert: false,
    description: "Official university email (optional for bulk import)",
    aliases: [
      "email",
      "email address",
      "e-mail",
      "university email",
      "uni email",
      "official email",
      "student email",
      "institutional email",
    ],
  },
  {
    key: "personal_email",
    label: "Personal Email",
    requiredForInsert: false,
    description: "Personal / secondary email address",
    aliases: [
      "personal_email",
      "personal email",
      "private email",
      "secondary email",
      "alt email",
      "alternate email",
      "gmail",
    ],
  },
  {
    key: "address",
    label: "Address",
    requiredForInsert: false,
    description: "Residential or permanent postal address",
    aliases: [
      "address",
      "home address",
      "residential address",
      "permanent address",
      "postal address",
    ],
  },
  {
    key: "guardian_name",
    label: "Guardian Name",
    requiredForInsert: false,
    description: "Parent or guardian full name",
    aliases: [
      "guardian_name",
      "guardian name",
      "parent name",
      "parent/guardian name",
      "guardian",
      "father name",
      "mother name",
      "next of kin",
    ],
  },
  {
    key: "guardian_phone",
    label: "Guardian Phone",
    requiredForInsert: false,
    description: "Parent or guardian contact number",
    aliases: [
      "guardian_phone",
      "guardian phone",
      "guardian contact",
      "guardian mobile",
      "guardian no",
      "parent phone",
      "parent contact",
      "parent mobile",
      "emergency phone",
    ],
  },
  {
    key: "status",
    label: "Status",
    requiredForInsert: false,
    description: "Student status (active, pending_verification, suspended, graduated, withdrawn)",
    aliases: ["status", "student status", "account status"],
  },
];

const CANONICAL_FIELD_SET = new Set<string>(CANONICAL_STUDENT_FIELDS.map((f) => f.key));
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[._\-/()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

const ALIAS_LOOKUP = (() => {
  const exactMap = new Map<string, CanonicalStudentField>();
  const compactMap = new Map<string, CanonicalStudentField>();

  for (const field of CANONICAL_STUDENT_FIELDS) {
    exactMap.set(normalizeHeaderKey(field.key), field.key);
    compactMap.set(compactHeaderKey(field.key), field.key);
    for (const alias of field.aliases) {
      const norm = normalizeHeaderKey(alias);
      if (!exactMap.has(norm)) {
        exactMap.set(norm, field.key);
      }
      const compact = compactHeaderKey(alias);
      if (!compactMap.has(compact)) {
        compactMap.set(compact, field.key);
      }
    }
  }

  return { exactMap, compactMap };
})();

export function isCanonicalStudentField(value: string): value is CanonicalStudentField {
  return CANONICAL_FIELD_SET.has(value);
}

/**
 * Normalizes Sri Lankan NICs (9-digit + V/X or 12-digit) and alphanumeric IDs:
 * trims, strips spaces/hyphens, and converts to uppercase.
 */
export function normalizeNicValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .trim()
    .replace(/[\s-]+/g, "")
    .toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

export function isValidNicOrId(normalized: string): boolean {
  if (/^\d{9}[VX]$/.test(normalized)) return true;
  if (/^\d{12}$/.test(normalized)) return true;
  return /^[A-Z0-9]{4,32}$/.test(normalized);
}

export interface ParsedDateResult {
  value: string | null;
  isEmpty: boolean;
  valid: boolean;
  error?: string;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Parses and normalizes dates in YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, ISO-8601,
 * or Date instances into canonical YYYY-MM-DD with strict calendar validity checks.
 */
export function parseDateValue(raw: unknown): ParsedDateResult {
  if (raw === null || raw === undefined) {
    return { value: null, isEmpty: true, valid: true };
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return { value: null, isEmpty: false, valid: false, error: "Invalid date value" };
    }
    const year = raw.getUTCFullYear();
    const month = raw.getUTCMonth() + 1;
    const day = raw.getUTCDate();
    if (!isValidCalendarDate(year, month, day)) {
      return { value: null, isEmpty: false, valid: false, error: "Date out of valid range" };
    }
    return { value: formatYmd(year, month, day), isEmpty: false, valid: true };
  }

  const text = String(raw).trim();
  if (!text) {
    return { value: null, isEmpty: true, valid: true };
  }

  // 1. YYYY-MM-DD or YYYY/MM/DD or ISO date-time (YYYY-MM-DDT... or YYYY-MM-DD HH:mm...)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { value: null, isEmpty: false, valid: false, error: `Invalid calendar date "${text}"` };
    }
    return { value: formatYmd(year, month, day), isEmpty: false, valid: true };
  }

  // 2. DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmyMatch = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(text);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { value: null, isEmpty: false, valid: false, error: `Invalid calendar date "${text}"` };
    }
    return { value: formatYmd(year, month, day), isEmpty: false, valid: true };
  }

  // 3. Textual month formats (e.g. "14 May 2001" or "May 14, 2001")
  if (/[a-zA-Z]{3}/.test(text)) {
    const parsedMs = Date.parse(text);
    if (!Number.isNaN(parsedMs)) {
      const dt = new Date(parsedMs);
      const year = dt.getUTCFullYear();
      const month = dt.getUTCMonth() + 1;
      const day = dt.getUTCDate();
      if (isValidCalendarDate(year, month, day)) {
        return { value: formatYmd(year, month, day), isEmpty: false, valid: true };
      }
    }
  }

  return {
    value: null,
    isEmpty: false,
    valid: false,
    error: `Unsupported or invalid date "${text}"`,
  };
}

export function normalizeDateValue(raw: unknown): string | null {
  const res = parseDateValue(raw);
  return res.valid ? res.value : null;
}

export function normalizeGenderValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "m" || lower === "male") return "Male";
  if (lower === "f" || lower === "female") return "Female";
  if (lower === "o" || lower === "other" || lower === "non-binary" || lower === "nonbinary") {
    return "Other";
  }
  return trimmed;
}

export interface AutoDetectColumnMappingsResult {
  mapping: Record<string, string>;
  confidence: Record<string, "exact" | "alias" | "fuzzy" | "custom" | "unmapped">;
  unmappedHeaders: string[];
}

export function autoDetectColumnMappings(
  headers: string[],
  customFields: StudentCustomFieldDefinition[] = []
): AutoDetectColumnMappingsResult {
  const mapping: Record<string, string> = {};
  const confidence: AutoDetectColumnMappingsResult["confidence"] = {};
  const unmappedHeaders: string[] = [];
  const claimedTargets = new Set<string>();

  const customLookup = new Map<string, string>();
  for (const cf of customFields) {
    customLookup.set(normalizeHeaderKey(cf.key), cf.key);
    customLookup.set(compactHeaderKey(cf.key), cf.key);
    customLookup.set(normalizeHeaderKey(cf.label), cf.key);
    customLookup.set(compactHeaderKey(cf.label), cf.key);
  }

  // Pass 1: exact canonical key or exact alias match
  for (const rawHeader of headers) {
    const header = String(rawHeader ?? "");
    const norm = normalizeHeaderKey(header);
    const compact = compactHeaderKey(header);
    if (!norm) {
      mapping[header] = IGNORE_MAPPING_VALUE;
      confidence[header] = "unmapped";
      unmappedHeaders.push(header);
      continue;
    }

    const exactKey = CANONICAL_FIELD_SET.has(header.trim().toLowerCase())
      ? (header.trim().toLowerCase() as CanonicalStudentField)
      : undefined;

    if (exactKey && !claimedTargets.has(exactKey)) {
      mapping[header] = exactKey;
      confidence[header] = "exact";
      claimedTargets.add(exactKey);
      continue;
    }

    const aliasHit = ALIAS_LOOKUP.exactMap.get(norm) ?? ALIAS_LOOKUP.compactMap.get(compact);
    if (aliasHit && !claimedTargets.has(aliasHit)) {
      mapping[header] = aliasHit;
      confidence[header] = norm === normalizeHeaderKey(aliasHit) ? "exact" : "alias";
      claimedTargets.add(aliasHit);
      continue;
    }

    const customHit = customLookup.get(norm) ?? customLookup.get(compact);
    if (customHit) {
      const target = `${CUSTOM_MAPPING_PREFIX}${customHit}`;
      if (!claimedTargets.has(target)) {
        mapping[header] = target;
        confidence[header] = "custom";
        claimedTargets.add(target);
        continue;
      }
    }
  }

  // Pass 2: ordered fuzzy substring heuristics for remaining headers
  const fuzzyRules: Array<{ test: (norm: string) => boolean; field: CanonicalStudentField }> = [
    { test: (n) => n.includes("reg") && (n.includes("no") || n.includes("num")), field: "registration_number" },
    { test: (n) => n.includes("index") && (n.includes("no") || n.includes("num")), field: "index_number" },
    { test: (n) => n.includes("initials"), field: "name_with_initials" },
    { test: (n) => n.includes("good name") || n.includes("preferred name") || n.includes("calling name"), field: "good_name" },
    { test: (n) => n.includes("full name") || n === "student name", field: "full_name" },
    { test: (n) => n.includes("nic") || n.includes("national id"), field: "nic" },
    { test: (n) => n.includes("birth") || n === "dob", field: "date_of_birth" },
    { test: (n) => n.includes("gender") || n === "sex", field: "gender" },
    { test: (n) => n.includes("dept") || n.includes("department"), field: "department_code" },
    { test: (n) => n.includes("district"), field: "district" },
    { test: (n) => n.includes("school"), field: "school" },
    { test: (n) => n.includes("z score") || n.includes("zscore"), field: "z_score" },
    { test: (n) => n.includes("whatsapp"), field: "whatsapp" },
    { test: (n) => n.includes("guardian") && (n.includes("phone") || n.includes("mobile") || n.includes("contact") || n.includes("tel")), field: "guardian_phone" },
    { test: (n) => n.includes("guardian") || n.includes("parent"), field: "guardian_name" },
    { test: (n) => n.includes("personal") && n.includes("mail"), field: "personal_email" },
    { test: (n) => n.includes("mail"), field: "email" },
    { test: (n) => n.includes("phone") || n.includes("mobile") || n.includes("contact"), field: "phone" },
    { test: (n) => n.includes("address"), field: "address" },
    { test: (n) => n.includes("student id"), field: "student_id" },
  ];

  for (const rawHeader of headers) {
    const header = String(rawHeader ?? "");
    if (mapping[header]) continue;
    const norm = normalizeHeaderKey(header);
    let matched = false;
    for (const rule of fuzzyRules) {
      if (rule.test(norm) && !claimedTargets.has(rule.field)) {
        mapping[header] = rule.field;
        confidence[header] = "fuzzy";
        claimedTargets.add(rule.field);
        matched = true;
        break;
      }
    }
    if (!matched) {
      mapping[header] = IGNORE_MAPPING_VALUE;
      confidence[header] = "unmapped";
      unmappedHeaders.push(header);
    }
  }

  return { mapping, confidence, unmappedHeaders };
}

export interface MappedStudentRecord {
  registration_number?: unknown;
  student_id?: unknown;
  index_number?: unknown;
  name_with_initials?: unknown;
  full_name?: unknown;
  good_name?: unknown;
  nic_normalized?: unknown;
  date_of_birth?: unknown;
  gender?: unknown;
  department_code?: unknown;
  district?: unknown;
  school?: unknown;
  z_score?: unknown;
  phone?: unknown;
  whatsapp?: unknown;
  email?: unknown;
  personal_email?: unknown;
  address?: unknown;
  guardian_name?: unknown;
  guardian_phone?: unknown;
  status?: unknown;
  custom_fields: Record<string, unknown>;
}

export interface AppliedRowResult {
  rowNumber: number;
  record: MappedStudentRecord;
  warnings: string[];
}

export interface ApplyColumnMappingResult {
  rows: AppliedRowResult[];
  unmappedColumns: string[];
  duplicateTargets: Array<{ target: string; headers: string[] }>;
  warnings: string[];
}

function isNonEmptyCell(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return true;
}

/**
 * Transforms arbitrary CSV/XLSX rows into canonical student records + `custom_fields` JSONB
 * using the supplied mapping. Unknown/unmapped columns are never allowed to overwrite
 * existing canonical fields, and all unmapped/duplicate warnings are preserved.
 */
export function applyColumnMapping(
  rawRows: Array<Record<string, unknown>>,
  mapping: Record<string, string>,
  customFieldKeys: Iterable<string> = []
): ApplyColumnMappingResult {
  const allowedCustomKeys = new Set<string>();
  for (const k of customFieldKeys) {
    const trimmed = k.trim();
    if (/^[a-z][a-z0-9_]{1,48}$/.test(trimmed) && !FORBIDDEN_KEYS.has(trimmed)) {
      allowedCustomKeys.add(trimmed);
    }
  }

  // Analyze headers present across rows
  const allHeaders = new Set<string>();
  for (const row of rawRows) {
    for (const key of Object.keys(row)) {
      if (!FORBIDDEN_KEYS.has(key)) {
        allHeaders.add(key);
      }
    }
  }

  const targetToHeaders = new Map<string, string[]>();
  const unmappedColumns: string[] = [];
  const globalWarnings: string[] = [];

  for (const header of allHeaders) {
    const target = mapping[header];
    if (!target || target === IGNORE_MAPPING_VALUE || target === "ignore") {
      unmappedColumns.push(header);
      continue;
    }

    if (target.startsWith(CUSTOM_MAPPING_PREFIX)) {
      const cfKey = target.slice(CUSTOM_MAPPING_PREFIX.length);
      if (!allowedCustomKeys.has(cfKey)) {
        unmappedColumns.push(header);
        globalWarnings.push(`Column "${header}" targets unknown custom field "${cfKey}" and was ignored.`);
        continue;
      }
      const list = targetToHeaders.get(target) ?? [];
      list.push(header);
      targetToHeaders.set(target, list);
      continue;
    }

    if (isCanonicalStudentField(target) || target === "nic_normalized") {
      const normalizedTarget = target === "nic_normalized" ? "nic" : target;
      const list = targetToHeaders.get(normalizedTarget) ?? [];
      list.push(header);
      targetToHeaders.set(normalizedTarget, list);
      continue;
    }

    if (allowedCustomKeys.has(target)) {
      const cfTarget = `${CUSTOM_MAPPING_PREFIX}${target}`;
      const list = targetToHeaders.get(cfTarget) ?? [];
      list.push(header);
      targetToHeaders.set(cfTarget, list);
      continue;
    }

    unmappedColumns.push(header);
    globalWarnings.push(`Column "${header}" targets unknown field "${target}" and was ignored.`);
  }

  const duplicateTargets: Array<{ target: string; headers: string[] }> = [];
  for (const [target, headers] of targetToHeaders.entries()) {
    if (headers.length > 1) {
      duplicateTargets.push({ target, headers });
      globalWarnings.push(
        `Multiple columns (${headers.join(", ")}) map to "${target}". First non-empty value per row is kept.`
      );
    }
  }

  if (unmappedColumns.length > 0) {
    globalWarnings.push(
      `Ignored ${unmappedColumns.length} unmapped column${unmappedColumns.length === 1 ? "" : "s"}: ${unmappedColumns.join(", ")}`
    );
  }

  const rows: AppliedRowResult[] = rawRows.map((rawRow, idx) => {
    const rowNumber = idx + 2;
    const rowWarnings: string[] = [];
    const customFields: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const record: MappedStudentRecord = { custom_fields: customFields };

    for (const [header, rawTarget] of Object.entries(mapping)) {
      if (FORBIDDEN_KEYS.has(header)) continue;
      if (!rawTarget || rawTarget === IGNORE_MAPPING_VALUE || rawTarget === "ignore") continue;
      if (!Object.prototype.hasOwnProperty.call(rawRow, header)) continue;

      const rawValue = rawRow[header];

      if (rawTarget.startsWith(CUSTOM_MAPPING_PREFIX) || (!isCanonicalStudentField(rawTarget) && rawTarget !== "nic_normalized" && allowedCustomKeys.has(rawTarget))) {
        const cfKey = rawTarget.startsWith(CUSTOM_MAPPING_PREFIX)
          ? rawTarget.slice(CUSTOM_MAPPING_PREFIX.length)
          : rawTarget;
        if (!allowedCustomKeys.has(cfKey) || FORBIDDEN_KEYS.has(cfKey)) continue;

        if (!isNonEmptyCell(customFields[cfKey]) && isNonEmptyCell(rawValue)) {
          customFields[cfKey] = typeof rawValue === "string" ? rawValue.trim() : rawValue;
        }
        continue;
      }

      const canonicalTarget: CanonicalStudentField | null =
        rawTarget === "nic_normalized"
          ? "nic"
          : isCanonicalStudentField(rawTarget)
            ? rawTarget
            : null;

      if (!canonicalTarget) continue;

      const recordKey: keyof Omit<MappedStudentRecord, "custom_fields"> =
        canonicalTarget === "nic" ? "nic_normalized" : canonicalTarget;

      // Never let a subsequent or empty column overwrite an already-populated canonical field.
      if (isNonEmptyCell(record[recordKey])) {
        if (isNonEmptyCell(rawValue)) {
          rowWarnings.push(`Ignored duplicate value from "${header}" for ${recordKey}.`);
        }
        continue;
      }

      if (!isNonEmptyCell(rawValue)) continue;

      if (canonicalTarget === "nic") {
        const normalizedNic = normalizeNicValue(rawValue);
        if (normalizedNic) {
          record.nic_normalized = normalizedNic;
          if (!/^\d{9}[VX]$/.test(normalizedNic) && !/^\d{12}$/.test(normalizedNic)) {
            rowWarnings.push(`NIC "${normalizedNic}" is non-standard (accepted as alphanumeric ID).`);
          }
        }
      } else if (canonicalTarget === "date_of_birth") {
        const parsedDate = parseDateValue(rawValue);
        if (parsedDate.valid) {
          record.date_of_birth = parsedDate.value;
        } else {
          // Preserve raw string so downstream validator emits a clear row error.
          record.date_of_birth = String(rawValue).trim();
        }
      } else if (canonicalTarget === "gender") {
        record.gender = normalizeGenderValue(rawValue);
      } else {
        record[recordKey] = typeof rawValue === "string" ? rawValue.trim() : rawValue;
      }
    }

    // Ensure custom_fields is a plain object (safe for JSON serialization)
    const plainCustomFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(customFields)) {
      plainCustomFields[k] = v;
    }
    record.custom_fields = plainCustomFields;

    return {
      rowNumber,
      record,
      warnings: rowWarnings,
    };
  });

  return {
    rows,
    unmappedColumns,
    duplicateTargets,
    warnings: globalWarnings,
  };
}
