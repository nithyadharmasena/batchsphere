-- ============================================================================
-- BatchSphere — 021_atomic_allocation_rpcs.sql
-- CRIT-04: Transactional RPCs for department allocation simulation, approval,
-- and publishing with row-level cycle locking and set-based bulk updates.
-- ============================================================================

BEGIN;

-- 1. Preserve CRIT-01 protected student column guard while permitting
--    publish_department_allocation_cycle (under department_selection.manage)
--    to update ONLY students.department_id during atomic publication.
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

  IF pg_catalog.current_setting('batchsphere.allocation_publish', true) = 'true'
     AND public.has_permission('department_selection.manage') THEN
    IF NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.profile_id IS NOT DISTINCT FROM OLD.profile_id
       AND NEW.registration_number IS NOT DISTINCT FROM OLD.registration_number
       AND NEW.index_number IS NOT DISTINCT FROM OLD.index_number
       AND NEW.full_name IS NOT DISTINCT FROM OLD.full_name
       AND NEW.email IS NOT DISTINCT FROM OLD.email
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.verification_status IS NOT DISTINCT FROM OLD.verification_status
       AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
       AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
       AND NEW.rejection_reason IS NOT DISTINCT FROM OLD.rejection_reason
       AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;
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

-- 2. Atomically persist draft simulation allocations and update cycle state
CREATE OR REPLACE FUNCTION public.save_department_allocation_simulation(
  p_cycle_id UUID,
  p_allocations JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cycle public.department_selection_cycles%ROWTYPE;
  v_allocations JSONB := COALESCE(p_allocations, '[]'::JSONB);
  v_inserted_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission('department_selection.manage') THEN
    RAISE EXCEPTION 'Forbidden: missing department_selection.manage permission'
      USING ERRCODE = '42501';
  END IF;

  IF p_cycle_id IS NULL THEN
    RAISE EXCEPTION 'Department selection cycle ID is required'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(v_allocations) <> 'array' THEN
    RAISE EXCEPTION 'Allocations payload must be a JSON array'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_cycle
  FROM public.department_selection_cycles
  WHERE id = p_cycle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department selection cycle % not found', p_cycle_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_cycle.status = 'published' THEN
    RAISE EXCEPTION 'Cannot simulate a department selection cycle that is already published'
      USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.department_allocations
  WHERE cycle_id = p_cycle_id;

  IF pg_catalog.jsonb_array_length(v_allocations) > 0 THEN
    INSERT INTO public.department_allocations (
      cycle_id,
      student_id,
      department_id,
      gpa_at_allocation,
      preference_matched,
      status
    )
    SELECT
      p_cycle_id,
      x.student_id,
      x.department_id,
      COALESCE(x.gpa_at_allocation, 0),
      x.preference_matched,
      'draft'
    FROM pg_catalog.jsonb_to_recordset(v_allocations) AS x(
      student_id UUID,
      department_id UUID,
      gpa_at_allocation NUMERIC(4,3),
      preference_matched INTEGER
    );

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
  END IF;

  UPDATE public.department_selection_cycles
  SET
    status = 'simulated',
    approved_by = NULL,
    approved_at = NULL
  WHERE id = p_cycle_id;

  RETURN pg_catalog.jsonb_build_object(
    'cycle_id', p_cycle_id,
    'status', 'simulated',
    'allocated_count', v_inserted_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_department_allocation_simulation(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_department_allocation_simulation(UUID, JSONB) TO authenticated;

-- 3. Atomically approve simulated draft allocations for publishing
CREATE OR REPLACE FUNCTION public.approve_department_allocation_cycle(
  p_cycle_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cycle public.department_selection_cycles%ROWTYPE;
  v_allocation_count INTEGER := 0;
  v_approved_at TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission('department_selection.manage') THEN
    RAISE EXCEPTION 'Forbidden: missing department_selection.manage permission'
      USING ERRCODE = '42501';
  END IF;

  IF p_cycle_id IS NULL THEN
    RAISE EXCEPTION 'Department selection cycle ID is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_cycle
  FROM public.department_selection_cycles
  WHERE id = p_cycle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department selection cycle % not found', p_cycle_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_cycle.status = 'published' THEN
    RAISE EXCEPTION 'Department selection cycle is already published'
      USING ERRCODE = '55000';
  END IF;

  IF v_cycle.status NOT IN ('simulated', 'pending_approval') THEN
    RAISE EXCEPTION 'Department selection cycle must be simulated before approval'
      USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.count(*)::INTEGER
  INTO v_allocation_count
  FROM public.department_allocations
  WHERE cycle_id = p_cycle_id
    AND status IN ('draft', 'approved');

  IF v_allocation_count = 0 THEN
    RAISE EXCEPTION 'No draft allocations exist for this cycle'
      USING ERRCODE = '55000';
  END IF;

  UPDATE public.department_allocations
  SET status = 'approved'
  WHERE cycle_id = p_cycle_id;

  UPDATE public.department_selection_cycles
  SET
    status = 'pending_approval',
    approved_by = auth.uid(),
    approved_at = v_approved_at
  WHERE id = p_cycle_id;

  RETURN pg_catalog.jsonb_build_object(
    'cycle_id', p_cycle_id,
    'status', 'pending_approval',
    'approved_count', v_allocation_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_department_allocation_cycle(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_department_allocation_cycle(UUID) TO authenticated;

-- 4. Atomically publish approved allocations and bulk-assign students.department_id
CREATE OR REPLACE FUNCTION public.publish_department_allocation_cycle(
  p_cycle_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cycle public.department_selection_cycles%ROWTYPE;
  v_published_at TIMESTAMPTZ := pg_catalog.now();
  v_updated_students INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission('department_selection.manage') THEN
    RAISE EXCEPTION 'Forbidden: missing department_selection.manage permission'
      USING ERRCODE = '42501';
  END IF;

  IF p_cycle_id IS NULL THEN
    RAISE EXCEPTION 'Department selection cycle ID is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_cycle
  FROM public.department_selection_cycles
  WHERE id = p_cycle_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department selection cycle % not found', p_cycle_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_cycle.status = 'published' THEN
    RAISE EXCEPTION 'Department selection cycle is already published'
      USING ERRCODE = '55000';
  END IF;

  IF v_cycle.approved_at IS NULL OR v_cycle.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Allocations must be approved before publishing'
      USING ERRCODE = '55000';
  END IF;

  UPDATE public.department_allocations
  SET status = 'published'
  WHERE cycle_id = p_cycle_id;

  PERFORM pg_catalog.set_config('batchsphere.allocation_publish', 'true', true);

  UPDATE public.students s
  SET department_id = da.department_id
  FROM public.department_allocations da
  WHERE da.cycle_id = p_cycle_id
    AND da.department_id IS NOT NULL
    AND s.id = da.student_id;

  GET DIAGNOSTICS v_updated_students = ROW_COUNT;

  PERFORM pg_catalog.set_config('batchsphere.allocation_publish', 'false', true);

  UPDATE public.department_selection_cycles
  SET
    status = 'published',
    published_at = v_published_at
  WHERE id = p_cycle_id;

  RETURN pg_catalog.jsonb_build_object(
    'cycle_id', p_cycle_id,
    'status', 'published',
    'updated_students', v_updated_students
  );
END;
$$;

REVOKE ALL ON FUNCTION public.publish_department_allocation_cycle(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_department_allocation_cycle(UUID) TO authenticated;

COMMIT;
