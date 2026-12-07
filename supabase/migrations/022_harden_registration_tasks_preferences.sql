-- ============================================================================
-- BatchSphere — 022_harden_registration_tasks_preferences.sql
-- HIGH-01: Defer student account linking until email confirmation
-- HIGH-04: Harden task_submissions RLS & add grading immutability trigger
-- HIGH-05: Enforce cycle status/deadline on department_preferences & add atomic RPC
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. HIGH-01: Registration & Post-Confirmation Student Linking
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  default_role_id UUID;
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      pg_catalog.split_part(COALESCE(NEW.email, ''), '@', 1)
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = CASE
        WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name
        ELSE public.profiles.full_name
      END;

  SELECT id INTO default_role_id
  FROM public.roles
  WHERE slug = 'student'
  LIMIT 1;

  IF default_role_id IS NOT NULL THEN
    INSERT INTO public.user_roles (profile_id, role_id)
    VALUES (NEW.id, default_role_id)
    ON CONFLICT (profile_id, role_id) DO NOTHING;
  END IF;

  -- Link pre-imported student row ONLY if email is already confirmed
  IF NEW.email_confirmed_at IS NOT NULL AND COALESCE(NEW.email, '') <> '' THEN
    UPDATE public.students
    SET profile_id = NEW.id
    WHERE pg_catalog.lower(email) = pg_catalog.lower(NEW.email)
      AND profile_id IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_auth_user_confirmed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.email_confirmed_at IS NULL
     AND NEW.email_confirmed_at IS NOT NULL
     AND COALESCE(NEW.email, '') <> '' THEN
    UPDATE public.students
    SET profile_id = NEW.id
    WHERE pg_catalog.lower(email) = pg_catalog.lower(COALESCE(NEW.email, ''))
      AND profile_id IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_confirmed();

-- ============================================================================
-- 2. HIGH-04: task_submissions RLS & Grading Guard
-- ============================================================================

ALTER TABLE public.task_submissions
  ADD COLUMN IF NOT EXISTS graded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS graded_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "task_submissions_own" ON public.task_submissions;
CREATE POLICY "task_submissions_own" ON public.task_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = public.current_student_id()
    AND status = 'submitted'
    AND score IS NULL
    AND feedback IS NULL
    AND graded_by IS NULL
    AND graded_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.tasks t
      WHERE t.id = task_id
        AND t.allow_submissions = TRUE
    )
  );

DROP POLICY IF EXISTS "task_submissions_update" ON public.task_submissions;
DROP POLICY IF EXISTS "task_submissions_update_admin" ON public.task_submissions;
DROP POLICY IF EXISTS "task_submissions_update_own" ON public.task_submissions;

CREATE POLICY "task_submissions_update_admin" ON public.task_submissions
  FOR UPDATE TO authenticated
  USING (public.has_permission('tasks.manage'))
  WITH CHECK (public.has_permission('tasks.manage'));

CREATE POLICY "task_submissions_update_own" ON public.task_submissions
  FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id())
  WITH CHECK (
    student_id = public.current_student_id()
    AND status = 'submitted'
    AND EXISTS (
      SELECT 1
      FROM public.tasks t
      WHERE t.id = task_id
        AND t.allow_submissions = TRUE
    )
  );

CREATE OR REPLACE FUNCTION public.guard_task_submission_grading()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() = 'service_role'
     OR auth.uid() IS NULL
     OR public.has_permission('tasks.manage') THEN
    RETURN NEW;
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.task_id IS DISTINCT FROM OLD.task_id
     OR NEW.score IS DISTINCT FROM OLD.score
     OR NEW.feedback IS DISTINCT FROM OLD.feedback
     OR NEW.graded_by IS DISTINCT FROM OLD.graded_by
     OR NEW.graded_at IS DISTINCT FROM OLD.graded_at
     OR NEW.status = 'graded'
     OR OLD.status = 'graded' THEN
    RAISE EXCEPTION 'Insufficient privileges to modify grading or protected submission fields'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_task_submission_grading() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_task_submission_grading ON public.task_submissions;
CREATE TRIGGER trg_guard_task_submission_grading
  BEFORE UPDATE ON public.task_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_submission_grading();

-- ============================================================================
-- 3. HIGH-05: department_preferences RLS & Atomic Replacement RPC
-- ============================================================================

DROP POLICY IF EXISTS "dept_prefs_insert_own" ON public.department_preferences;
CREATE POLICY "dept_prefs_insert_own" ON public.department_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('department_selection.manage')
    OR (
      student_id = public.current_student_id()
      AND EXISTS (
        SELECT 1
        FROM public.department_selection_cycles c
        WHERE c.id = cycle_id
          AND c.status = 'open'
          AND c.submission_deadline > pg_catalog.now()
      )
    )
  );

DROP POLICY IF EXISTS "dept_prefs_update_own" ON public.department_preferences;
CREATE POLICY "dept_prefs_update_own" ON public.department_preferences
  FOR UPDATE TO authenticated
  USING (
    public.has_permission('department_selection.manage')
    OR (
      student_id = public.current_student_id()
      AND EXISTS (
        SELECT 1
        FROM public.department_selection_cycles c
        WHERE c.id = cycle_id
          AND c.status = 'open'
          AND c.submission_deadline > pg_catalog.now()
      )
    )
  )
  WITH CHECK (
    public.has_permission('department_selection.manage')
    OR (
      student_id = public.current_student_id()
      AND EXISTS (
        SELECT 1
        FROM public.department_selection_cycles c
        WHERE c.id = cycle_id
          AND c.status = 'open'
          AND c.submission_deadline > pg_catalog.now()
      )
    )
  );

DROP POLICY IF EXISTS "dept_prefs_delete_own" ON public.department_preferences;
CREATE POLICY "dept_prefs_delete_own" ON public.department_preferences
  FOR DELETE TO authenticated
  USING (
    public.has_permission('department_selection.manage')
    OR (
      student_id = public.current_student_id()
      AND EXISTS (
        SELECT 1
        FROM public.department_selection_cycles c
        WHERE c.id = cycle_id
          AND c.status = 'open'
          AND c.submission_deadline > pg_catalog.now()
      )
    )
  );

CREATE OR REPLACE FUNCTION public.replace_department_preferences(
  p_cycle_id UUID,
  p_department_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_student_id UUID;
  v_cycle_status TEXT;
  v_deadline TIMESTAMPTZ;
  v_total_count INTEGER;
  v_distinct_count INTEGER;
  v_active_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_student_id := public.current_student_id();
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Student record not found for current user' USING ERRCODE = '42501';
  END IF;

  IF p_cycle_id IS NULL THEN
    RAISE EXCEPTION 'Department selection cycle is required' USING ERRCODE = '22023';
  END IF;

  v_total_count := COALESCE(pg_catalog.cardinality(p_department_ids), 0);
  IF v_total_count = 0 THEN
    RAISE EXCEPTION 'Select at least one department preference' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.array_position(p_department_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Department selections cannot contain empty values' USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.count(DISTINCT dept_id)::INTEGER
  INTO v_distinct_count
  FROM pg_catalog.unnest(p_department_ids) AS dept_id;

  IF v_distinct_count <> v_total_count THEN
    RAISE EXCEPTION 'Duplicate department selections are not allowed' USING ERRCODE = '22023';
  END IF;

  SELECT c.status, c.submission_deadline
  INTO v_cycle_status, v_deadline
  FROM public.department_selection_cycles c
  WHERE c.id = p_cycle_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department selection cycle not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_cycle_status <> 'open' OR v_deadline <= pg_catalog.now() THEN
    RAISE EXCEPTION 'This department selection cycle is closed or past its deadline'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)::INTEGER
  INTO v_active_count
  FROM public.departments d
  WHERE d.id = ANY(p_department_ids)
    AND d.is_active = TRUE;

  IF v_active_count <> v_total_count THEN
    RAISE EXCEPTION 'One or more selected departments do not exist or are inactive'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.department_preferences
  WHERE cycle_id = p_cycle_id
    AND student_id = v_student_id;

  INSERT INTO public.department_preferences (
    cycle_id,
    student_id,
    department_id,
    preference_rank,
    submitted_at
  )
  SELECT
    p_cycle_id,
    v_student_id,
    u.dept_id,
    u.ord::INTEGER,
    pg_catalog.now()
  FROM pg_catalog.unnest(p_department_ids) WITH ORDINALITY AS u(dept_id, ord);
END;
$$;

REVOKE ALL ON FUNCTION public.replace_department_preferences(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_department_preferences(UUID, UUID[]) TO authenticated;

COMMIT;
