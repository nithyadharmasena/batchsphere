BEGIN;

-- Block department representatives from creating allocations outside their assignment.
CREATE OR REPLACE FUNCTION public.guard_department_allocation_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assigned_department UUID;
BEGIN
  IF public.is_department_rep_only() THEN
    v_assigned_department := public.current_assigned_department_id();
    IF v_assigned_department IS NULL THEN
      RAISE EXCEPTION 'Department Representative account has no department assignment'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.department_id IS DISTINCT FROM v_assigned_department THEN
      RAISE EXCEPTION 'Department Representatives cannot allocate to another department'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_department_allocation_scope() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_department_allocation_scope ON public.department_allocations;
CREATE TRIGGER trg_guard_department_allocation_scope
  BEFORE INSERT OR UPDATE OF department_id ON public.department_allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_department_allocation_scope();

-- Preserve the atomic allocation publish exception while also enforcing department scope.
CREATE OR REPLACE FUNCTION public.guard_students_protected_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assigned_department UUID;
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin')
     OR session_user IN ('service_role', 'postgres', 'supabase_admin')
     OR auth.role() = 'service_role'
     OR auth.uid() IS NULL
     OR public.has_permission('students.edit')
     OR public.has_permission('students.verify') THEN
    IF public.is_department_rep_only() AND NEW.department_id IS DISTINCT FROM OLD.department_id THEN
      v_assigned_department := public.current_assigned_department_id();
      IF v_assigned_department IS NULL OR NEW.department_id IS DISTINCT FROM v_assigned_department THEN
        RAISE EXCEPTION 'Department Representatives cannot assign students to another department'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF pg_catalog.current_setting('batchsphere.allocation_publish', true) = 'true'
     AND public.has_permission('department_selection.manage') THEN
    IF public.is_department_rep_only() THEN
      v_assigned_department := public.current_assigned_department_id();
      IF v_assigned_department IS NULL OR NEW.department_id IS DISTINCT FROM v_assigned_department THEN
        RAISE EXCEPTION 'Department Representatives cannot publish allocations outside their department'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.profile_id IS NOT DISTINCT FROM OLD.profile_id
       AND NEW.registration_number IS NOT DISTINCT FROM OLD.registration_number
       AND NEW.student_id IS NOT DISTINCT FROM OLD.student_id
       AND NEW.index_number IS NOT DISTINCT FROM OLD.index_number
       AND NEW.full_name IS NOT DISTINCT FROM OLD.full_name
       AND NEW.email IS NOT DISTINCT FROM OLD.email
       AND NEW.nic_normalized IS NOT DISTINCT FROM OLD.nic_normalized
       AND NEW.date_of_birth IS NOT DISTINCT FROM OLD.date_of_birth
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.verification_status IS NOT DISTINCT FROM OLD.verification_status
       AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
       AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at
       AND NEW.rejection_reason IS NOT DISTINCT FROM OLD.rejection_reason
       AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
       AND NEW.custom_fields IS NOT DISTINCT FROM OLD.custom_fields
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;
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

-- Enforce department and choice-option boundaries inside the survey RPC.
CREATE OR REPLACE FUNCTION public.submit_survey_responses(
  p_survey_id UUID,
  p_answers JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_survey public.surveys%ROWTYPE;
  v_inserted_submission_id UUID;
  v_is_update BOOLEAN := FALSE;
  v_item JSONB;
  v_answer JSONB;
  v_question_id UUID;
  v_question public.survey_questions%ROWTYPE;
  v_rating NUMERIC;
  v_student_department UUID;
  v_submitted_question_ids UUID[] := ARRAY[]::UUID[];
  v_missing_required INT := 0;
  v_saved_count INT := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_survey_id IS NULL
     OR p_answers IS NULL
     OR pg_catalog.jsonb_typeof(p_answers) <> 'array'
     OR pg_catalog.jsonb_array_length(p_answers) = 0 THEN
    RAISE EXCEPTION 'A non-empty answers array is required' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_survey
  FROM public.surveys s
  WHERE s.id = p_survey_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_survey.status <> 'active'
     OR (v_survey.closes_at IS NOT NULL AND v_survey.closes_at <= pg_catalog.now()) THEN
    RAISE EXCEPTION 'This survey is closed or no longer accepting responses'
      USING ERRCODE = '42501';
  END IF;

  IF v_survey.target_department_id IS NOT NULL AND NOT public.is_admin_or_rep() THEN
    SELECT department_id
    INTO v_student_department
    FROM public.students
    WHERE profile_id = v_user_id
    LIMIT 1;

    IF v_student_department IS DISTINCT FROM v_survey.target_department_id THEN
      RAISE EXCEPTION 'You do not have access to this survey'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.survey_submissions (survey_id, respondent_id)
  VALUES (p_survey_id, v_user_id)
  ON CONFLICT (survey_id, respondent_id) DO NOTHING
  RETURNING id INTO v_inserted_submission_id;

  IF v_inserted_submission_id IS NULL THEN
    IF v_survey.is_anonymous = TRUE
       OR v_survey.allow_response_editing = FALSE
       OR NOT public.has_any_role(v_survey.editable_by_roles) THEN
      RAISE EXCEPTION 'Response already submitted and editing is not permitted'
        USING ERRCODE = '42501';
    END IF;
    v_is_update := TRUE;
  END IF;

  FOR v_item IN
    SELECT elem FROM pg_catalog.jsonb_array_elements(p_answers) AS elem
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each answer entry must be a JSON object' USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_question_id := (v_item ->> 'question_id')::UUID;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Invalid question_id in answers payload' USING ERRCODE = '22023';
    END;
    IF v_question_id IS NULL THEN
      RAISE EXCEPTION 'Missing question_id in answers payload' USING ERRCODE = '22023';
    END IF;
    IF v_question_id = ANY(v_submitted_question_ids) THEN
      RAISE EXCEPTION 'Duplicate answer for question %', v_question_id USING ERRCODE = '22023';
    END IF;

    v_answer := v_item -> 'answer';
    IF v_answer IS NULL OR pg_catalog.jsonb_typeof(v_answer) = 'null' THEN
      RAISE EXCEPTION 'Answer cannot be null for question %', v_question_id USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO v_question
    FROM public.survey_questions q
    WHERE q.id = v_question_id
      AND q.survey_id = p_survey_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Question % does not belong to survey %', v_question_id, p_survey_id
        USING ERRCODE = '22023';
    END IF;

    IF v_question.question_type = 'single_choice' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'string'
         OR pg_catalog.btrim(v_answer #>> '{}') = ''
         OR NOT v_question.options @> pg_catalog.jsonb_build_array(v_answer #>> '{}') THEN
        RAISE EXCEPTION 'Answer must be one of the configured choices'
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_question.question_type = 'multiple_choice' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'array'
         OR pg_catalog.jsonb_array_length(v_answer) = 0
         OR EXISTS (
            SELECT 1
            FROM pg_catalog.jsonb_array_elements_text(v_answer) AS selected(value)
            WHERE NOT v_question.options @> pg_catalog.jsonb_build_array(selected.value)
         ) THEN
        RAISE EXCEPTION 'Answers must be configured choices'
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_question.question_type = 'rating' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'number' THEN
        RAISE EXCEPTION 'Rating question requires a numeric score between 1 and 5'
          USING ERRCODE = '22023';
      END IF;
      v_rating := (v_answer #>> '{}')::NUMERIC;
      IF v_rating < 1 OR v_rating > 5 THEN
        RAISE EXCEPTION 'Rating must be between 1 and 5' USING ERRCODE = '22023';
      END IF;
    ELSIF v_question.question_type = 'text' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'string'
         OR pg_catalog.btrim(v_answer #>> '{}') = '' THEN
        RAISE EXCEPTION 'Text question requires a non-empty response'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    v_submitted_question_ids := pg_catalog.array_append(v_submitted_question_ids, v_question_id);

    IF v_survey.is_anonymous = TRUE THEN
      INSERT INTO public.survey_responses (survey_id, question_id, respondent_id, answer)
      VALUES (p_survey_id, v_question_id, NULL, v_answer);
    ELSE
      INSERT INTO public.survey_responses (survey_id, question_id, respondent_id, answer)
      VALUES (p_survey_id, v_question_id, v_user_id, v_answer)
      ON CONFLICT (survey_id, question_id, respondent_id)
      DO UPDATE SET answer = EXCLUDED.answer;
    END IF;
    v_saved_count := v_saved_count + 1;
  END LOOP;

  SELECT COUNT(*)
  INTO v_missing_required
  FROM public.survey_questions q
  WHERE q.survey_id = p_survey_id
    AND q.is_required = TRUE
    AND NOT (q.id = ANY(v_submitted_question_ids));

  IF v_missing_required > 0 THEN
    RAISE EXCEPTION 'Please answer all required survey questions'
      USING ERRCODE = '22023';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok', TRUE,
    'survey_id', p_survey_id,
    'is_anonymous', v_survey.is_anonymous,
    'updated', v_is_update,
    'saved_count', v_saved_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_survey_responses(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_survey_responses(UUID, JSONB) TO authenticated;

COMMIT;
