-- ============================================================================
-- BatchSphere — 027_phase2_rbac_themes_hardening.sql
-- Phase 2 Wave 1 Foundation:
--   1. Seed 'portal.access' permission (Super Admin bypasses via batch_owner)
--   2. Department Representative scoping helpers:
--      - public.current_assigned_department_id()
--      - public.is_department_rep_only()
--   3. Super Admin assignment protection trigger on public.user_roles
--      (preserves 006 initial Super Admin immutability trigger)
--   4. Harden public.sync_student_search_text() as SECURITY DEFINER
--   5. Add all_day flag to public.events
--   6. Department-scoped RLS policies for department_representative
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Seed 'portal.access' permission (do NOT auto-grant to non-Super-Admin)
-- ============================================================================

INSERT INTO public.permissions (key, module, description)
VALUES (
  'portal.access',
  'portal',
  'Switch from Admin Console to Student Portal preview'
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- 2. Department Representative helper functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_assigned_department_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT ur.department_id
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.profile_id = auth.uid()
    AND r.slug = 'department_representative'
    AND ur.department_id IS NOT NULL
  ORDER BY ur.assigned_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_assigned_department_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_assigned_department_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_department_rep_only()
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
      AND r.slug = 'department_representative'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.profile_id = auth.uid()
      AND r.slug NOT IN ('department_representative', 'student')
  );
$$;

REVOKE ALL ON FUNCTION public.is_department_rep_only() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_department_rep_only() TO authenticated, service_role;

-- ============================================================================
-- 3. Guard Super Admin (batch_owner) role assignments on public.user_roles
--    Compatible with 006 trg_protect_initial_super_admin_role
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_super_admin_role_protection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_old_batch_owner BOOLEAN;
  remaining_owner_count INTEGER;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.roles r
    WHERE r.id = OLD.role_id
      AND r.slug = 'batch_owner'
  ) INTO is_old_batch_owner;

  IF NOT is_old_batch_owner THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.role_id IS DISTINCT FROM OLD.role_id) THEN
    SELECT pg_catalog.count(*)::INTEGER
    INTO remaining_owner_count
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.slug = 'batch_owner';

    IF remaining_owner_count <= 1 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last remaining Super Admin role assignment'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF auth.role() = 'service_role' OR auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Super Admin role assignments are protected and cannot be modified or deleted here'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.guard_super_admin_role_protection() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_super_admin_role_protection ON public.user_roles;
CREATE TRIGGER trg_guard_super_admin_role_protection
  BEFORE DELETE OR UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_super_admin_role_protection();

-- ============================================================================
-- 4. Harden sync_student_search_text() as SECURITY DEFINER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_student_search_text()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_custom_text TEXT := '';
  v_combined TEXT := '';
BEGIN
  IF NEW.custom_fields IS NOT NULL AND pg_catalog.jsonb_typeof(NEW.custom_fields) = 'object' THEN
    SELECT COALESCE(
      pg_catalog.string_agg(
        NULLIF(pg_catalog.btrim(kv.value #>> '{}'), ''),
        ' '
      ),
      ''
    )
    INTO v_custom_text
    FROM pg_catalog.jsonb_each(NEW.custom_fields) AS kv(key, value)
    WHERE pg_catalog.jsonb_typeof(kv.value) IN ('string', 'number', 'boolean');
  END IF;

  -- Exclude nic_normalized and date_of_birth so auth credentials are never
  -- indexed into general search_text.
  v_combined := pg_catalog.concat_ws(
    ' ',
    NULLIF(pg_catalog.btrim(NEW.registration_number), ''),
    NULLIF(pg_catalog.btrim(NEW.student_id), ''),
    NULLIF(pg_catalog.btrim(NEW.index_number), ''),
    NULLIF(pg_catalog.btrim(NEW.name_with_initials), ''),
    NULLIF(pg_catalog.btrim(NEW.full_name), ''),
    NULLIF(pg_catalog.btrim(NEW.good_name), ''),
    NULLIF(pg_catalog.btrim(NEW.email), ''),
    NULLIF(pg_catalog.btrim(NEW.phone), ''),
    NULLIF(pg_catalog.btrim(NEW.whatsapp), ''),
    NULLIF(pg_catalog.btrim(NEW.district), ''),
    NULLIF(pg_catalog.btrim(NEW.school), ''),
    NULLIF(pg_catalog.btrim(v_custom_text), '')
  );

  NEW.search_text := pg_catalog.lower(
    pg_catalog.btrim(
      pg_catalog.regexp_replace(COALESCE(v_combined, ''), '\s+', ' ', 'g')
    )
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_student_search_text() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 5. Add all_day flag to public.events
-- ============================================================================

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT FALSE;

-- ============================================================================
-- 6. Department-scoped RLS for department_representative
--    Preserves full access for batch_owner and non-dept-scoped roles
-- ============================================================================

-- STUDENTS
DROP POLICY IF EXISTS "students_select_directory" ON public.students;
CREATE POLICY "students_select_directory" ON public.students
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR (
      public.has_permission('students.view')
      AND (
        NOT public.is_department_rep_only()
        OR department_id = public.current_assigned_department_id()
      )
    )
  );

DROP POLICY IF EXISTS "students_insert_admin" ON public.students;
CREATE POLICY "students_insert_admin" ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.has_permission('students.create')
      OR public.has_permission('students.import_export')
    )
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

DROP POLICY IF EXISTS "students_update_own_or_admin" ON public.students;
CREATE POLICY "students_update_own_or_admin" ON public.students
  FOR UPDATE TO authenticated
  USING (
    (
      public.has_permission('students.edit')
      OR public.has_permission('students.verify')
    )
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    (
      public.has_permission('students.edit')
      OR public.has_permission('students.verify')
    )
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

DROP POLICY IF EXISTS "students_delete_admin" ON public.students;
CREATE POLICY "students_delete_admin" ON public.students
  FOR DELETE TO authenticated
  USING (
    public.has_permission('students.edit')
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

-- ANNOUNCEMENTS
DROP POLICY IF EXISTS "announcements_select" ON public.announcements;
CREATE POLICY "announcements_select" ON public.announcements
  FOR SELECT TO authenticated
  USING (
    (
      (
        public.is_admin_or_rep()
        OR public.has_permission('announcements.manage')
      )
      AND (
        NOT public.is_department_rep_only()
        OR target_department_id = public.current_assigned_department_id()
        OR (target_department_id IS NULL AND visibility_status = 'published')
      )
    )
    OR (
      visibility_status = 'published'
      AND published_at <= pg_catalog.now()
      AND (expires_at IS NULL OR expires_at > pg_catalog.now())
      AND (
        target_department_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.students st
          WHERE st.profile_id = auth.uid()
            AND st.department_id = announcements.target_department_id
        )
      )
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

DROP POLICY IF EXISTS "announcements_manage" ON public.announcements;
CREATE POLICY "announcements_manage" ON public.announcements
  FOR ALL TO authenticated
  USING (
    public.has_permission('announcements.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    public.has_permission('announcements.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  );

-- EVENTS
DROP POLICY IF EXISTS "events_select" ON public.events;
CREATE POLICY "events_select" ON public.events
  FOR SELECT TO authenticated
  USING (
    (
      (
        public.is_admin_or_rep()
        OR public.has_permission('events.manage')
      )
      AND (
        NOT public.is_department_rep_only()
        OR target_department_id = public.current_assigned_department_id()
        OR (target_department_id IS NULL AND visibility_status = 'published')
      )
    )
    OR (
      visibility_status = 'published'
      AND (
        target_department_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.students st
          WHERE st.profile_id = auth.uid()
            AND st.department_id = events.target_department_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "events_manage" ON public.events;
CREATE POLICY "events_manage" ON public.events
  FOR ALL TO authenticated
  USING (
    public.has_permission('events.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    public.has_permission('events.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  );

-- TASKS
DROP POLICY IF EXISTS "tasks_select" ON public.tasks;
CREATE POLICY "tasks_select" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    (
      (
        public.is_admin_or_rep()
        OR public.has_permission('tasks.manage')
      )
      AND (
        NOT public.is_department_rep_only()
        OR target_department_id = public.current_assigned_department_id()
        OR (target_department_id IS NULL AND visibility_status = 'published')
      )
    )
    OR (
      visibility_status = 'published'
      AND (
        target_department_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.students st
          WHERE st.profile_id = auth.uid()
            AND st.department_id = tasks.target_department_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "tasks_manage" ON public.tasks;
CREATE POLICY "tasks_manage" ON public.tasks
  FOR ALL TO authenticated
  USING (
    public.has_permission('tasks.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    public.has_permission('tasks.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  );

-- SURVEYS
DROP POLICY IF EXISTS "surveys_select" ON public.surveys;
CREATE POLICY "surveys_select" ON public.surveys
  FOR SELECT TO authenticated
  USING (
    (
      (
        public.is_admin_or_rep()
        OR public.has_permission('surveys.manage')
      )
      AND (
        NOT public.is_department_rep_only()
        OR target_department_id = public.current_assigned_department_id()
        OR (target_department_id IS NULL AND status <> 'draft')
      )
    )
    OR (
      status <> 'draft'
      AND (
        target_department_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.students st
          WHERE st.profile_id = auth.uid()
            AND st.department_id = surveys.target_department_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "surveys_manage" ON public.surveys;
CREATE POLICY "surveys_manage" ON public.surveys
  FOR ALL TO authenticated
  USING (
    public.has_permission('surveys.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    public.has_permission('surveys.manage')
    AND (
      NOT public.is_department_rep_only()
      OR target_department_id = public.current_assigned_department_id()
    )
  );

-- MODULES
DROP POLICY IF EXISTS "modules_manage" ON public.modules;
CREATE POLICY "modules_manage" ON public.modules
  FOR ALL TO authenticated
  USING (
    public.has_permission('academics.manage')
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  )
  WITH CHECK (
    public.has_permission('academics.manage')
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

COMMIT;
