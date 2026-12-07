-- ============================================================================
-- BatchSphere — 018_harden_students_rls.sql
-- CRIT-01: Harden public.students INSERT/UPDATE RLS policies by removing
-- self-insert/self-update (profile_id = auth.uid()) bypasses, and add a
-- defense-in-depth BEFORE UPDATE trigger guarding protected student columns.
-- ============================================================================

BEGIN;

-- 1. Harden INSERT policy: only users with students.create or students.import_export
--    may insert directly via authenticated client. Self-registration flows use
--    service_role via /api/auth/register.
DROP POLICY IF EXISTS "students_insert_admin" ON public.students;
CREATE POLICY "students_insert_admin" ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('students.create')
    OR public.has_permission('students.import_export')
  );

-- 2. Harden UPDATE policy: require students.edit or students.verify on direct
--    authenticated client updates (no student self-update UI flow exists).
DROP POLICY IF EXISTS "students_update_own_or_admin" ON public.students;
CREATE POLICY "students_update_own_or_admin" ON public.students
  FOR UPDATE TO authenticated
  USING (
    public.has_permission('students.edit')
    OR public.has_permission('students.verify')
  )
  WITH CHECK (
    public.has_permission('students.edit')
    OR public.has_permission('students.verify')
  );

-- 3. Defense-in-depth BEFORE UPDATE trigger protecting sensitive student fields
CREATE OR REPLACE FUNCTION public.guard_students_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Allow trusted server/trigger contexts (service_role, handle_new_user() where
  -- auth.uid() IS NULL, /api/auth/register, /api/admin/verification/[studentId])
  -- and authorized staff with students.edit or students.verify.
  IF auth.role() = 'service_role'
     OR auth.uid() IS NULL
     OR public.has_permission('students.edit')
     OR public.has_permission('students.verify') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.registration_number IS DISTINCT FROM OLD.registration_number
     OR NEW.index_number IS DISTINCT FROM OLD.index_number
     OR NEW.full_name IS DISTINCT FROM OLD.full_name
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.metadata IS DISTINCT FROM OLD.metadata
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

COMMIT;
