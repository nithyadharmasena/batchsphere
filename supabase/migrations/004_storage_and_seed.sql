-- ============================================================================
-- BatchSphere — 004_storage_and_seed.sql
-- Storage buckets, storage RLS policies, 8 RBAC roles, permissions & defaults
-- ============================================================================

-- Create private/public storage buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('documents', 'documents', false, 52428800, ARRAY['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'application/zip']),
  ('submissions', 'submissions', false, 26214400, NULL),
  ('imports', 'imports', false, 10485760, ARRAY['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'])
ON CONFLICT (id) DO NOTHING;

-- Storage Policies
CREATE POLICY "avatars_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'avatars');
CREATE POLICY "avatars_auth_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "documents_auth_read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents');
CREATE POLICY "documents_rep_manage" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'documents' AND public.has_permission('documents.manage'))
  WITH CHECK (bucket_id = 'documents' AND public.has_permission('documents.manage'));

CREATE POLICY "submissions_own_or_rep" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_permission('tasks.manage')))
  WITH CHECK (bucket_id = 'submissions' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "imports_rep_only" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'imports' AND public.has_permission('students.import_export'))
  WITH CHECK (bucket_id = 'imports' AND public.has_permission('students.import_export'));

-- Seed 8 BatchSphere Roles
INSERT INTO public.roles (slug, name, description, hierarchy_level, is_system) VALUES
  ('batch_owner', 'Batch Owner', 'Full administrative control over the entire batch platform', 1, true),
  ('main_representative', 'Main Representative', 'Overall batch coordination, approvals, and student governance', 2, true),
  ('assistant_representative', 'Assistant Representative', 'Assists Main Representative with coordination and operations', 3, true),
  ('academic_representative', 'Academic Representative', 'Manages academic years, modules, results, GPA, and department selection', 4, true),
  ('department_representative', 'Department Representative', 'Coordinates department-level students, announcements, and academics', 5, true),
  ('event_coordinator', 'Event Coordinator', 'Manages batch events, meetings, registrations, and attendance', 6, true),
  ('finance_representative', 'Finance Representative', 'Manages batch finance-related requests, events, and analytics', 7, true),
  ('student', 'Student', 'Standard verified or pending batch student access', 100, true)
ON CONFLICT (slug) DO NOTHING;

-- Seed Granular Permissions
INSERT INTO public.permissions (key, module, description) VALUES
  ('admin.access', 'Admin', 'Access the Batch Admin Panel'),
  ('students.view', 'Students', 'View all student records including unverified'),
  ('students.create', 'Students', 'Register new students'),
  ('students.edit', 'Students', 'Edit and manage student status'),
  ('students.verify', 'Students', 'Approve or reject student verification'),
  ('students.import_export', 'Students', 'Bulk import/export CSV and Excel student lists'),
  ('roles.manage', 'Representatives', 'Assign and revoke batch representative roles'),
  ('academics.manage', 'Academics', 'Manage academic years, semesters, departments, and modules'),
  ('results.manage', 'Results', 'Enter, import, validate, and publish module results'),
  ('department_selection.manage', 'Department Selection', 'Configure capacities, run simulations, approve and publish allocations'),
  ('announcements.manage', 'Announcements', 'Create, pin, and delete batch announcements'),
  ('surveys.manage', 'Surveys', 'Create surveys/polls and view full analytics'),
  ('events.manage', 'Events', 'Create events, manage registrations, and mark attendance'),
  ('tasks.manage', 'Tasks', 'Create assignments/tasks and grade submissions'),
  ('documents.manage', 'Documents', 'Upload and manage batch documents and visibility'),
  ('notifications.send', 'Notifications', 'Send broadcast and targeted notifications'),
  ('requests.manage', 'Requests', 'Review, approve, and reject student requests'),
  ('analytics.view', 'Analytics', 'View batch-wide analytics and export reports'),
  ('settings.manage', 'Settings', 'Modify batch settings and grading rules'),
  ('audit_logs.view', 'Audit Logs', 'Inspect system-wide audit logs')
ON CONFLICT (key) DO NOTHING;

-- Seed Role -> Permission Matrix
WITH role_map AS (
  SELECT id, slug FROM public.roles
), perm_map AS (
  SELECT id, key FROM public.permissions
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM role_map r
JOIN perm_map p ON (
  -- Batch Owner gets everything
  r.slug = 'batch_owner'
  -- Main Representative gets everything except settings.manage? Let's give all operational + roles
  OR (r.slug = 'main_representative' AND p.key <> 'settings.manage')
  -- Assistant Representative
  OR (r.slug = 'assistant_representative' AND p.key IN (
    'admin.access', 'students.view', 'students.create', 'students.edit', 'students.verify',
    'announcements.manage', 'surveys.manage', 'events.manage', 'tasks.manage',
    'documents.manage', 'notifications.send', 'requests.manage', 'analytics.view'
  ))
  -- Academic Representative
  OR (r.slug = 'academic_representative' AND p.key IN (
    'admin.access', 'students.view', 'academics.manage', 'results.manage',
    'department_selection.manage', 'tasks.manage', 'documents.manage',
    'announcements.manage', 'analytics.view', 'requests.manage'
  ))
  -- Department Representative
  OR (r.slug = 'department_representative' AND p.key IN (
    'admin.access', 'students.view', 'announcements.manage', 'events.manage',
    'tasks.manage', 'documents.manage', 'surveys.manage'
  ))
  -- Event Coordinator
  OR (r.slug = 'event_coordinator' AND p.key IN (
    'admin.access', 'students.view', 'events.manage', 'announcements.manage',
    'surveys.manage', 'notifications.send'
  ))
  -- Finance Representative
  OR (r.slug = 'finance_representative' AND p.key IN (
    'admin.access', 'students.view', 'requests.manage', 'analytics.view',
    'documents.manage', 'announcements.manage'
  ))
)
ON CONFLICT DO NOTHING;

-- Default Configurable Grading Scale (4.0 University Scale)
INSERT INTO public.grading_scales (name, is_default, scale_rules)
VALUES (
  'Standard 4.0 University Scale',
  true,
  '[
    {"grade": "A+", "min_marks": 85, "max_marks": 100, "grade_point": 4.0},
    {"grade": "A",  "min_marks": 75, "max_marks": 84.99, "grade_point": 4.0},
    {"grade": "A-", "min_marks": 70, "max_marks": 74.99, "grade_point": 3.7},
    {"grade": "B+", "min_marks": 65, "max_marks": 69.99, "grade_point": 3.3},
    {"grade": "B",  "min_marks": 60, "max_marks": 64.99, "grade_point": 3.0},
    {"grade": "B-", "min_marks": 55, "max_marks": 59.99, "grade_point": 2.7},
    {"grade": "C+", "min_marks": 50, "max_marks": 54.99, "grade_point": 2.3},
    {"grade": "C",  "min_marks": 45, "max_marks": 49.99, "grade_point": 2.0},
    {"grade": "C-", "min_marks": 40, "max_marks": 44.99, "grade_point": 1.7},
    {"grade": "D+", "min_marks": 35, "max_marks": 39.99, "grade_point": 1.3},
    {"grade": "D",  "min_marks": 30, "max_marks": 34.99, "grade_point": 1.0},
    {"grade": "E",  "min_marks": 0,  "max_marks": 29.99, "grade_point": 0.0}
  ]'::jsonb
)
ON CONFLICT (name) DO NOTHING;

-- Default System Settings
INSERT INTO public.system_settings (key, value, description) VALUES
  ('batch_info', '{"batch_name": "Engineering Batch 27", "university_name": "University Batch Portal", "academic_year": "2025/2026", "tagline": "One Batch. One Community. One Platform."}'::jsonb, 'Core batch identity configuration'),
  ('registration_policy', '{"allow_self_registration": true, "require_admin_verification": true, "allowed_email_domains": []}'::jsonb, 'Student onboarding and verification rules'),
  ('gpa_policy', '{"decimal_places": 2, "include_failed_in_gpa": true, "repeat_grade_policy": "highest"}'::jsonb, 'GPA calculation rules')
ON CONFLICT (key) DO NOTHING;
