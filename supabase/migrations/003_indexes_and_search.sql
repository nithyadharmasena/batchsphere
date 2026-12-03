-- ============================================================================
-- BatchSphere — 003_indexes_and_search.sql
-- Optimized PostgreSQL indexes, pg_trgm search indexes, and RLS-safe global search RPC
-- ============================================================================

-- Standard B-Tree indexes for foreign keys and frequent filters
CREATE INDEX IF NOT EXISTS idx_students_reg_no ON public.students (registration_number);
CREATE INDEX IF NOT EXISTS idx_students_email ON public.students (email);
CREATE INDEX IF NOT EXISTS idx_students_status ON public.students (status, verification_status);
CREATE INDEX IF NOT EXISTS idx_students_dept ON public.students (department_id);
CREATE INDEX IF NOT EXISTS idx_results_student_pub ON public.results (student_id, is_published);
CREATE INDEX IF NOT EXISTS idx_results_semester ON public.results (semester_id);
CREATE INDEX IF NOT EXISTS idx_enrolments_student ON public.enrolments (student_id, semester_id);
CREATE INDEX IF NOT EXISTS idx_announcements_pub ON public.announcements (is_pinned DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_start ON public.events (start_time ASC, status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON public.tasks (due_date ASC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications (recipient_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_status ON public.student_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);

-- Trigram GIN indexes for fast partial & fuzzy search
CREATE INDEX IF NOT EXISTS idx_students_name_trgm ON public.students USING gin (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_students_reg_trgm ON public.students USING gin (registration_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_students_email_trgm ON public.students USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_modules_title_trgm ON public.modules USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_modules_code_trgm ON public.modules USING gin (code gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_announcements_title_trgm ON public.announcements USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_events_title_trgm ON public.events USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_tasks_title_trgm ON public.tasks USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_documents_title_trgm ON public.documents USING gin (title gin_trgm_ops);

-- RLS-respecting Global Search RPC (SECURITY INVOKER ensures all RLS policies apply!)
CREATE OR REPLACE FUNCTION public.global_search(search_query TEXT, max_results INTEGER DEFAULT 25)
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
  prefix TEXT := CASE WHEN public.is_admin_or_rep() THEN '/admin' ELSE '/portal' END;
BEGIN
  IF length(q) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH combined AS (
    -- Students (ranked higher on exact registration_number match)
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
    WHERE s.full_name ILIKE '%' || q || '%'
       OR s.registration_number ILIKE '%' || q || '%'
       OR s.email ILIKE '%' || q || '%'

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
      d.id,
      d.title,
      d.file_name || ' (' || d.category || ')',
      d.visibility,
      prefix || '/documents',
      (similarity(d.title, q) * 1.3)::REAL
    FROM public.documents d
    WHERE d.title ILIKE '%' || q || '%' OR d.file_name ILIKE '%' || q || '%'
  )
  SELECT * FROM combined
  ORDER BY rank_score DESC, title ASC
  LIMIT GREATEST(1, LEAST(max_results, 50));
END;
$$;
