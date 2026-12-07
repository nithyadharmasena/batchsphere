-- ============================================================================
-- BatchSphere — 025_security_indexes_hardening.sql
-- Idempotent security, RLS, storage, constraint, and index hardening:
--   1. Harden core SECURITY DEFINER helpers from 001/002 with SET search_path = ''
--   2. Restrict public.profiles SELECT RLS to own profile or admin/rep
--   3. Harden storage.objects policies & allowed MIME types (submissions, avatars)
--   4. Harden notifications, event_registrations, and announcements RLS
--   5. Add missing hot-path, FK, and query indexes
--   6. Add guarded singleton unique indexes and score CHECK constraints
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Harden trigger & SECURITY DEFINER helper functions (SET search_path = '')
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.has_permission(perm_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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

REVOKE ALL ON FUNCTION public.has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_admin_or_rep()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.profile_id = auth.uid()
      AND r.slug <> 'student'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin_or_rep() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_or_rep() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM public.students WHERE profile_id = auth.uid() LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_student_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_student_id() TO authenticated, service_role;

-- ============================================================================
-- 2. Restrict public.profiles SELECT RLS (preserves directory privacy)
-- ============================================================================

DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin_or_rep()
  );

-- ============================================================================
-- 3. Harden storage.objects policies & bucket MIME restrictions
-- ============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/zip',
  'application/x-zip-compressed'
]
WHERE id = 'submissions'
  AND allowed_mime_types IS NULL;

DROP POLICY IF EXISTS "submissions_own_or_rep" ON storage.objects;
DROP POLICY IF EXISTS "submissions_select_own_or_rep" ON storage.objects;
DROP POLICY IF EXISTS "submissions_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "submissions_update_own_or_rep" ON storage.objects;
DROP POLICY IF EXISTS "submissions_delete_own_or_rep" ON storage.objects;

CREATE POLICY "submissions_select_own_or_rep" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'submissions'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.has_permission('tasks.manage')
    )
  );

CREATE POLICY "submissions_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'submissions'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.has_permission('tasks.manage')
    )
  );

CREATE POLICY "submissions_update_own_or_rep" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'submissions'
    AND (
      public.has_permission('tasks.manage')
      OR (
        (storage.foldername(name))[1] = auth.uid()::text
        AND NOT EXISTS (
          SELECT 1
          FROM public.task_submissions ts
          WHERE ts.student_id = public.current_student_id()
            AND ts.submission_url LIKE '%' || storage.objects.name
            AND ts.status = 'graded'
        )
      )
    )
  )
  WITH CHECK (
    bucket_id = 'submissions'
    AND (
      public.has_permission('tasks.manage')
      OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );

CREATE POLICY "submissions_delete_own_or_rep" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'submissions'
    AND (
      public.has_permission('tasks.manage')
      OR (
        (storage.foldername(name))[1] = auth.uid()::text
        AND NOT EXISTS (
          SELECT 1
          FROM public.task_submissions ts
          WHERE ts.student_id = public.current_student_id()
            AND ts.submission_url LIKE '%' || storage.objects.name
            AND ts.status = 'graded'
        )
      )
    )
  );

DROP POLICY IF EXISTS "avatars_auth_update" ON storage.objects;
CREATE POLICY "avatars_auth_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_auth_delete" ON storage.objects;
CREATE POLICY "avatars_auth_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- 4. Harden notifications, event_registrations, and announcements RLS
-- ============================================================================

DROP POLICY IF EXISTS "notifications_insert_admin" ON public.notifications;
CREATE POLICY "notifications_insert_admin" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('notifications.send'));

CREATE OR REPLACE FUNCTION public.guard_notifications_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() = 'service_role'
     OR auth.uid() IS NULL
     OR public.has_permission('notifications.send') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.link_url IS DISTINCT FROM OLD.link_url
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only read status fields may be updated on notifications'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_notifications_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_notifications_update ON public.notifications;
CREATE TRIGGER trg_guard_notifications_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_notifications_update();

DROP POLICY IF EXISTS "event_regs_own" ON public.event_registrations;
DROP POLICY IF EXISTS "event_regs_manage" ON public.event_registrations;
DROP POLICY IF EXISTS "event_regs_insert_own" ON public.event_registrations;
DROP POLICY IF EXISTS "event_regs_update_own" ON public.event_registrations;
DROP POLICY IF EXISTS "event_regs_delete_own" ON public.event_registrations;

CREATE POLICY "event_regs_manage" ON public.event_registrations
  FOR ALL TO authenticated
  USING (public.has_permission('events.manage'))
  WITH CHECK (public.has_permission('events.manage'));

CREATE POLICY "event_regs_insert_own" ON public.event_registrations
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = public.current_student_id()
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_id
        AND e.status IN ('upcoming', 'ongoing')
    )
  );

CREATE POLICY "event_regs_update_own" ON public.event_registrations
  FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id())
  WITH CHECK (
    student_id = public.current_student_id()
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_id
        AND e.status IN ('upcoming', 'ongoing')
    )
  );

CREATE POLICY "event_regs_delete_own" ON public.event_registrations
  FOR DELETE TO authenticated
  USING (
    student_id = public.current_student_id()
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_id
        AND e.status IN ('upcoming', 'ongoing')
    )
  );

DROP POLICY IF EXISTS "announcements_select" ON public.announcements;
CREATE POLICY "announcements_select" ON public.announcements
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('announcements.manage')
    OR (
      published_at <= pg_catalog.now()
      AND (expires_at IS NULL OR expires_at > pg_catalog.now())
      AND (
        EXISTS (
          SELECT 1
          FROM public.students st
          WHERE st.profile_id = auth.uid()
            AND st.verification_status = 'verified'
        )
        OR public.portal_allows_unverified_announcements()
      )
    )
  );

-- ============================================================================
-- 5. Hot-path, foreign-key, and query indexes
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_documents_file_path
  ON public.documents (file_path);

CREATE INDEX IF NOT EXISTS idx_students_lower_email
  ON public.students (pg_catalog.lower(email));

CREATE INDEX IF NOT EXISTS idx_documents_visibility_created
  ON public.documents (visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_module
  ON public.documents (module_id)
  WHERE module_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_department
  ON public.documents (department_id)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surveys_status_closes
  ON public.surveys (status, closes_at);

CREATE INDEX IF NOT EXISTS idx_survey_questions_survey_order
  ON public.survey_questions (survey_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_survey_responses_respondent
  ON public.survey_responses (respondent_id)
  WHERE respondent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_survey_responses_question
  ON public.survey_responses (question_id);

CREATE INDEX IF NOT EXISTS idx_student_requests_student
  ON public.student_requests (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_submissions_student
  ON public.task_submissions (student_id);

CREATE INDEX IF NOT EXISTS idx_task_submissions_status
  ON public.task_submissions (status);

CREATE INDEX IF NOT EXISTS idx_event_registrations_student
  ON public.event_registrations (student_id);

CREATE INDEX IF NOT EXISTS idx_attendance_student
  ON public.attendance (student_id);

CREATE INDEX IF NOT EXISTS idx_department_prefs_student
  ON public.department_preferences (student_id);

CREATE INDEX IF NOT EXISTS idx_department_allocs_student
  ON public.department_allocations (student_id);

CREATE INDEX IF NOT EXISTS idx_department_allocs_cycle_status
  ON public.department_allocations (cycle_id, status);

CREATE INDEX IF NOT EXISTS idx_user_roles_role
  ON public.user_roles (role_id);

CREATE INDEX IF NOT EXISTS idx_user_roles_department
  ON public.user_roles (department_id)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_role_permissions_perm
  ON public.role_permissions (permission_id);

CREATE INDEX IF NOT EXISTS idx_modules_semester
  ON public.modules (semester_id)
  WHERE semester_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_modules_department
  ON public.modules (department_id)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enrolments_module
  ON public.enrolments (module_id);

CREATE INDEX IF NOT EXISTS idx_results_module
  ON public.results (module_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor
  ON public.audit_logs (actor_id, created_at DESC)
  WHERE actor_id IS NOT NULL;

-- ============================================================================
-- 6. Safe CHECK constraints & guarded singleton unique indexes
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_max_score_positive'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_max_score_positive
      CHECK (max_score IS NULL OR max_score > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'task_submissions_score_nonnegative'
      AND conrelid = 'public.task_submissions'::regclass
  ) THEN
    ALTER TABLE public.task_submissions
      ADD CONSTRAINT task_submissions_score_nonnegative
      CHECK (score IS NULL OR score >= 0) NOT VALID;
  END IF;
END
$$;

DO $$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.academic_years WHERE is_current = TRUE) <= 1 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_years_single_current
      ON public.academic_years (is_current)
      WHERE is_current = TRUE;
  END IF;

  IF (SELECT pg_catalog.count(*) FROM public.semesters WHERE is_current = TRUE) <= 1 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_single_current
      ON public.semesters (is_current)
      WHERE is_current = TRUE;
  END IF;

  IF (SELECT pg_catalog.count(*) FROM public.grading_scales WHERE is_default = TRUE) <= 1 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_grading_scales_single_default
      ON public.grading_scales (is_default)
      WHERE is_default = TRUE;
  END IF;
END
$$;

COMMIT;
