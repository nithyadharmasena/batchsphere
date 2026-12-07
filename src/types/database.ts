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
  index_number: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  personal_email: string | null;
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
  created_at: string;
  updated_at: string;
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
