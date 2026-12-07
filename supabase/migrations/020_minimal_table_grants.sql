-- ============================================================================
-- BatchSphere — 020_minimal_table_grants.sql
-- CRIT-03: Enforce explicit least-privilege table GRANTs and REVOKEs across
-- all public tables so privileges strictly match RLS policies and app usage.
-- ============================================================================

BEGIN;

-- 1. Lock down schema privileges and clear broad default/legacy table grants
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;

-- Clear all existing table grants for PUBLIC, anon, and authenticated
-- (service_role privileges are intentionally preserved)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

-- 2. Auth, Profiles, RBAC & Bootstrap State
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, avatar_url, theme_preference, notification_preferences, updated_at)
  ON TABLE public.profiles TO authenticated;

GRANT SELECT ON TABLE public.roles TO authenticated;
GRANT SELECT ON TABLE public.permissions TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.role_permissions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_roles TO authenticated;
GRANT SELECT ON TABLE public.system_bootstrap_state TO authenticated;

-- 3. Students & Bulk Import Batches
--    (students UPDATE/INSERT are gated by 018_harden_students_rls.sql + protected-column trigger;
--     students DELETE is gated by students_delete_admin in 002_rls_policies.sql)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.students TO authenticated;
GRANT SELECT, INSERT ON TABLE public.student_import_batches TO authenticated;

-- 4. Academics & Results
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.departments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.academic_years TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.semesters TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.enrolments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.grading_scales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.results TO authenticated;

-- 5. Department Selection
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_selection_cycles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_allocations TO authenticated;

-- 6. Announcements & Surveys
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.announcements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.surveys TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.survey_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.survey_responses TO authenticated;

-- 7. Events & Attendance
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_registrations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.attendance TO authenticated;

-- 8. Tasks & Submissions
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tasks TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.task_submissions TO authenticated;

-- 9. Documents, Notifications & Student Requests
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.student_requests TO authenticated;

-- 10. System Settings & Audit Logs
GRANT SELECT, INSERT, UPDATE ON TABLE public.system_settings TO authenticated;

-- Audit logs are strictly read-only for authorized authenticated users; writes use service_role
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;

COMMIT;
