-- ============================================================================
-- BatchSphere — 026_student_auth_and_flexible_fields.sql
-- Wave 1 Foundation:
--   a) Extended public.students columns, nullable email, partial unique
--      indexes, pg_trgm search_text + trigger + backfill, hardened guard trigger
--   b) public.student_sessions (server-only DB-backed student sessions)
--   c) public.student_custom_field_definitions (configurable fields + RLS)
--   d) public.student_import_mappings & student_import_batches extensions
--   e) Super Admin role display name update ('batch_owner' -> 'Super Admin')
--   f) Extended public.audit_logs columns & indexes
--   g) Portal visibility_status & target_department_id + updated SELECT RLS
-- ============================================================================

BEGIN;

-- ============================================================================
-- a) Extended public.students architecture (backward-compatible)
-- ============================================================================

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS student_id TEXT,
  ADD COLUMN IF NOT EXISTS name_with_initials TEXT,
  ADD COLUMN IF NOT EXISTS good_name TEXT,
  ADD COLUMN IF NOT EXISTS nic_normalized TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS gender TEXT,
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS school TEXT,
  ADD COLUMN IF NOT EXISTS z_score NUMERIC(6,4),
  ADD COLUMN IF NOT EXISTS whatsapp TEXT,
  ADD COLUMN IF NOT EXISTS guardian_name TEXT,
  ADD COLUMN IF NOT EXISTS guardian_phone TEXT,
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS search_text TEXT NOT NULL DEFAULT '';

-- Allow flexible CSV imports where email is omitted; UNIQUE constraint still
-- enforces uniqueness across all non-null emails.
ALTER TABLE public.students
  ALTER COLUMN email DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id_unique
  ON public.students (pg_catalog.upper(student_id))
  WHERE student_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_nic_normalized_unique
  ON public.students (nic_normalized)
  WHERE nic_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_students_search_text_trgm
  ON public.students USING gin (search_text gin_trgm_ops);

CREATE OR REPLACE FUNCTION public.sync_student_search_text()
RETURNS TRIGGER
LANGUAGE plpgsql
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

DROP TRIGGER IF EXISTS trg_sync_student_search_text ON public.students;
CREATE TRIGGER trg_sync_student_search_text
  BEFORE INSERT OR UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_student_search_text();

-- Backfill search_text for existing rows cleanly via the trigger
UPDATE public.students
SET search_text = search_text
WHERE search_text = '';

-- Preserve all protected-column checks from 018 and add student_id,
-- nic_normalized, date_of_birth, and custom_fields.
CREATE OR REPLACE FUNCTION public.guard_students_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() = 'service_role'
     OR auth.uid() IS NULL
     OR public.has_permission('students.edit')
     OR public.has_permission('students.verify') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.registration_number IS DISTINCT FROM OLD.registration_number
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.index_number IS DISTINCT FROM OLD.index_number
     OR NEW.full_name IS DISTINCT FROM OLD.full_name
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.nic_normalized IS DISTINCT FROM OLD.nic_normalized
     OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.metadata IS DISTINCT FROM OLD.metadata
     OR NEW.custom_fields IS DISTINCT FROM OLD.custom_fields
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Insufficient privileges to modify protected student fields'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_students_protected_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_students_protected_columns ON public.students;
CREATE TRIGGER trg_guard_students_protected_columns
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_students_protected_columns();

-- ============================================================================
-- b) public.student_sessions (server-only DB-backed sessions)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_student_sessions_student_active
  ON public.student_sessions (student_id, revoked_at, expires_at);

ALTER TABLE public.student_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.student_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_sessions TO service_role;

-- ============================================================================
-- c) public.student_custom_field_definitions
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_custom_field_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,48}$'),
  label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text'
    CHECK (field_type IN ('text', 'number', 'date', 'boolean', 'select')),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_searchable BOOLEAN NOT NULL DEFAULT TRUE,
  is_visible_to_student BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_student_custom_field_defs_sort
  ON public.student_custom_field_definitions (sort_order ASC, created_at ASC);

DROP TRIGGER IF EXISTS trg_student_custom_field_definitions_updated_at
  ON public.student_custom_field_definitions;
CREATE TRIGGER trg_student_custom_field_definitions_updated_at
  BEFORE UPDATE ON public.student_custom_field_definitions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.student_custom_field_definitions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.student_custom_field_definitions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_custom_field_definitions TO authenticated, service_role;

DROP POLICY IF EXISTS "student_custom_field_defs_select" ON public.student_custom_field_definitions;
CREATE POLICY "student_custom_field_defs_select" ON public.student_custom_field_definitions
  FOR SELECT TO authenticated
  USING (
    public.has_permission('students.view')
    OR public.has_permission('students.edit')
    OR public.has_permission('students.import_export')
    OR public.is_admin_or_rep()
  );

DROP POLICY IF EXISTS "student_custom_field_defs_manage" ON public.student_custom_field_definitions;
CREATE POLICY "student_custom_field_defs_manage" ON public.student_custom_field_definitions
  FOR ALL TO authenticated
  USING (
    public.has_permission('students.edit')
    OR public.has_permission('students.import_export')
  )
  WITH CHECK (
    public.has_permission('students.edit')
    OR public.has_permission('students.import_export')
  );

-- ============================================================================
-- d) public.student_import_mappings & student_import_batches extensions
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_import_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  mapping_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

DROP TRIGGER IF EXISTS trg_student_import_mappings_updated_at ON public.student_import_mappings;
CREATE TRIGGER trg_student_import_mappings_updated_at
  BEFORE UPDATE ON public.student_import_mappings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.student_import_mappings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.student_import_mappings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_import_mappings TO authenticated, service_role;

DROP POLICY IF EXISTS "student_import_mappings_manage" ON public.student_import_mappings;
CREATE POLICY "student_import_mappings_manage" ON public.student_import_mappings
  FOR ALL TO authenticated
  USING (public.has_permission('students.import_export'))
  WITH CHECK (public.has_permission('students.import_export'));

ALTER TABLE public.student_import_batches
  ADD COLUMN IF NOT EXISTS updated_rows INTEGER NOT NULL DEFAULT 0 CHECK (updated_rows >= 0),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'rolled_back', 'failed')),
  ADD COLUMN IF NOT EXISTS mapping_name TEXT;

-- ============================================================================
-- e) Super Admin role display name (preserves slug = 'batch_owner')
-- ============================================================================

UPDATE public.roles
SET name = 'Super Admin'
WHERE slug = 'batch_owner'
  AND name <> 'Super Admin';

-- ============================================================================
-- f) Extended public.audit_logs
-- ============================================================================

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_type TEXT NOT NULL DEFAULT 'admin'
    CHECK (actor_type IN ('admin', 'student', 'system')),
  ADD COLUMN IF NOT EXISTS student_actor_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'success'
    CHECK (status IN ('success', 'failure', 'denied')),
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_category_created
  ON public.audit_logs (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_status_created
  ON public.audit_logs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_type_created
  ON public.audit_logs (actor_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_student_actor_created
  ON public.audit_logs (student_actor_id, created_at DESC)
  WHERE student_actor_id IS NOT NULL;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;
GRANT INSERT ON TABLE public.audit_logs TO service_role;

-- ============================================================================
-- g) Portal module visibility & department targeting on content tables
-- ============================================================================

ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS visibility_status TEXT NOT NULL DEFAULT 'published'
    CHECK (visibility_status IN ('draft', 'published', 'hidden', 'archived'));

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS visibility_status TEXT NOT NULL DEFAULT 'published'
    CHECK (visibility_status IN ('draft', 'published', 'hidden', 'archived')),
  ADD COLUMN IF NOT EXISTS target_department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS visibility_status TEXT NOT NULL DEFAULT 'published'
    CHECK (visibility_status IN ('draft', 'published', 'hidden', 'archived')),
  ADD COLUMN IF NOT EXISTS target_department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

ALTER TABLE public.surveys
  ADD COLUMN IF NOT EXISTS target_department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_announcements_visibility_pub
  ON public.announcements (visibility_status, is_pinned DESC, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_visibility_start
  ON public.events (visibility_status, start_time ASC);

CREATE INDEX IF NOT EXISTS idx_events_target_dept
  ON public.events (target_department_id)
  WHERE target_department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_visibility_due
  ON public.tasks (visibility_status, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_tasks_target_dept
  ON public.tasks (target_department_id)
  WHERE target_department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_surveys_target_dept
  ON public.surveys (target_department_id)
  WHERE target_department_id IS NOT NULL;

DROP POLICY IF EXISTS "announcements_select" ON public.announcements;
CREATE POLICY "announcements_select" ON public.announcements
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('announcements.manage')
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

DROP POLICY IF EXISTS "events_select" ON public.events;
CREATE POLICY "events_select" ON public.events
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('events.manage')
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

DROP POLICY IF EXISTS "tasks_select" ON public.tasks;
CREATE POLICY "tasks_select" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('tasks.manage')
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

DROP POLICY IF EXISTS "surveys_select" ON public.surveys;
CREATE POLICY "surveys_select" ON public.surveys
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('surveys.manage')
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

COMMIT;
