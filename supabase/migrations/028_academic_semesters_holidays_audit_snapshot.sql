-- ============================================================================
-- BatchSphere — 028_academic_semesters_holidays_audit_snapshot.sql
-- Platform Optimization & Academic Management Upgrade (Wave 1):
--   a) Restore explicit service_role schema/table/sequence privileges and
--      harden guard_students_protected_columns() service bypass
--   b) Semesters 1-8 status & seeding, common vs department-specific modules,
--      results status/attempts, and result_import_batches table + RLS
--   c) Sri Lankan public_holidays table, updated_at trigger, and RLS policies
--   d) Audit log historical role & department scope snapshots
--   e) Hot-path performance indexes
-- ============================================================================

BEGIN;

-- ============================================================================
-- a) Restore explicit service_role schema & table privileges + harden guard
-- ============================================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;

-- Preserve all protected-column checks from 018 and 026 while ensuring opaque
-- sb_secret_... service-role sessions bypass cleanly via current_user/session_user.
CREATE OR REPLACE FUNCTION public.guard_students_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin')
     OR session_user IN ('service_role', 'postgres', 'supabase_admin')
     OR auth.role() = 'service_role'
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
-- b) Semesters 1-8 & Common vs Department-Specific Modules Architecture
-- ============================================================================

ALTER TABLE public.semesters
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'active', 'completed', 'archived'));

-- Seed default Academic Year ('2025/2026') ONLY when academic_years is empty,
-- and seed Semesters 1-8 for the current/first academic year ONLY where missing.
DO $$
DECLARE
  v_target_ay_id UUID;
  v_ay_start DATE;
  v_has_current_sem BOOLEAN;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.academic_years) THEN
    INSERT INTO public.academic_years (name, start_date, end_date, is_current)
    VALUES ('2025/2026', DATE '2025-01-01', DATE '2026-12-31', TRUE)
    ON CONFLICT (name) DO NOTHING;
  END IF;

  SELECT ay.id, ay.start_date
  INTO v_target_ay_id, v_ay_start
  FROM public.academic_years ay
  ORDER BY ay.is_current DESC, ay.start_date ASC, ay.created_at ASC
  LIMIT 1;

  IF v_target_ay_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.semesters s WHERE s.is_current = TRUE
    ) INTO v_has_current_sem;

    INSERT INTO public.semesters (
      academic_year_id,
      name,
      semester_number,
      start_date,
      end_date,
      is_current,
      status
    )
    SELECT
      v_target_ay_id,
      'Semester ' || gs.sem_num::TEXT,
      gs.sem_num,
      (COALESCE(v_ay_start, DATE '2025-01-01') + ((gs.sem_num - 1) * INTERVAL '6 months'))::DATE,
      (COALESCE(v_ay_start, DATE '2025-01-01') + (gs.sem_num * INTERVAL '6 months') - INTERVAL '1 day')::DATE,
      CASE WHEN NOT v_has_current_sem AND gs.sem_num = 1 THEN TRUE ELSE FALSE END,
      CASE WHEN NOT v_has_current_sem AND gs.sem_num = 1 THEN 'active' ELSE 'planned' END
    FROM pg_catalog.generate_series(1, 8) AS gs(sem_num)
    ON CONFLICT (academic_year_id, semester_number) DO NOTHING;
  END IF;
END
$$;

ALTER TABLE public.modules
  ADD COLUMN IF NOT EXISTS semester_number INTEGER
    CHECK (semester_number IS NULL OR (semester_number BETWEEN 1 AND 12)),
  ADD COLUMN IF NOT EXISTS module_type TEXT NOT NULL DEFAULT 'core'
    CHECK (module_type IN ('core', 'elective', 'optional', 'non_gpa')),
  ADD COLUMN IF NOT EXISTS is_common BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS counts_toward_gpa BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill semester_number & academic_year_id on existing modules from joined semesters
UPDATE public.modules m
SET semester_number = s.semester_number,
    academic_year_id = COALESCE(m.academic_year_id, s.academic_year_id)
FROM public.semesters s
WHERE m.semester_id = s.id
  AND m.semester_number IS NULL
  AND m.semester_id IS NOT NULL;

-- Backfill is_common = TRUE for Year 1 Semester 1 & 2 batch-wide modules
UPDATE public.modules
SET is_common = TRUE
WHERE department_id IS NULL
  AND COALESCE(semester_number, 1) IN (1, 2)
  AND is_common = FALSE;

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS result_status TEXT NOT NULL DEFAULT 'graded'
    CHECK (result_status IN ('graded', 'incomplete', 'withdrawn', 'absent', 'exempt')),
  ADD COLUMN IF NOT EXISTS attempt_number INTEGER NOT NULL DEFAULT 1
    CHECK (attempt_number >= 1);

CREATE TABLE IF NOT EXISTS public.result_import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
  semester_number INTEGER,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  imported_rows INTEGER NOT NULL DEFAULT 0 CHECK (imported_rows >= 0),
  updated_rows INTEGER NOT NULL DEFAULT 0 CHECK (updated_rows >= 0),
  skipped_rows INTEGER NOT NULL DEFAULT 0 CHECK (skipped_rows >= 0),
  error_rows INTEGER NOT NULL DEFAULT 0 CHECK (error_rows >= 0),
  errors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  imported_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.result_import_batches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.result_import_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.result_import_batches TO authenticated, service_role;
GRANT UPDATE, DELETE ON TABLE public.result_import_batches TO service_role;

DROP POLICY IF EXISTS "result_import_batches_select" ON public.result_import_batches;
CREATE POLICY "result_import_batches_select" ON public.result_import_batches
  FOR SELECT TO authenticated
  USING (
    public.has_permission('results.manage')
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

DROP POLICY IF EXISTS "result_import_batches_insert" ON public.result_import_batches;
CREATE POLICY "result_import_batches_insert" ON public.result_import_batches
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('results.manage')
    AND (
      NOT public.is_department_rep_only()
      OR department_id = public.current_assigned_department_id()
    )
  );

-- ============================================================================
-- c) Sri Lankan Public Holidays Table (Agent 15)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.public_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date DATE NOT NULL,
  year INTEGER NOT NULL,
  name_en TEXT NOT NULL,
  name_si TEXT,
  name_ta TEXT,
  category TEXT NOT NULL DEFAULT 'public'
    CHECK (category IN ('poya', 'public', 'bank', 'mercantile', 'special')),
  is_poya BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'official_sl_gazette',
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (holiday_date, name_en)
);

DROP TRIGGER IF EXISTS trg_public_holidays_updated_at ON public.public_holidays;
CREATE TRIGGER trg_public_holidays_updated_at
  BEFORE UPDATE ON public.public_holidays
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.public_holidays FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.public_holidays TO authenticated, service_role;

DROP POLICY IF EXISTS "public_holidays_select" ON public.public_holidays;
CREATE POLICY "public_holidays_select" ON public.public_holidays
  FOR SELECT TO authenticated
  USING (
    is_enabled = TRUE
    OR public.is_admin_or_rep()
  );

DROP POLICY IF EXISTS "public_holidays_insert" ON public.public_holidays;
CREATE POLICY "public_holidays_insert" ON public.public_holidays
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('events.manage')
    OR public.has_permission('settings.manage')
  );

DROP POLICY IF EXISTS "public_holidays_update" ON public.public_holidays;
CREATE POLICY "public_holidays_update" ON public.public_holidays
  FOR UPDATE TO authenticated
  USING (
    public.has_permission('events.manage')
    OR public.has_permission('settings.manage')
  )
  WITH CHECK (
    public.has_permission('events.manage')
    OR public.has_permission('settings.manage')
  );

DROP POLICY IF EXISTS "public_holidays_delete" ON public.public_holidays;
CREATE POLICY "public_holidays_delete" ON public.public_holidays
  FOR DELETE TO authenticated
  USING (
    public.has_permission('events.manage')
    OR public.has_permission('settings.manage')
  );

-- ============================================================================
-- d) Audit Log Historical Role & Department Scope Snapshot (Agent 19)
-- ============================================================================

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_role_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS department_scope_snapshot TEXT;

-- ============================================================================
-- e) Performance Indexes (Agent 11)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_students_verif_dept_created
  ON public.students (verification_status, department_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_modules_sem_dept_archived
  ON public.modules (semester_number, department_id, is_archived);

CREATE INDEX IF NOT EXISTS idx_results_student_sem_pub
  ON public.results (student_id, semester_id, is_published);

CREATE INDEX IF NOT EXISTS idx_public_holidays_enabled_date
  ON public.public_holidays (holiday_date)
  WHERE is_enabled = TRUE;

CREATE INDEX IF NOT EXISTS idx_public_holidays_year_date
  ON public.public_holidays (year, holiday_date);

CREATE INDEX IF NOT EXISTS idx_result_import_batches_created
  ON public.result_import_batches (created_at DESC);

COMMIT;
