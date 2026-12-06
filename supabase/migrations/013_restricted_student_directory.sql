-- ============================================================================
-- BatchSphere — 013_restricted_student_directory.sql
-- Restrict direct SELECT on public.students to own row or students.view,
-- expose safe directory fields via a SECURITY DEFINER RPC honoring
-- privacy_policy, and route non-privileged global_search through the RPC.
-- ============================================================================

BEGIN;

-- 1. Restrict direct SELECT on public.students (removes broad OR status = 'active')
DROP POLICY IF EXISTS "students_select_directory" ON public.students;
CREATE POLICY "students_select_directory" ON public.students FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.has_permission('students.view')
  );

-- 2. Safe, privacy-aware Student Directory RPC
CREATE OR REPLACE FUNCTION public.get_student_directory(
  search_query TEXT DEFAULT NULL,
  max_rows INT DEFAULT 100
)
RETURNS TABLE (
  id UUID,
  registration_number TEXT,
  full_name TEXT,
  email TEXT,
  phone TEXT,
  department_code TEXT,
  department_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  policy_json JSONB;
  v_visibility TEXT := 'active_only';
  v_show_email BOOLEAN := TRUE;
  v_show_phone BOOLEAN := FALSE;
  v_q TEXT := pg_catalog.left(pg_catalog.btrim(COALESCE(search_query, '')), 100);
  v_pattern TEXT;
  v_limit INT := pg_catalog.greatest(1, pg_catalog.least(COALESCE(max_rows, 100), 100));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT s.value
  INTO policy_json
  FROM public.system_settings s
  WHERE s.key = 'privacy_policy'
  LIMIT 1;

  IF policy_json IS NOT NULL AND pg_catalog.jsonb_typeof(policy_json) = 'object' THEN
    IF policy_json->>'directory_visibility' IN ('active_only', 'verified_only', 'hidden') THEN
      v_visibility := policy_json->>'directory_visibility';
    END IF;

    IF pg_catalog.jsonb_typeof(policy_json->'show_email_in_directory') = 'boolean' THEN
      v_show_email := (policy_json->>'show_email_in_directory')::BOOLEAN;
    END IF;

    IF pg_catalog.jsonb_typeof(policy_json->'show_phone_in_directory') = 'boolean' THEN
      v_show_phone := (policy_json->>'show_phone_in_directory')::BOOLEAN;
    END IF;
  END IF;

  IF v_visibility = 'hidden' THEN
    RETURN;
  END IF;

  IF v_q <> '' THEN
    v_pattern := '%' || pg_catalog.replace(
      pg_catalog.replace(
        pg_catalog.replace(v_q, '\', '\\'),
        '%', '\%'
      ),
      '_', '\_'
    ) || '%';
  END IF;

  RETURN QUERY
  SELECT
    st.id,
    st.registration_number,
    st.full_name,
    CASE WHEN v_show_email THEN st.email ELSE NULL::TEXT END AS email,
    CASE WHEN v_show_phone THEN st.phone ELSE NULL::TEXT END AS phone,
    d.code AS department_code,
    d.name AS department_name
  FROM public.students st
  LEFT JOIN public.departments d ON d.id = st.department_id
  WHERE (
    (v_visibility = 'verified_only' AND st.status = 'active' AND st.verification_status = 'verified')
    OR (v_visibility = 'active_only' AND st.status = 'active')
  )
  AND (
    v_q = ''
    OR st.full_name ILIKE v_pattern ESCAPE '\'
    OR st.registration_number ILIKE v_pattern ESCAPE '\'
    OR (v_show_email AND st.email ILIKE v_pattern ESCAPE '\')
  )
  ORDER BY st.registration_number ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_student_directory(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_directory(TEXT, INT) TO authenticated;

-- 3. Update global_search so non-privileged users search via get_student_directory
CREATE OR REPLACE FUNCTION public.global_search(
  search_query TEXT,
  max_results INT DEFAULT 25
)
RETURNS TABLE (
  entity_type TEXT,
  entity_id UUID,
  title TEXT,
  subtitle TEXT,
  badge TEXT,
  url_path TEXT,
  rank_score REAL
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  q TEXT := trim(COALESCE(search_query, ''));
  is_rep BOOLEAN := public.is_admin_or_rep();
  can_view_students BOOLEAN := public.has_permission('students.view');
  prefix TEXT := CASE WHEN public.is_admin_or_rep() THEN '/admin' ELSE '/portal' END;
BEGIN
  IF length(q) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH combined AS (
    -- Authorized reps/admins with students.view search public.students directly
    SELECT
      'student'::TEXT AS entity_type,
      s.id AS entity_id,
      s.full_name AS title,
      s.registration_number || ' · ' || s.email AS subtitle,
      s.status AS badge,
      CASE WHEN is_rep THEN '/admin/students/' || s.id::TEXT ELSE '/portal/directory?q=' || s.registration_number END AS url_path,
      (CASE
        WHEN lower(s.registration_number) = lower(q) THEN 10.0
        WHEN lower(s.email) = lower(q) THEN 9.5
        WHEN s.registration_number ILIKE q || '%' THEN 5.0
        ELSE similarity(s.full_name, q) * 2.0 + similarity(s.registration_number, q) * 2.0
      END)::REAL AS rank_score
    FROM public.students s
    WHERE can_view_students
      AND (
        s.full_name ILIKE '%' || q || '%'
        OR s.registration_number ILIKE '%' || q || '%'
        OR s.email ILIKE '%' || q || '%'
      )

    UNION ALL

    -- Ordinary students search through the privacy-aware restricted directory RPC
    SELECT
      'student'::TEXT AS entity_type,
      d.id AS entity_id,
      d.full_name AS title,
      CASE
        WHEN d.email IS NOT NULL THEN d.registration_number || ' · ' || d.email
        ELSE d.registration_number
      END AS subtitle,
      'active'::TEXT AS badge,
      '/portal/directory?q=' || d.registration_number AS url_path,
      (CASE
        WHEN lower(d.registration_number) = lower(q) THEN 10.0
        WHEN d.email IS NOT NULL AND lower(d.email) = lower(q) THEN 9.5
        WHEN d.registration_number ILIKE q || '%' THEN 5.0
        ELSE similarity(d.full_name, q) * 2.0 + similarity(d.registration_number, q) * 2.0
      END)::REAL AS rank_score
    FROM public.get_student_directory(q, 25) d
    WHERE NOT can_view_students

    UNION ALL

    -- Modules
    SELECT
      'module'::TEXT,
      m.id,
      m.code || ' — ' || m.title,
      m.credits::TEXT || ' Credits',
      CASE WHEN m.is_core THEN 'Core' ELSE 'Elective' END,
      prefix || '/academics',
      (CASE WHEN lower(m.code) = lower(q) THEN 9.0 ELSE similarity(m.title, q) + similarity(m.code, q) END)::REAL
    FROM public.modules m
    WHERE m.code ILIKE '%' || q || '%' OR m.title ILIKE '%' || q || '%'

    UNION ALL

    -- Announcements
    SELECT
      'announcement'::TEXT,
      a.id,
      a.title,
      left(a.content, 80),
      a.priority,
      prefix || '/announcements',
      (similarity(a.title, q) * 1.5)::REAL
    FROM public.announcements a
    WHERE a.title ILIKE '%' || q || '%' OR a.content ILIKE '%' || q || '%'

    UNION ALL

    -- Events
    SELECT
      'event'::TEXT,
      e.id,
      e.title,
      COALESCE(e.location, 'Online') || ' · ' || to_char(e.start_time, 'Mon DD, YYYY'),
      e.status,
      prefix || '/events',
      (similarity(e.title, q) * 1.4)::REAL
    FROM public.events e
    WHERE e.title ILIKE '%' || q || '%' OR e.description ILIKE '%' || q || '%'

    UNION ALL

    -- Tasks
    SELECT
      'task'::TEXT,
      t.id,
      t.title,
      COALESCE('Due ' || to_char(t.due_date, 'Mon DD, YYYY'), 'No due date'),
      t.priority,
      prefix || '/tasks',
      (similarity(t.title, q) * 1.4)::REAL
    FROM public.tasks t
    WHERE t.title ILIKE '%' || q || '%' OR t.description ILIKE '%' || q || '%'

    UNION ALL

    -- Documents
    SELECT
      'document'::TEXT,
      doc.id,
      doc.title,
      doc.file_name || ' (' || doc.category || ')',
      doc.visibility,
      prefix || '/documents',
      (similarity(doc.title, q) * 1.3)::REAL
    FROM public.documents doc
    WHERE doc.title ILIKE '%' || q || '%' OR doc.file_name ILIKE '%' || q || '%'
  )
  SELECT * FROM combined
  ORDER BY rank_score DESC, title ASC
  LIMIT GREATEST(1, LEAST(max_results, 50));
END;
$$;

REVOKE ALL ON FUNCTION public.global_search(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.global_search(TEXT, INT) TO authenticated;

COMMIT;
