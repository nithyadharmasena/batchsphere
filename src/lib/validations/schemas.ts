import { z } from "zod";
import { DEFAULT_THEME_ID, THEME_IDS, type ThemeId } from "@/lib/themes/catalog";

const themeIdTuple = THEME_IDS as readonly [ThemeId, ...ThemeId[]];
export const themeIdSchema = z.enum(themeIdTuple);

const SAFE_HTTP_PROTOCOLS = new Set(["https:", "http:"]);

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500, "URL must be at most 500 characters")
  .refine(
    (val) => {
      if (val === "") return true;
      try {
        const url = new URL(val);
        return SAFE_HTTP_PROTOCOLS.has(url.protocol);
      } catch {
        return false;
      }
    },
    { message: "Must be a valid http:// or https:// URL" }
  );

export const studentSchema = z.object({
  registration_number: z.string().trim().min(2, "Registration number is required").max(40),
  index_number: z.string().trim().max(40).optional().nullable(),
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  email: z.string().trim().email("Valid email address is required").max(254),
  phone: z.string().trim().max(40).optional().nullable(),
  personal_email: z
    .string()
    .trim()
    .email("Invalid email")
    .max(254)
    .optional()
    .or(z.literal(""))
    .nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  status: z.enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"]),
  verification_status: z.enum(["unverified", "pending", "verified", "rejected"]).optional(),
  bio: z.string().max(1000).optional().default(""),
  address: z.string().max(500).optional().nullable(),
  emergency_contact: z.string().max(250).optional().nullable(),
});

export const contentVisibilityStatusSchema = z.enum([
  "draft",
  "published",
  "hidden",
  "archived",
]);

export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  content: z.string().trim().min(10, "Content must be at least 10 characters").max(10000),
  category: z.string().trim().min(2).max(50).default("general"),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  is_pinned: z.boolean().default(false),
  visibility_status: contentVisibilityStatusSchema.optional(),
  target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

export const announcementPatchSchema = z
  .object({
    id: z.string().uuid("Valid announcement ID is required"),
    visibility_status: contentVisibilityStatusSchema.optional(),
    target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    is_pinned: z.boolean().optional(),
  })
  .strict()
  .refine(
    (val) =>
      val.visibility_status !== undefined ||
      val.target_department_id !== undefined ||
      val.is_pinned !== undefined,
    { message: "At least one update field must be provided" }
  );

export const eventSchema = z
  .object({
    title: z.string().trim().min(3, "Event title is required").max(200),
    description: z.string().max(5000).default(""),
    event_type: z.enum(["meeting", "workshop", "seminar", "social", "exam", "deadline"]),
    status: z
      .enum(["upcoming", "ongoing", "completed", "cancelled"])
      .optional()
      .default("upcoming"),
    location: z.string().trim().max(200).optional().nullable(),
    meeting_url: safeHttpUrlSchema.optional().nullable(),
    start_time: z.string().min(1, "Start time is required").max(64),
    end_time: z.string().min(1, "End time is required").max(64),
    all_day: z.boolean().optional().default(false),
    capacity: z.coerce.number().int().positive().max(100000).optional().nullable(),
    registration_required: z.boolean().default(false),
    visibility_status: contentVisibilityStatusSchema.optional(),
    target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    responsible_rep_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    attachment_document_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  })
  .refine((data) => Number.isFinite(Date.parse(data.start_time)), {
    message: "Invalid start time",
    path: ["start_time"],
  })
  .refine((data) => Number.isFinite(Date.parse(data.end_time)), {
    message: "Invalid end time",
    path: ["end_time"],
  })
  .refine((data) => Date.parse(data.end_time) >= Date.parse(data.start_time), {
    message: "End time must be on or after start time",
    path: ["end_time"],
  });

export const eventPatchSchema = z
  .object({
    id: z.string().uuid("Valid event ID is required"),
    title: z.string().trim().min(3, "Event title is required").max(200).optional(),
    description: z.string().max(5000).optional(),
    event_type: z.enum(["meeting", "workshop", "seminar", "social", "exam", "deadline"]).optional(),
    status: z.enum(["upcoming", "ongoing", "completed", "cancelled"]).optional(),
    location: z.string().trim().max(200).optional().nullable(),
    meeting_url: safeHttpUrlSchema.optional().nullable(),
    start_time: z.string().min(1).max(64).optional(),
    end_time: z.string().min(1).max(64).optional(),
    all_day: z.boolean().optional(),
    capacity: z.coerce.number().int().positive().max(100000).optional().nullable(),
    registration_required: z.boolean().optional(),
    visibility_status: contentVisibilityStatusSchema.optional(),
    target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    responsible_rep_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    attachment_document_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  })
  .strict()
  .refine(
    (val) => Object.keys(val).some((k) => k !== "id" && val[k as keyof typeof val] !== undefined),
    { message: "At least one update field must be provided" }
  )
  .refine((data) => !data.start_time || Number.isFinite(Date.parse(data.start_time)), {
    message: "Invalid start time",
    path: ["start_time"],
  })
  .refine((data) => !data.end_time || Number.isFinite(Date.parse(data.end_time)), {
    message: "Invalid end time",
    path: ["end_time"],
  })
  .refine(
    (data) =>
      !data.start_time ||
      !data.end_time ||
      Date.parse(data.end_time) >= Date.parse(data.start_time),
    {
      message: "End time must be on or after start time",
      path: ["end_time"],
    }
  );

export const taskSchema = z.object({
  title: z.string().trim().min(3, "Task title is required").max(200),
  description: z.string().max(5000).default(""),
  module_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  due_date: z
    .string()
    .max(64)
    .optional()
    .nullable()
    .refine((val) => !val || Number.isFinite(Date.parse(val)), {
      message: "Invalid due date",
    }),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  max_score: z.coerce.number().positive().max(10000).optional().nullable(),
  allow_submissions: z.boolean().default(true),
  visibility_status: contentVisibilityStatusSchema.optional(),
  target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

export const taskPatchSchema = z
  .object({
    id: z.string().uuid("Valid task ID is required"),
    visibility_status: contentVisibilityStatusSchema.optional(),
    target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  })
  .strict()
  .refine(
    (val) =>
      val.visibility_status !== undefined ||
      val.target_department_id !== undefined,
    { message: "At least one update field must be provided" }
  );

export const studentRequestSchema = z.object({
  request_type: z.enum(["verification", "transcript", "department_change", "leave", "general"]),
  subject: z.string().trim().min(3, "Subject is required").max(200),
  description: z.string().trim().min(10, "Please provide full details").max(5000),
});

export const adminRequestUpdateSchema = z
  .object({
    id: z.string().uuid("Valid request ID is required"),
    status: z.enum(["in_review", "approved", "rejected"]),
    admin_notes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const departmentSchema = z.object({
  code: z.string().trim().min(2).max(16).toUpperCase(),
  name: z.string().trim().min(3).max(120),
  capacity: z.coerce.number().int().min(0).max(100000),
  hod_name: z.string().trim().max(160).optional().nullable(),
  description: z.string().max(2000).default(""),
});

export const moduleSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  title: z.string().trim().min(3).max(200),
  credits: z.coerce.number().positive().max(30),
  semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  is_core: z.boolean().default(true),
  description: z.string().max(2000).default(""),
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
    theme_palette: themeIdSchema.default(DEFAULT_THEME_ID),
    enabled_themes: z
      .array(themeIdSchema)
      .min(1, "At least one theme must be enabled")
      .max(THEME_IDS.length)
      .default([...THEME_IDS]),
    student_enabled_themes: z
      .array(themeIdSchema)
      .max(THEME_IDS.length)
      .default([...THEME_IDS]),
  })
  .strict();

export const registrationPolicySettingsSchema = z
  .object({
    allow_self_registration: z.boolean(),
    require_admin_verification: z.boolean(),
    allowed_email_domains: z.array(emailDomainSchema).max(20).default([]),
  })
  .strict();

export const PORTAL_MODULE_KEYS = [
  "directory",
  "academics",
  "department_selection",
  "announcements",
  "surveys",
  "events",
  "tasks",
  "documents",
  "requests",
  "notifications",
] as const;

export const portalModuleVisibilitySchema = z.enum([
  "visible",
  "hidden",
  "read_only",
  "maintenance",
]);

export const portalModuleConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    visibility: portalModuleVisibilitySchema.default("visible"),
    maintenance_message: z.string().trim().max(300).optional(),
  })
  .strict();

export const portalModulesSchema = z
  .object({
    directory: portalModuleConfigSchema,
    academics: portalModuleConfigSchema,
    department_selection: portalModuleConfigSchema,
    announcements: portalModuleConfigSchema,
    surveys: portalModuleConfigSchema,
    events: portalModuleConfigSchema,
    tasks: portalModuleConfigSchema,
    documents: portalModuleConfigSchema,
    requests: portalModuleConfigSchema,
    notifications: portalModuleConfigSchema,
  })
  .partial()
  .strict();

export const STUDENT_LANDING_PATHS = [
  "/portal",
  "/portal/announcements",
  "/portal/academics",
  "/portal/events",
  "/portal/surveys",
  "/portal/tasks",
  "/portal/documents",
  "/portal/directory",
] as const;

export type StudentLandingPath = (typeof STUDENT_LANDING_PATHS)[number];

export const studentLandingPathSchema = z.enum(STUDENT_LANDING_PATHS);

export const portalPolicySettingsSchema = z
  .object({
    portal_maintenance_mode: z.boolean(),
    maintenance_message: z.string().trim().min(5).max(500),
    allow_unverified_announcements: z.boolean(),
    allow_unverified_document_access: z.boolean(),
    portal_modules: portalModulesSchema.optional(),
    default_landing_path: studentLandingPathSchema.optional(),
    enable_content_protection: z.boolean().optional(),
  })
  .strict();

export const gpaPolicySettingsSchema = z
  .object({
    decimal_places: z.coerce.number().int().min(1).max(4),
    include_failed_in_gpa: z.boolean(),
    repeat_grade_policy: z.enum(["highest", "latest", "all"]),
    auto_publish_results: z.boolean().default(false),
    exclude_incomplete_from_gpa: z.boolean().optional(),
    exclude_withdrawn_from_gpa: z.boolean().optional(),
    include_absent_as_zero: z.boolean().optional(),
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

export const academicYearSchema = z
  .object({
    name: z.string().trim().min(3, "Academic year name is required").max(60),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
    is_current: z.boolean().default(false),
  })
  .refine((data) => data.end_date >= data.start_date, {
    message: "End date must be on or after start date",
    path: ["end_date"],
  });

export const adminAcademicsMutationSchema = z
  .discriminatedUnion("kind", [
    departmentSchema.extend({ kind: z.literal("department") }),
    moduleSchema.extend({ kind: z.literal("module") }),
    z.object({
      kind: z.literal("academic_year"),
      name: z.string().trim().min(3, "Academic year name is required").max(60),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
      is_current: z.boolean().default(false),
    }),
  ])
  .superRefine((data, ctx) => {
    if (data.kind === "academic_year" && data.end_date < data.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

export const adminAnnouncementDeleteSchema = z
  .object({
    id: z.string().uuid("Valid announcement ID is required"),
  })
  .strict();

export const resultUpsertSchema = z
  .object({
    student_id: z.string().uuid("Valid student ID is required"),
    module_id: z.string().uuid("Valid module ID is required"),
    semester_id: z.string().uuid("Valid semester ID is required"),
    marks: z.coerce
      .number()
      .refine((v) => Number.isFinite(v), "Marks must be a finite number")
      .refine((v) => v >= 0 && v <= 100, "Marks must be between 0 and 100"),
  })
  .strict();

export const resultPublishSchema = z
  .object({
    id: z.string().uuid("Valid result ID is required"),
    is_published: z.boolean(),
  })
  .strict();

export const representativeAssignSchema = z
  .object({
    profile_id: z.string().uuid("Valid profile ID is required"),
    role_id: z.string().uuid("Valid role ID is required"),
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  })
  .strict();

export const representativeRevokeSchema = z
  .object({
    id: z.string().uuid("Valid assignment ID is required"),
  })
  .strict();

export const representativeTogglePermissionSchema = z
  .object({
    role_id: z.string().uuid("Valid role ID is required"),
    permission_id: z.string().uuid("Valid permission ID is required"),
    enabled: z.boolean(),
  })
  .strict();

export const adminStudentUpdateSchema = z
  .object({
    id: z.string().uuid("Valid student ID is required"),
    registration_number: z.string().trim().min(2).max(40).optional(),
    index_number: z.string().trim().max(40).optional().nullable(),
    full_name: z.string().trim().min(2).max(160).optional(),
    email: z.string().trim().email().max(254).optional(),
    phone: z.string().trim().max(40).optional().nullable(),
    personal_email: z.string().trim().email().optional().or(z.literal("")).nullable(),
    department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
    status: z
      .enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"])
      .optional(),
    bio: z.string().max(1000).optional(),
    address: z.string().max(500).optional().nullable(),
    emergency_contact: z.string().max(250).optional().nullable(),
  })
  .strict()
  .refine((val) => Object.keys(val).some((k) => k !== "id"), {
    message: "At least one student field must be provided",
  });

export const adminStudentDeleteSchema = z
  .object({
    id: z.string().uuid("Valid student ID is required"),
  })
  .strict();
