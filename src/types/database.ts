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

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  theme_preference: "light" | "dark" | "system";
  notification_preferences: Record<string, boolean>;
  created_at: string;
  updated_at: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  capacity: number;
  hod_name: string | null;
  description: string;
  is_active: boolean;
}

export interface Student {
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
  created_at: string;
  updated_at: string;
}

export interface GradeRule {
  grade: string;
  min_marks: number;
  max_marks: number;
  grade_point: number;
}

export interface GlobalSearchResult {
  entity_type: "student" | "module" | "announcement" | "event" | "task" | "document";
  entity_id: string;
  title: string;
  subtitle: string;
  badge: string;
  url_path: string;
  rank_score: number;
}
