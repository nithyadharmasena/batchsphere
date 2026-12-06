import { z } from "zod";

export const studentSchema = z.object({
  registration_number: z.string().trim().min(2, "Registration number is required"),
  index_number: z.string().trim().optional().nullable(),
  full_name: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("Valid email address is required"),
  phone: z.string().trim().optional().nullable(),
  personal_email: z.string().trim().email("Invalid email").optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  status: z.enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"]),
  verification_status: z.enum(["unverified", "pending", "verified", "rejected"]).optional(),
  bio: z.string().max(1000).optional().default(""),
  address: z.string().max(500).optional().nullable(),
  emergency_contact: z.string().max(250).optional().nullable(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  content: z.string().trim().min(10, "Content must be at least 10 characters"),
  category: z.string().trim().min(2).default("general"),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  is_pinned: z.boolean().default(false),
  target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

export const eventSchema = z.object({
  title: z.string().trim().min(3, "Event title is required"),
  description: z.string().default(""),
  event_type: z.enum(["meeting", "workshop", "seminar", "social", "exam", "deadline"]),
  location: z.string().optional().nullable(),
  meeting_url: z.string().url("Must be a valid URL").optional().or(z.literal("")).nullable(),
  start_time: z.string().min(1, "Start time is required"),
  end_time: z.string().min(1, "End time is required"),
  capacity: z.coerce.number().int().positive().optional().nullable(),
  registration_required: z.boolean().default(false),
});

export const taskSchema = z.object({
  title: z.string().trim().min(3, "Task title is required"),
  description: z.string().default(""),
  module_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  due_date: z.string().optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  max_score: z.coerce.number().positive().optional().nullable(),
  allow_submissions: z.boolean().default(true),
});

export const studentRequestSchema = z.object({
  request_type: z.enum(["verification", "transcript", "department_change", "leave", "general"]),
  subject: z.string().trim().min(3, "Subject is required").max(200),
  description: z.string().trim().min(10, "Please provide full details"),
});

export const departmentSchema = z.object({
  code: z.string().trim().min(2).max(16).toUpperCase(),
  name: z.string().trim().min(3).max(120),
  capacity: z.coerce.number().int().min(0),
  hod_name: z.string().trim().optional().nullable(),
  description: z.string().default(""),
});

export const moduleSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  title: z.string().trim().min(3).max(200),
  credits: z.coerce.number().positive().max(30),
  semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  is_core: z.boolean().default(true),
  description: z.string().default(""),
});

const safeLogoUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (val === "") return true;
      if (val.startsWith("/")) return !val.startsWith("//");
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Logo URL must be an https:// URL or a relative / path" }
  )
  .optional()
  .nullable();

const emailDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Invalid email domain format");

const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(1, "Timezone is required")
  .refine(
    (tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    },
    { message: "Must be a valid IANA timezone (e.g. Asia/Colombo)" }
  );

export const batchInfoSettingsSchema = z
  .object({
    app_name: z.string().trim().min(2).max(60).default("BatchSphere"),
    batch_name: z.string().trim().min(2, "Batch name is required").max(120),
    university_name: z.string().trim().min(2, "University name is required").max(160),
    academic_year: z.string().trim().min(4, "Academic year is required").max(32),
    tagline: z.string().trim().max(200).default(""),
    logo_url: safeLogoUrlSchema,
    default_theme: z.enum(["light", "dark", "system"]).default("system"),
  })
  .strict();

export const registrationPolicySettingsSchema = z
  .object({
    allow_self_registration: z.boolean(),
    require_admin_verification: z.boolean(),
    allowed_email_domains: z.array(emailDomainSchema).max(20).default([]),
  })
  .strict();

export const portalPolicySettingsSchema = z
  .object({
    portal_maintenance_mode: z.boolean(),
    maintenance_message: z.string().trim().min(5).max(500),
    allow_unverified_announcements: z.boolean(),
    allow_unverified_document_access: z.boolean(),
  })
  .strict();

export const gpaPolicySettingsSchema = z
  .object({
    decimal_places: z.coerce.number().int().min(1).max(4),
    include_failed_in_gpa: z.boolean(),
    repeat_grade_policy: z.enum(["highest", "latest", "all"]),
    auto_publish_results: z.boolean().default(false),
  })
  .strict();

export const privacyPolicySettingsSchema = z
  .object({
    directory_visibility: z.enum(["active_only", "verified_only", "hidden"]),
    show_email_in_directory: z.boolean(),
    show_phone_in_directory: z.boolean(),
    allow_student_profile_edits: z.boolean(),
  })
  .strict();

export const systemPreferencesSettingsSchema = z
  .object({
    timezone: ianaTimezoneSchema,
    date_format: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
    default_notification_channels: z
      .object({
        in_app: z.boolean(),
        email: z.boolean(),
      })
      .strict(),
    audit_log_retention_days: z.coerce.number().int().min(30).max(3650),
  })
  .strict();

const nonEmptyObject = <T extends z.ZodRawShape>(schema: z.ZodObject<T, "strict">) =>
  schema.partial().strict().refine((val) => Object.keys(val).length > 0, {
    message: "At least one setting field must be provided",
  });

const partialSystemPreferencesSchema = z
  .object({
    timezone: ianaTimezoneSchema,
    date_format: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
    default_notification_channels: z
      .object({
        in_app: z.boolean(),
        email: z.boolean(),
      })
      .strict()
      .partial()
      .refine((val) => Object.keys(val).length > 0, {
        message: "At least one notification channel field must be provided",
      }),
    audit_log_retention_days: z.coerce.number().int().min(30).max(3650),
  })
  .strict()
  .partial()
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one setting field must be provided",
  });

export const systemSettingUpdateSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("batch_info"), value: nonEmptyObject(batchInfoSettingsSchema) }).strict(),
  z
    .object({
      key: z.literal("registration_policy"),
      value: nonEmptyObject(registrationPolicySettingsSchema),
    })
    .strict(),
  z
    .object({
      key: z.literal("portal_policy"),
      value: nonEmptyObject(portalPolicySettingsSchema),
    })
    .strict(),
  z.object({ key: z.literal("gpa_policy"), value: nonEmptyObject(gpaPolicySettingsSchema) }).strict(),
  z
    .object({
      key: z.literal("privacy_policy"),
      value: nonEmptyObject(privacyPolicySettingsSchema),
    })
    .strict(),
  z
    .object({
      key: z.literal("system_preferences"),
      value: partialSystemPreferencesSchema,
    })
    .strict(),
]);

export const studentRegistrationSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(160),
    registrationNumber: z
      .string()
      .trim()
      .min(2, "Registration number is required")
      .max(40)
      .transform((v) => v.toUpperCase()),
    email: z
      .string()
      .trim()
      .email("Valid university email is required")
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
  })
  .strict();

export const verificationDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().max(500).optional(),
  })
  .strict();
