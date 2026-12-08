import type {
  AuditActorType,
  AuditStatus,
  ContentVisibilityStatus,
  CustomFieldType,
  GlobalSearchResult,
  GoogleCalendarHolidayCategory,
  GoogleCalendarHolidayStatus,
  GradeRule,
  HolidayCategory,
  ImportBatchStatus,
  ModuleType,
  ResultStatus,
  RoleSlug,
  SemesterStatus,
  StudentStatus,
  VerificationStatus,
} from "./database";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12";
  };
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          avatar_url: string | null;
          theme_preference: "light" | "dark" | "system";
          notification_preferences: Record<string, boolean>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string;
          avatar_url?: string | null;
          theme_preference?: "light" | "dark" | "system";
          notification_preferences?: Record<string, boolean>;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string;
          avatar_url?: string | null;
          theme_preference?: "light" | "dark" | "system";
          notification_preferences?: Record<string, boolean>;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      roles: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string;
          hierarchy_level: number;
          is_system: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          description?: string;
          hierarchy_level?: number;
          is_system?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          description?: string;
          hierarchy_level?: number;
          is_system?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      permissions: {
        Row: {
          id: string;
          key: string;
          module: string;
          description: string;
        };
        Insert: {
          id?: string;
          key: string;
          module: string;
          description?: string;
        };
        Update: {
          id?: string;
          key?: string;
          module?: string;
          description?: string;
        };
        Relationships: [];
      };
      role_permissions: {
        Row: {
          role_id: string;
          permission_id: string;
        };
        Insert: {
          role_id: string;
          permission_id: string;
        };
        Update: {
          role_id?: string;
          permission_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_permissions_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "role_permissions_permission_id_fkey";
            columns: ["permission_id"];
            isOneToOne: false;
            referencedRelation: "permissions";
            referencedColumns: ["id"];
          },
        ];
      };
      departments: {
        Row: {
          id: string;
          code: string;
          name: string;
          capacity: number;
          hod_name: string | null;
          description: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          capacity?: number;
          hod_name?: string | null;
          description?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          name?: string;
          capacity?: number;
          hod_name?: string | null;
          description?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          id: string;
          profile_id: string;
          role_id: string;
          department_id: string | null;
          assigned_by: string | null;
          assigned_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          role_id: string;
          department_id?: string | null;
          assigned_by?: string | null;
          assigned_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          role_id?: string;
          department_id?: string | null;
          assigned_by?: string | null;
          assigned_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_roles_role_id_fkey";
            columns: ["role_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_roles_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_roles_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      students: {
        Row: {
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
          status: StudentStatus;
          verification_status: VerificationStatus;
          verified_by: string | null;
          verified_at: string | null;
          rejection_reason: string | null;
          bio: string;
          address: string | null;
          emergency_contact: string | null;
          metadata: Record<string, Json>;
          custom_fields: Record<string, Json>;
          search_text: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id?: string | null;
          registration_number: string;
          student_id?: string | null;
          index_number?: string | null;
          name_with_initials?: string | null;
          full_name: string;
          good_name?: string | null;
          email?: string | null;
          nic_normalized?: string | null;
          date_of_birth?: string | null;
          gender?: string | null;
          district?: string | null;
          school?: string | null;
          z_score?: number | null;
          phone?: string | null;
          whatsapp?: string | null;
          personal_email?: string | null;
          guardian_name?: string | null;
          guardian_phone?: string | null;
          department_id?: string | null;
          status?: StudentStatus;
          verification_status?: VerificationStatus;
          verified_by?: string | null;
          verified_at?: string | null;
          rejection_reason?: string | null;
          bio?: string;
          address?: string | null;
          emergency_contact?: string | null;
          metadata?: Record<string, Json>;
          custom_fields?: Record<string, Json>;
          search_text?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string | null;
          registration_number?: string;
          student_id?: string | null;
          index_number?: string | null;
          name_with_initials?: string | null;
          full_name?: string;
          good_name?: string | null;
          email?: string | null;
          nic_normalized?: string | null;
          date_of_birth?: string | null;
          gender?: string | null;
          district?: string | null;
          school?: string | null;
          z_score?: number | null;
          phone?: string | null;
          whatsapp?: string | null;
          personal_email?: string | null;
          guardian_name?: string | null;
          guardian_phone?: string | null;
          department_id?: string | null;
          status?: StudentStatus;
          verification_status?: VerificationStatus;
          verified_by?: string | null;
          verified_at?: string | null;
          rejection_reason?: string | null;
          bio?: string;
          address?: string | null;
          emergency_contact?: string | null;
          metadata?: Record<string, Json>;
          custom_fields?: Record<string, Json>;
          search_text?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "students_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "students_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "students_verified_by_fkey";
            columns: ["verified_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_sessions: {
        Row: {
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
        Insert: {
          id?: string;
          student_id: string;
          token_hash: string;
          expires_at: string;
          revoked_at?: string | null;
          ip_hash?: string | null;
          user_agent?: string | null;
          created_at?: string;
          last_seen_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          token_hash?: string;
          expires_at?: string;
          revoked_at?: string | null;
          ip_hash?: string | null;
          user_agent?: string | null;
          created_at?: string;
          last_seen_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_sessions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
        ];
      };
      student_custom_field_definitions: {
        Row: {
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
        Insert: {
          id?: string;
          key: string;
          label: string;
          field_type?: CustomFieldType;
          options?: string[];
          is_searchable?: boolean;
          is_visible_to_student?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          label?: string;
          field_type?: CustomFieldType;
          options?: string[];
          is_searchable?: boolean;
          is_visible_to_student?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      student_import_mappings: {
        Row: {
          id: string;
          name: string;
          mapping_json: Record<string, string>;
          custom_fields_json: string[];
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          mapping_json?: Record<string, string>;
          custom_fields_json?: string[];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          mapping_json?: Record<string, string>;
          custom_fields_json?: string[];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_import_mappings_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_import_batches: {
        Row: {
          id: string;
          filename: string;
          total_rows: number;
          imported_rows: number;
          updated_rows: number;
          duplicate_rows: number;
          error_rows: number;
          errors_json: Json;
          status: ImportBatchStatus;
          mapping_name: string | null;
          imported_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          filename: string;
          total_rows?: number;
          imported_rows?: number;
          updated_rows?: number;
          duplicate_rows?: number;
          error_rows?: number;
          errors_json?: Json;
          status?: ImportBatchStatus;
          mapping_name?: string | null;
          imported_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          filename?: string;
          total_rows?: number;
          imported_rows?: number;
          updated_rows?: number;
          duplicate_rows?: number;
          error_rows?: number;
          errors_json?: Json;
          status?: ImportBatchStatus;
          mapping_name?: string | null;
          imported_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_import_batches_imported_by_fkey";
            columns: ["imported_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      academic_years: {
        Row: {
          id: string;
          name: string;
          start_date: string;
          end_date: string;
          is_current: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          start_date: string;
          end_date: string;
          is_current?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          start_date?: string;
          end_date?: string;
          is_current?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      semesters: {
        Row: {
          id: string;
          academic_year_id: string;
          name: string;
          semester_number: number;
          start_date: string;
          end_date: string;
          is_current: boolean;
          status: SemesterStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          academic_year_id: string;
          name: string;
          semester_number: number;
          start_date: string;
          end_date: string;
          is_current?: boolean;
          status?: SemesterStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          academic_year_id?: string;
          name?: string;
          semester_number?: number;
          start_date?: string;
          end_date?: string;
          is_current?: boolean;
          status?: SemesterStatus;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "semesters_academic_year_id_fkey";
            columns: ["academic_year_id"];
            isOneToOne: false;
            referencedRelation: "academic_years";
            referencedColumns: ["id"];
          },
        ];
      };
      modules: {
        Row: {
          id: string;
          code: string;
          title: string;
          credits: number;
          semester_id: string | null;
          semester_number: number | null;
          academic_year_id: string | null;
          department_id: string | null;
          is_core: boolean;
          module_type: ModuleType;
          is_common: boolean;
          counts_toward_gpa: boolean;
          is_archived: boolean;
          description: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          title: string;
          credits: number;
          semester_id?: string | null;
          semester_number?: number | null;
          academic_year_id?: string | null;
          department_id?: string | null;
          is_core?: boolean;
          module_type?: ModuleType;
          is_common?: boolean;
          counts_toward_gpa?: boolean;
          is_archived?: boolean;
          description?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          title?: string;
          credits?: number;
          semester_id?: string | null;
          semester_number?: number | null;
          academic_year_id?: string | null;
          department_id?: string | null;
          is_core?: boolean;
          module_type?: ModuleType;
          is_common?: boolean;
          counts_toward_gpa?: boolean;
          is_archived?: boolean;
          description?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "modules_semester_id_fkey";
            columns: ["semester_id"];
            isOneToOne: false;
            referencedRelation: "semesters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "modules_academic_year_id_fkey";
            columns: ["academic_year_id"];
            isOneToOne: false;
            referencedRelation: "academic_years";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "modules_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      enrolments: {
        Row: {
          id: string;
          student_id: string;
          module_id: string;
          semester_id: string;
          status: "enrolled" | "dropped" | "completed";
          enrolled_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          module_id: string;
          semester_id: string;
          status?: "enrolled" | "dropped" | "completed";
          enrolled_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          module_id?: string;
          semester_id?: string;
          status?: "enrolled" | "dropped" | "completed";
          enrolled_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "enrolments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrolments_module_id_fkey";
            columns: ["module_id"];
            isOneToOne: false;
            referencedRelation: "modules";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "enrolments_semester_id_fkey";
            columns: ["semester_id"];
            isOneToOne: false;
            referencedRelation: "semesters";
            referencedColumns: ["id"];
          },
        ];
      };
      grading_scales: {
        Row: {
          id: string;
          name: string;
          is_default: boolean;
          scale_rules: GradeRule[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          is_default?: boolean;
          scale_rules: GradeRule[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          is_default?: boolean;
          scale_rules?: GradeRule[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      results: {
        Row: {
          id: string;
          enrolment_id: string | null;
          student_id: string;
          module_id: string;
          semester_id: string;
          marks: number | null;
          grade: string;
          grade_point: number;
          credits: number;
          result_status: ResultStatus;
          attempt_number: number;
          is_published: boolean;
          published_at: string | null;
          entered_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          enrolment_id?: string | null;
          student_id: string;
          module_id: string;
          semester_id: string;
          marks?: number | null;
          grade: string;
          grade_point: number;
          credits: number;
          result_status?: ResultStatus;
          attempt_number?: number;
          is_published?: boolean;
          published_at?: string | null;
          entered_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          enrolment_id?: string | null;
          student_id?: string;
          module_id?: string;
          semester_id?: string;
          marks?: number | null;
          grade?: string;
          grade_point?: number;
          credits?: number;
          result_status?: ResultStatus;
          attempt_number?: number;
          is_published?: boolean;
          published_at?: string | null;
          entered_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "results_enrolment_id_fkey";
            columns: ["enrolment_id"];
            isOneToOne: false;
            referencedRelation: "enrolments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "results_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "results_module_id_fkey";
            columns: ["module_id"];
            isOneToOne: false;
            referencedRelation: "modules";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "results_semester_id_fkey";
            columns: ["semester_id"];
            isOneToOne: false;
            referencedRelation: "semesters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "results_entered_by_fkey";
            columns: ["entered_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      result_import_batches: {
        Row: {
          id: string;
          semester_id: string | null;
          semester_number: number | null;
          department_id: string | null;
          filename: string;
          total_rows: number;
          imported_rows: number;
          updated_rows: number;
          skipped_rows: number;
          error_rows: number;
          errors_json: Json;
          imported_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          semester_id?: string | null;
          semester_number?: number | null;
          department_id?: string | null;
          filename: string;
          total_rows?: number;
          imported_rows?: number;
          updated_rows?: number;
          skipped_rows?: number;
          error_rows?: number;
          errors_json?: Json;
          imported_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          semester_id?: string | null;
          semester_number?: number | null;
          department_id?: string | null;
          filename?: string;
          total_rows?: number;
          imported_rows?: number;
          updated_rows?: number;
          skipped_rows?: number;
          error_rows?: number;
          errors_json?: Json;
          imported_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "result_import_batches_semester_id_fkey";
            columns: ["semester_id"];
            isOneToOne: false;
            referencedRelation: "semesters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "result_import_batches_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "result_import_batches_imported_by_fkey";
            columns: ["imported_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      public_holidays: {
        Row: {
          id: string;
          holiday_date: string;
          year: number;
          name_en: string;
          name_si: string | null;
          name_ta: string | null;
          category: HolidayCategory;
          is_poya: boolean;
          is_enabled: boolean;
          source: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          holiday_date: string;
          year: number;
          name_en: string;
          name_si?: string | null;
          name_ta?: string | null;
          category?: HolidayCategory;
          is_poya?: boolean;
          is_enabled?: boolean;
          source?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          holiday_date?: string;
          year?: number;
          name_en?: string;
          name_si?: string | null;
          name_ta?: string | null;
          category?: HolidayCategory;
          is_poya?: boolean;
          is_enabled?: boolean;
          source?: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "public_holidays_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      google_calendar_holidays: {
        Row: {
          id: string;
          source_calendar_id: string;
          external_event_id: string;
          title: string;
          start_date: string;
          end_date: string;
          description: string | null;
          status: GoogleCalendarHolidayStatus;
          category: GoogleCalendarHolidayCategory;
          original_event_metadata: Json;
          last_synced_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          source_calendar_id: string;
          external_event_id: string;
          title: string;
          start_date: string;
          end_date: string;
          description?: string | null;
          status?: GoogleCalendarHolidayStatus;
          category: GoogleCalendarHolidayCategory;
          original_event_metadata?: Json;
          last_synced_at: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          source_calendar_id?: string;
          external_event_id?: string;
          title?: string;
          start_date?: string;
          end_date?: string;
          description?: string | null;
          status?: GoogleCalendarHolidayStatus;
          category?: GoogleCalendarHolidayCategory;
          original_event_metadata?: Json;
          last_synced_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      google_calendar_sync_state: {
        Row: {
          source_calendar_id: string;
          last_successful_sync_at: string;
          imported_count: number;
          updated_count: number;
          unchanged_count: number;
          cancelled_count: number;
          updated_at: string;
        };
        Insert: {
          source_calendar_id: string;
          last_successful_sync_at: string;
          imported_count?: number;
          updated_count?: number;
          unchanged_count?: number;
          cancelled_count?: number;
          updated_at?: string;
        };
        Update: {
          source_calendar_id?: string;
          last_successful_sync_at?: string;
          imported_count?: number;
          updated_count?: number;
          unchanged_count?: number;
          cancelled_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      department_selection_cycles: {
        Row: {
          id: string;
          title: string;
          academic_year_id: string | null;
          submission_deadline: string;
          status: string;
          notes: string;
          approved_by: string | null;
          approved_at: string | null;
          published_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          academic_year_id?: string | null;
          submission_deadline: string;
          status?: string;
          notes?: string;
          approved_by?: string | null;
          approved_at?: string | null;
          published_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          academic_year_id?: string | null;
          submission_deadline?: string;
          status?: string;
          notes?: string;
          approved_by?: string | null;
          approved_at?: string | null;
          published_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_selection_cycles_academic_year_id_fkey";
            columns: ["academic_year_id"];
            isOneToOne: false;
            referencedRelation: "academic_years";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_selection_cycles_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_selection_cycles_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      department_preferences: {
        Row: {
          id: string;
          cycle_id: string;
          student_id: string;
          department_id: string;
          preference_rank: number;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          cycle_id: string;
          student_id: string;
          department_id: string;
          preference_rank: number;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          cycle_id?: string;
          student_id?: string;
          department_id?: string;
          preference_rank?: number;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_preferences_cycle_id_fkey";
            columns: ["cycle_id"];
            isOneToOne: false;
            referencedRelation: "department_selection_cycles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_preferences_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_preferences_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      department_allocations: {
        Row: {
          id: string;
          cycle_id: string;
          student_id: string;
          department_id: string | null;
          gpa_at_allocation: number;
          preference_matched: number | null;
          status: string;
          allocated_at: string;
        };
        Insert: {
          id?: string;
          cycle_id: string;
          student_id: string;
          department_id?: string | null;
          gpa_at_allocation?: number;
          preference_matched?: number | null;
          status?: string;
          allocated_at?: string;
        };
        Update: {
          id?: string;
          cycle_id?: string;
          student_id?: string;
          department_id?: string | null;
          gpa_at_allocation?: number;
          preference_matched?: number | null;
          status?: string;
          allocated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_allocations_cycle_id_fkey";
            columns: ["cycle_id"];
            isOneToOne: false;
            referencedRelation: "department_selection_cycles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_allocations_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "department_allocations_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      announcements: {
        Row: {
          id: string;
          title: string;
          content: string;
          category: string;
          priority: string;
          is_pinned: boolean;
          target_department_id: string | null;
          visibility_status: ContentVisibilityStatus;
          published_at: string;
          expires_at: string | null;
          author_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          content: string;
          category?: string;
          priority?: string;
          is_pinned?: boolean;
          target_department_id?: string | null;
          visibility_status?: ContentVisibilityStatus;
          published_at?: string;
          expires_at?: string | null;
          author_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          content?: string;
          category?: string;
          priority?: string;
          is_pinned?: boolean;
          target_department_id?: string | null;
          visibility_status?: ContentVisibilityStatus;
          published_at?: string;
          expires_at?: string | null;
          author_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "announcements_target_department_id_fkey";
            columns: ["target_department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "announcements_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      surveys: {
        Row: {
          id: string;
          title: string;
          description: string;
          is_anonymous: boolean;
          allow_response_editing: boolean;
          editable_by_roles: RoleSlug[];
          status: string;
          target_department_id: string | null;
          closes_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          is_anonymous?: boolean;
          allow_response_editing?: boolean;
          editable_by_roles?: RoleSlug[];
          status?: string;
          target_department_id?: string | null;
          closes_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string;
          is_anonymous?: boolean;
          allow_response_editing?: boolean;
          editable_by_roles?: RoleSlug[];
          status?: string;
          target_department_id?: string | null;
          closes_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "surveys_target_department_id_fkey";
            columns: ["target_department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "surveys_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      survey_questions: {
        Row: {
          id: string;
          survey_id: string;
          question_text: string;
          question_type: string;
          options: string[];
          is_required: boolean;
          sort_order: number;
        };
        Insert: {
          id?: string;
          survey_id: string;
          question_text: string;
          question_type: string;
          options?: string[];
          is_required?: boolean;
          sort_order?: number;
        };
        Update: {
          id?: string;
          survey_id?: string;
          question_text?: string;
          question_type?: string;
          options?: string[];
          is_required?: boolean;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "survey_questions_survey_id_fkey";
            columns: ["survey_id"];
            isOneToOne: false;
            referencedRelation: "surveys";
            referencedColumns: ["id"];
          },
        ];
      };
      survey_responses: {
        Row: {
          id: string;
          survey_id: string;
          question_id: string;
          respondent_id: string | null;
          answer: Json;
          submitted_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          survey_id: string;
          question_id: string;
          respondent_id?: string | null;
          answer: Json;
          submitted_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          survey_id?: string;
          question_id?: string;
          respondent_id?: string | null;
          answer?: Json;
          submitted_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "survey_responses_survey_id_fkey";
            columns: ["survey_id"];
            isOneToOne: false;
            referencedRelation: "surveys";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "survey_responses_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "survey_questions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "survey_responses_respondent_id_fkey";
            columns: ["respondent_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      survey_submissions: {
        Row: {
          id: string;
          survey_id: string;
          respondent_id: string;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          survey_id: string;
          respondent_id: string;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          survey_id?: string;
          respondent_id?: string;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "survey_submissions_survey_id_fkey";
            columns: ["survey_id"];
            isOneToOne: false;
            referencedRelation: "surveys";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "survey_submissions_respondent_id_fkey";
            columns: ["respondent_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      events: {
        Row: {
          id: string;
          title: string;
          description: string;
          event_type: string;
          location: string | null;
          meeting_url: string | null;
          start_time: string;
          end_time: string;
          all_day?: boolean;
          capacity: number | null;
          registration_required: boolean;
          status: string;
          visibility_status: ContentVisibilityStatus;
          target_department_id: string | null;
          responsible_rep_id: string | null;
          attachment_document_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          event_type?: string;
          location?: string | null;
          meeting_url?: string | null;
          start_time: string;
          end_time: string;
          all_day?: boolean;
          capacity?: number | null;
          registration_required?: boolean;
          status?: string;
          visibility_status?: ContentVisibilityStatus;
          target_department_id?: string | null;
          responsible_rep_id?: string | null;
          attachment_document_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string;
          event_type?: string;
          location?: string | null;
          meeting_url?: string | null;
          start_time?: string;
          end_time?: string;
          all_day?: boolean;
          capacity?: number | null;
          registration_required?: boolean;
          status?: string;
          visibility_status?: ContentVisibilityStatus;
          target_department_id?: string | null;
          responsible_rep_id?: string | null;
          attachment_document_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "events_target_department_id_fkey";
            columns: ["target_department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "events_responsible_rep_id_fkey";
            columns: ["responsible_rep_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "events_attachment_document_id_fkey";
            columns: ["attachment_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "events_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      event_registrations: {
        Row: {
          id: string;
          event_id: string;
          student_id: string;
          status: string;
          registered_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          student_id: string;
          status?: string;
          registered_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          student_id?: string;
          status?: string;
          registered_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_registrations_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_registrations_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
        ];
      };
      attendance: {
        Row: {
          id: string;
          event_id: string;
          student_id: string;
          status: string;
          marked_by: string | null;
          marked_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          student_id: string;
          status?: string;
          marked_by?: string | null;
          marked_at?: string;
        };
        Update: {
          id?: string;
          event_id?: string;
          student_id?: string;
          status?: string;
          marked_by?: string | null;
          marked_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendance_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendance_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attendance_marked_by_fkey";
            columns: ["marked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          title: string;
          description: string;
          module_id: string | null;
          due_date: string | null;
          priority: string;
          max_score: number | null;
          allow_submissions: boolean;
          visibility_status: ContentVisibilityStatus;
          target_department_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          module_id?: string | null;
          due_date?: string | null;
          priority?: string;
          max_score?: number | null;
          allow_submissions?: boolean;
          visibility_status?: ContentVisibilityStatus;
          target_department_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string;
          module_id?: string | null;
          due_date?: string | null;
          priority?: string;
          max_score?: number | null;
          allow_submissions?: boolean;
          visibility_status?: ContentVisibilityStatus;
          target_department_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_module_id_fkey";
            columns: ["module_id"];
            isOneToOne: false;
            referencedRelation: "modules";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_target_department_id_fkey";
            columns: ["target_department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      task_submissions: {
        Row: {
          id: string;
          task_id: string;
          student_id: string;
          submission_url: string | null;
          notes: string;
          status: string;
          score: number | null;
          feedback: string | null;
          graded_by: string | null;
          graded_at: string | null;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          task_id: string;
          student_id: string;
          submission_url?: string | null;
          notes?: string;
          status?: string;
          score?: number | null;
          feedback?: string | null;
          graded_by?: string | null;
          graded_at?: string | null;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          task_id?: string;
          student_id?: string;
          submission_url?: string | null;
          notes?: string;
          status?: string;
          score?: number | null;
          feedback?: string | null;
          graded_by?: string | null;
          graded_at?: string | null;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_submissions_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_submissions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_submissions_graded_by_fkey";
            columns: ["graded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      documents: {
        Row: {
          id: string;
          title: string;
          description: string;
          category: string;
          file_path: string;
          file_name: string;
          file_size: number;
          mime_type: string;
          module_id: string | null;
          department_id: string | null;
          visibility: string;
          uploaded_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          category?: string;
          file_path: string;
          file_name: string;
          file_size?: number;
          mime_type?: string;
          module_id?: string | null;
          department_id?: string | null;
          visibility?: string;
          uploaded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          description?: string;
          category?: string;
          file_path?: string;
          file_name?: string;
          file_size?: number;
          mime_type?: string;
          module_id?: string | null;
          department_id?: string | null;
          visibility?: string;
          uploaded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "documents_module_id_fkey";
            columns: ["module_id"];
            isOneToOne: false;
            referencedRelation: "modules";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          recipient_id: string;
          title: string;
          body: string;
          type: string;
          link_url: string | null;
          is_read: boolean;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          recipient_id: string;
          title: string;
          body: string;
          type?: string;
          link_url?: string | null;
          is_read?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          recipient_id?: string;
          title?: string;
          body?: string;
          type?: string;
          link_url?: string | null;
          is_read?: boolean;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_requests: {
        Row: {
          id: string;
          student_id: string;
          request_type: string;
          subject: string;
          description: string;
          status: string;
          admin_notes: string | null;
          handled_by: string | null;
          handled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          request_type: string;
          subject: string;
          description: string;
          status?: string;
          admin_notes?: string | null;
          handled_by?: string | null;
          handled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          request_type?: string;
          subject?: string;
          description?: string;
          status?: string;
          admin_notes?: string | null;
          handled_by?: string | null;
          handled_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_requests_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_requests_handled_by_fkey";
            columns: ["handled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      system_settings: {
        Row: {
          key: string;
          value: Json;
          description: string;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          key: string;
          value: Json;
          description?: string;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          key?: string;
          value?: Json;
          description?: string;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "system_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          actor_type: AuditActorType;
          student_actor_id: string | null;
          actor_role_snapshot: string | null;
          department_scope_snapshot: string | null;
          action: string;
          category: string;
          status: AuditStatus;
          entity_type: string;
          entity_id: string | null;
          old_values: Json | null;
          new_values: Json | null;
          metadata: Record<string, Json>;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id?: string | null;
          actor_type?: AuditActorType;
          student_actor_id?: string | null;
          actor_role_snapshot?: string | null;
          department_scope_snapshot?: string | null;
          action: string;
          category?: string;
          status?: AuditStatus;
          entity_type: string;
          entity_id?: string | null;
          old_values?: Json | null;
          new_values?: Json | null;
          metadata?: Record<string, Json>;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          actor_id?: string | null;
          actor_type?: AuditActorType;
          student_actor_id?: string | null;
          actor_role_snapshot?: string | null;
          department_scope_snapshot?: string | null;
          action?: string;
          category?: string;
          status?: AuditStatus;
          entity_type?: string;
          entity_id?: string | null;
          old_values?: Json | null;
          new_values?: Json | null;
          metadata?: Record<string, Json>;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_logs_student_actor_id_fkey";
            columns: ["student_actor_id"];
            isOneToOne: false;
            referencedRelation: "students";
            referencedColumns: ["id"];
          },
        ];
      };
      system_bootstrap_state: {
        Row: {
          id: boolean;
          is_initialized: boolean;
          initial_super_admin_profile_id: string | null;
          initial_super_admin_email: string | null;
          initialized_at: string | null;
        };
        Insert: {
          id?: boolean;
          is_initialized?: boolean;
          initial_super_admin_profile_id?: string | null;
          initial_super_admin_email?: string | null;
          initialized_at?: string | null;
        };
        Update: {
          id?: boolean;
          is_initialized?: boolean;
          initial_super_admin_profile_id?: string | null;
          initial_super_admin_email?: string | null;
          initialized_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "system_bootstrap_state_initial_super_admin_profile_id_fkey";
            columns: ["initial_super_admin_profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      get_student_directory: {
        Args: {
          search_query?: string | null;
          max_rows?: number;
        };
        Returns: Array<{
          id: string;
          registration_number: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          department_code: string | null;
          department_name: string | null;
        }>;
      };
      global_search: {
        Args: {
          search_query: string;
          max_results?: number;
        };
        Returns: GlobalSearchResult[];
      };
      has_any_role: {
        Args: {
          allowed_roles: string[];
        };
        Returns: boolean;
      };
      has_permission: {
        Args: {
          perm_key: string;
        };
        Returns: boolean;
      };
      is_admin_or_rep: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      current_student_id: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      current_assigned_department_id: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      is_department_rep_only: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_batch_owner: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_initial_super_admin: {
        Args: {
          target_profile_id: string;
        };
        Returns: boolean;
      };
      bootstrap_initial_super_admin: {
        Args: {
          target_profile_id: string;
          target_email: string;
        };
        Returns: Json;
      };
      can_access_document: {
        Args: {
          doc_visibility: string;
        };
        Returns: boolean;
      };
      portal_allows_unverified_announcements: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      save_department_allocation_simulation: {
        Args: {
          p_cycle_id: string;
          p_allocations: Json;
        };
        Returns: Json;
      };
      approve_department_allocation_cycle: {
        Args: {
          p_cycle_id: string;
        };
        Returns: Json;
      };
      publish_department_allocation_cycle: {
        Args: {
          p_cycle_id: string;
        };
        Returns: Json;
      };
      replace_department_preferences: {
        Args: {
          p_cycle_id: string;
          p_department_ids: string[];
        };
        Returns: undefined;
      };
      submit_survey_responses: {
        Args: {
          p_survey_id: string;
          p_answers: Json;
        };
        Returns: Json;
      };
      get_admin_analytics_summary: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      sync_google_calendar_holidays: {
        Args: {
          p_events: Json;
          p_start_year: number;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
