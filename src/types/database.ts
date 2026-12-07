import type { ThemeId } from "@/lib/themes/catalog";

export type { ThemeId } from "@/lib/themes/catalog";

export type RoleSlug =
  | "batch_owner"
  | "main_representative"
  | "assistant_representative"
  | "academic_representative"
  | "department_representative"
  | "event_coordinator"
  | "finance_representative"
  | "student";

export type StudentStatus =
  | "pending_verification"
  | "active"
  | "suspended"
  | "graduated"
  | "withdrawn";

export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";

export type ContentVisibilityStatus = "draft" | "published" | "hidden" | "archived";

export type CustomFieldType = "text" | "number" | "date" | "boolean" | "select";

export type ImportBatchStatus = "completed" | "rolled_back" | "failed";

export type AuditActorType = "admin" | "student" | "system";

export type AuditStatus = "success" | "failure" | "denied";

export type PortalModuleVisibility = "visible" | "hidden" | "read_only" | "maintenance";

export type PortalModuleKey =
  | "directory"
  | "academics"
  | "department_selection"
  | "announcements"
  | "surveys"
  | "events"
  | "tasks"
  | "documents"
  | "requests"
  | "notifications";

export interface PortalModuleConfig {
  enabled: boolean;
  visibility: PortalModuleVisibility;
  maintenance_message?: string;
}

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  theme_preference: "light" | "dark" | "system";
  notification_preferences: Record<string, boolean>;
  created_at: string;
  updated_at: string;
};

export type Department = {
  id: string;
  code: string;
  name: string;
  capacity: number;
  hod_name: string | null;
  description: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type Student = {
  id: string;
  profile_id: string | null;
  registration_number: string;
  student_id: string | null;
  index_number: string | null;
  name_with_initials: string | null;
  full_name: string;
  good_name: string | null;
  email: string | null;
  nic_normalized: string | null;
  date_of_birth: string | null;
  gender: string | null;
  district: string | null;
  school: string | null;
  z_score: number | null;
  phone: string | null;
  whatsapp: string | null;
  personal_email: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  department_id: string | null;
  department?: Department | null;
  status: StudentStatus;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  bio: string;
  address: string | null;
  emergency_contact: string | null;
  metadata?: Record<string, unknown>;
  custom_fields?: Record<string, unknown>;
  search_text?: string;
  created_at: string;
  updated_at: string;
};

export type StudentSession = {
  id: string;
  student_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  ip_hash: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
};

export type StudentCustomFieldDefinition = {
  id: string;
  key: string;
  label: string;
  field_type: CustomFieldType;
  options: string[];
  is_searchable: boolean;
  is_visible_to_student: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type StudentImportMapping = {
  id: string;
  name: string;
  mapping_json: Record<string, string>;
  custom_fields_json: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type StudentImportBatch = {
  id: string;
  filename: string;
  total_rows: number;
  imported_rows: number;
  updated_rows: number;
  duplicate_rows: number;
  error_rows: number;
  errors_json: unknown[];
  status: ImportBatchStatus;
  mapping_name: string | null;
  imported_by: string | null;
  created_at: string;
};

export type AuditLog = {
  id: string;
  actor_id: string | null;
  actor_type: AuditActorType;
  student_actor_id: string | null;
  action: string;
  category: string;
  status: AuditStatus;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};

export type GradeRule = {
  grade: string;
  min_marks: number;
  max_marks: number;
  grade_point: number;
};

export type GlobalSearchResult = {
  entity_type: "student" | "module" | "announcement" | "event" | "task" | "document";
  entity_id: string;
  title: string;
  subtitle: string;
  badge: string;
  url_path: string;
  rank_score: number;
};

export type SystemSettingKey =
  | "batch_info"
  | "registration_policy"
  | "portal_policy"
  | "gpa_policy"
  | "privacy_policy"
  | "system_preferences";

export interface BatchInfoSettings {
  app_name?: string;
  batch_name: string;
  university_name: string;
  academic_year: string;
  tagline: string;
  logo_url?: string | null;
  default_theme?: "light" | "dark" | "system";
  theme_palette?: ThemeId;
  enabled_themes?: ThemeId[];
  student_enabled_themes?: ThemeId[];
}

export interface RegistrationPolicySettings {
  allow_self_registration: boolean;
  require_admin_verification: boolean;
  allowed_email_domains: string[];
}

export interface PortalPolicySettings {
  portal_maintenance_mode: boolean;
  maintenance_message: string;
  allow_unverified_announcements: boolean;
  allow_unverified_document_access: boolean;
  portal_modules?: Partial<Record<PortalModuleKey, PortalModuleConfig>>;
}

export interface GpaPolicySettings {
  decimal_places: number;
  include_failed_in_gpa: boolean;
  repeat_grade_policy: "highest" | "latest" | "all";
  auto_publish_results?: boolean;
}

export interface PrivacyPolicySettings {
  directory_visibility: "active_only" | "verified_only" | "hidden";
  show_email_in_directory: boolean;
  show_phone_in_directory: boolean;
  allow_student_profile_edits: boolean;
}

export interface SystemPreferencesSettings {
  timezone: string;
  date_format: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
  default_notification_channels: {
    in_app: boolean;
    email: boolean;
  };
  audit_log_retention_days: number;
}

export interface SystemSettingsMap {
  batch_info: BatchInfoSettings;
  registration_policy: RegistrationPolicySettings;
  portal_policy: PortalPolicySettings;
  gpa_policy: GpaPolicySettings;
  privacy_policy: PrivacyPolicySettings;
  system_preferences: SystemPreferencesSettings;
}
