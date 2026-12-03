-- ============================================================================
-- BatchSphere — 002_rls_policies.sql
-- Auth triggers, RBAC helper functions, and Row Level Security policies
-- ============================================================================

-- Automatically create a profile & assign default 'student' role when a user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_role_id UUID;
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(COALESCE(NEW.email, ''), '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = CASE WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name ELSE public.profiles.full_name END;

  SELECT id INTO default_role_id FROM public.roles WHERE slug = 'student' LIMIT 1;
  IF default_role_id IS NOT NULL THEN
    INSERT INTO public.user_roles (profile_id, role_id)
    VALUES (NEW.id, default_role_id)
    ON CONFLICT (profile_id, role_id) DO NOTHING;
  END IF;

  -- Auto-link existing student record if email matches
  UPDATE public.students
  SET profile_id = NEW.id
  WHERE lower(email) = lower(COALESCE(NEW.email, ''))
    AND profile_id IS NULL;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- RBAC Helper: check if current authenticated user has a specific permission
CREATE OR REPLACE FUNCTION public.has_permission(perm_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE ur.profile_id = auth.uid()
      AND (r.slug = 'batch_owner' OR p.key = perm_key)
  );
$$;

-- RBAC Helper: check if current user holds any representative/admin role
CREATE OR REPLACE FUNCTION public.is_admin_or_rep()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.profile_id = auth.uid()
      AND r.slug <> 'student'
  );
$$;

-- Helper: get current user's student_id
CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.students WHERE profile_id = auth.uid() LIMIT 1;
$$;

-- Enable RLS on ALL tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_selection_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- PROFILES
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- ROLES & PERMISSIONS (Read-only for authenticated, manage for roles.manage)
CREATE POLICY "roles_select_authenticated" ON public.roles FOR SELECT TO authenticated USING (true);
CREATE POLICY "permissions_select_authenticated" ON public.permissions FOR SELECT TO authenticated USING (true);
CREATE POLICY "role_permissions_select_authenticated" ON public.role_permissions FOR SELECT TO authenticated USING (true);
CREATE POLICY "role_permissions_manage" ON public.role_permissions FOR ALL TO authenticated
  USING (public.has_permission('roles.manage')) WITH CHECK (public.has_permission('roles.manage'));

CREATE POLICY "user_roles_select_authenticated" ON public.user_roles FOR SELECT TO authenticated USING (true);
CREATE POLICY "user_roles_manage" ON public.user_roles FOR ALL TO authenticated
  USING (public.has_permission('roles.manage')) WITH CHECK (public.has_permission('roles.manage'));

-- DEPARTMENTS
CREATE POLICY "departments_select_authenticated" ON public.departments FOR SELECT TO authenticated USING (true);
CREATE POLICY "departments_manage" ON public.departments FOR ALL TO authenticated
  USING (public.has_permission('academics.manage')) WITH CHECK (public.has_permission('academics.manage'));

-- STUDENTS
CREATE POLICY "students_select_directory" ON public.students FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.has_permission('students.view')
    OR status = 'active'
  );
CREATE POLICY "students_insert_admin" ON public.students FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('students.create') OR profile_id = auth.uid());
CREATE POLICY "students_update_own_or_admin" ON public.students FOR UPDATE TO authenticated
  USING (profile_id = auth.uid() OR public.has_permission('students.edit') OR public.has_permission('students.verify'))
  WITH CHECK (profile_id = auth.uid() OR public.has_permission('students.edit') OR public.has_permission('students.verify'));
CREATE POLICY "students_delete_admin" ON public.students FOR DELETE TO authenticated
  USING (public.has_permission('students.edit'));

CREATE POLICY "import_batches_select" ON public.student_import_batches FOR SELECT TO authenticated
  USING (public.has_permission('students.import_export'));
CREATE POLICY "import_batches_insert" ON public.student_import_batches FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('students.import_export'));

-- ACADEMIC STRUCTURE
CREATE POLICY "academic_years_select" ON public.academic_years FOR SELECT TO authenticated USING (true);
CREATE POLICY "academic_years_manage" ON public.academic_years FOR ALL TO authenticated
  USING (public.has_permission('academics.manage')) WITH CHECK (public.has_permission('academics.manage'));

CREATE POLICY "semesters_select" ON public.semesters FOR SELECT TO authenticated USING (true);
CREATE POLICY "semesters_manage" ON public.semesters FOR ALL TO authenticated
  USING (public.has_permission('academics.manage')) WITH CHECK (public.has_permission('academics.manage'));

CREATE POLICY "modules_select" ON public.modules FOR SELECT TO authenticated USING (true);
CREATE POLICY "modules_manage" ON public.modules FOR ALL TO authenticated
  USING (public.has_permission('academics.manage')) WITH CHECK (public.has_permission('academics.manage'));

CREATE POLICY "enrolments_select" ON public.enrolments FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('academics.manage') OR public.has_permission('results.manage'));
CREATE POLICY "enrolments_manage" ON public.enrolments FOR ALL TO authenticated
  USING (public.has_permission('academics.manage')) WITH CHECK (public.has_permission('academics.manage'));

CREATE POLICY "grading_scales_select" ON public.grading_scales FOR SELECT TO authenticated USING (true);
CREATE POLICY "grading_scales_manage" ON public.grading_scales FOR ALL TO authenticated
  USING (public.has_permission('academics.manage') OR public.has_permission('settings.manage'))
  WITH CHECK (public.has_permission('academics.manage') OR public.has_permission('settings.manage'));

-- RESULTS (Students only see their own PUBLISHED results!)
CREATE POLICY "results_select" ON public.results FOR SELECT TO authenticated
  USING (
    (student_id = public.current_student_id() AND is_published = TRUE)
    OR public.has_permission('results.manage')
  );
CREATE POLICY "results_manage" ON public.results FOR ALL TO authenticated
  USING (public.has_permission('results.manage')) WITH CHECK (public.has_permission('results.manage'));

-- DEPARTMENT SELECTION
CREATE POLICY "dept_cycles_select" ON public.department_selection_cycles FOR SELECT TO authenticated
  USING (status <> 'draft' OR public.has_permission('department_selection.manage'));
CREATE POLICY "dept_cycles_manage" ON public.department_selection_cycles FOR ALL TO authenticated
  USING (public.has_permission('department_selection.manage')) WITH CHECK (public.has_permission('department_selection.manage'));

CREATE POLICY "dept_prefs_select" ON public.department_preferences FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('department_selection.manage'));
CREATE POLICY "dept_prefs_insert_own" ON public.department_preferences FOR INSERT TO authenticated
  WITH CHECK (student_id = public.current_student_id() OR public.has_permission('department_selection.manage'));
CREATE POLICY "dept_prefs_update_own" ON public.department_preferences FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('department_selection.manage'));
CREATE POLICY "dept_prefs_delete_own" ON public.department_preferences FOR DELETE TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('department_selection.manage'));

-- Allocations: students ONLY see published allocations!
CREATE POLICY "dept_allocations_select" ON public.department_allocations FOR SELECT TO authenticated
  USING (
    (student_id = public.current_student_id() AND status = 'published')
    OR public.has_permission('department_selection.manage')
  );
CREATE POLICY "dept_allocations_manage" ON public.department_allocations FOR ALL TO authenticated
  USING (public.has_permission('department_selection.manage')) WITH CHECK (public.has_permission('department_selection.manage'));

-- ANNOUNCEMENTS
CREATE POLICY "announcements_select" ON public.announcements FOR SELECT TO authenticated USING (true);
CREATE POLICY "announcements_manage" ON public.announcements FOR ALL TO authenticated
  USING (public.has_permission('announcements.manage')) WITH CHECK (public.has_permission('announcements.manage'));

-- SURVEYS
CREATE POLICY "surveys_select" ON public.surveys FOR SELECT TO authenticated
  USING (status <> 'draft' OR public.has_permission('surveys.manage'));
CREATE POLICY "surveys_manage" ON public.surveys FOR ALL TO authenticated
  USING (public.has_permission('surveys.manage')) WITH CHECK (public.has_permission('surveys.manage'));

CREATE POLICY "survey_questions_select" ON public.survey_questions FOR SELECT TO authenticated USING (true);
CREATE POLICY "survey_questions_manage" ON public.survey_questions FOR ALL TO authenticated
  USING (public.has_permission('surveys.manage')) WITH CHECK (public.has_permission('surveys.manage'));

CREATE POLICY "survey_responses_select" ON public.survey_responses FOR SELECT TO authenticated
  USING (respondent_id = auth.uid() OR public.has_permission('surveys.manage'));
CREATE POLICY "survey_responses_insert" ON public.survey_responses FOR INSERT TO authenticated
  WITH CHECK (respondent_id = auth.uid() OR respondent_id IS NULL);

-- EVENTS & ATTENDANCE
CREATE POLICY "events_select" ON public.events FOR SELECT TO authenticated USING (true);
CREATE POLICY "events_manage" ON public.events FOR ALL TO authenticated
  USING (public.has_permission('events.manage')) WITH CHECK (public.has_permission('events.manage'));

CREATE POLICY "event_regs_select" ON public.event_registrations FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('events.manage'));
CREATE POLICY "event_regs_own" ON public.event_registrations FOR ALL TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('events.manage'))
  WITH CHECK (student_id = public.current_student_id() OR public.has_permission('events.manage'));

CREATE POLICY "attendance_select" ON public.attendance FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('events.manage'));
CREATE POLICY "attendance_manage" ON public.attendance FOR ALL TO authenticated
  USING (public.has_permission('events.manage')) WITH CHECK (public.has_permission('events.manage'));

-- TASKS & SUBMISSIONS
CREATE POLICY "tasks_select" ON public.tasks FOR SELECT TO authenticated USING (true);
CREATE POLICY "tasks_manage" ON public.tasks FOR ALL TO authenticated
  USING (public.has_permission('tasks.manage')) WITH CHECK (public.has_permission('tasks.manage'));

CREATE POLICY "task_submissions_select" ON public.task_submissions FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('tasks.manage'));
CREATE POLICY "task_submissions_own" ON public.task_submissions FOR INSERT TO authenticated
  WITH CHECK (student_id = public.current_student_id());
CREATE POLICY "task_submissions_update" ON public.task_submissions FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('tasks.manage'));

-- DOCUMENTS
CREATE POLICY "documents_select" ON public.documents FOR SELECT TO authenticated
  USING (
    visibility = 'all_batch'
    OR (visibility = 'verified_only' AND EXISTS (SELECT 1 FROM public.students s WHERE s.profile_id = auth.uid() AND s.verification_status = 'verified'))
    OR (visibility = 'reps_only' AND public.is_admin_or_rep())
    OR public.has_permission('documents.manage')
  );
CREATE POLICY "documents_manage" ON public.documents FOR ALL TO authenticated
  USING (public.has_permission('documents.manage')) WITH CHECK (public.has_permission('documents.manage'));

-- NOTIFICATIONS
CREATE POLICY "notifications_select_own" ON public.notifications FOR SELECT TO authenticated
  USING (recipient_id = auth.uid());
CREATE POLICY "notifications_update_own" ON public.notifications FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());
CREATE POLICY "notifications_insert_admin" ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('notifications.send') OR recipient_id = auth.uid());

-- STUDENT REQUESTS
CREATE POLICY "student_requests_select" ON public.student_requests FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() OR public.has_permission('requests.manage'));
CREATE POLICY "student_requests_insert_own" ON public.student_requests FOR INSERT TO authenticated
  WITH CHECK (student_id = public.current_student_id());
CREATE POLICY "student_requests_update_admin" ON public.student_requests FOR UPDATE TO authenticated
  USING (public.has_permission('requests.manage')) WITH CHECK (public.has_permission('requests.manage'));

-- SYSTEM SETTINGS & AUDIT LOGS
CREATE POLICY "system_settings_select" ON public.system_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "system_settings_manage" ON public.system_settings FOR ALL TO authenticated
  USING (public.has_permission('settings.manage')) WITH CHECK (public.has_permission('settings.manage'));

CREATE POLICY "audit_logs_select" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_permission('audit_logs.view'));
CREATE POLICY "audit_logs_insert" ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());
