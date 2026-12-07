-- ============================================================================
-- BatchSphere — 023_survey_anonymity_and_analytics_rpcs.sql
-- Restrict draft survey questions, enforce single-submission tracking &
-- true anonymity via submit_survey_responses RPC, and add SQL analytics RPC.
-- ============================================================================

BEGIN;

-- 1. Restrict draft survey_questions visibility to surveys.manage
DROP POLICY IF EXISTS "survey_questions_select" ON public.survey_questions;
CREATE POLICY "survey_questions_select" ON public.survey_questions
  FOR SELECT TO authenticated
  USING (
    public.has_permission('surveys.manage')
    OR EXISTS (
      SELECT 1
      FROM public.surveys s
      WHERE s.id = survey_questions.survey_id
        AND s.status <> 'draft'
    )
  );

-- 2. Track per-user participation independently from anonymous survey_responses
CREATE TABLE IF NOT EXISTS public.survey_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_id UUID NOT NULL REFERENCES public.surveys(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (survey_id, respondent_id)
);

CREATE INDEX IF NOT EXISTS idx_survey_submissions_respondent
  ON public.survey_submissions (respondent_id, survey_id);

ALTER TABLE public.survey_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "survey_submissions_select" ON public.survey_submissions;
CREATE POLICY "survey_submissions_select" ON public.survey_submissions
  FOR SELECT TO authenticated
  USING (
    respondent_id = auth.uid()
    OR public.is_batch_owner()
    OR (
      public.has_permission('surveys.manage')
      AND EXISTS (
        SELECT 1
        FROM public.surveys s
        WHERE s.id = survey_submissions.survey_id
          AND s.is_anonymous = FALSE
      )
    )
  );

REVOKE ALL ON TABLE public.survey_submissions FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.survey_submissions TO authenticated;

-- Prevent direct anonymous ballot stuffing on survey_responses; anonymous
-- submissions must go through submit_survey_responses().
DROP POLICY IF EXISTS "survey_responses_insert" ON public.survey_responses;
CREATE POLICY "survey_responses_insert" ON public.survey_responses
  FOR INSERT TO authenticated
  WITH CHECK (
    respondent_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.surveys s
      JOIN public.survey_questions q
        ON q.id = survey_responses.question_id
       AND q.survey_id = s.id
      WHERE s.id = survey_responses.survey_id
        AND s.status = 'active'
        AND s.is_anonymous = FALSE
        AND (s.closes_at IS NULL OR s.closes_at > pg_catalog.now())
    )
  );

-- 3. Atomic survey submission RPC (enforces anonymity + single submission unless editable)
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
  v_question_id UUID;
  v_answer JSONB;
  v_question public.survey_questions%ROWTYPE;
  v_rating NUMERIC;
  v_submitted_question_ids UUID[] := ARRAY[]::UUID[];
  v_missing_required INT := 0;
  v_saved_count INT := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF p_survey_id IS NULL
     OR p_answers IS NULL
     OR pg_catalog.jsonb_typeof(p_answers) <> 'array'
     OR pg_catalog.jsonb_array_length(p_answers) = 0 THEN
    RAISE EXCEPTION 'A non-empty answers array is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_survey
  FROM public.surveys s
  WHERE s.id = p_survey_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_survey.status <> 'active'
     OR (v_survey.closes_at IS NOT NULL AND v_survey.closes_at <= pg_catalog.now()) THEN
    RAISE EXCEPTION 'This survey is closed or no longer accepting responses'
      USING ERRCODE = '42501';
  END IF;

  -- Record unique participation per user/survey; handle concurrent or repeat submits atomically.
  INSERT INTO public.survey_submissions (survey_id, respondent_id)
  VALUES (p_survey_id, v_user_id)
  ON CONFLICT (survey_id, respondent_id) DO NOTHING
  RETURNING id INTO v_inserted_submission_id;

  IF v_inserted_submission_id IS NULL THEN
    -- User already submitted this survey
    IF v_survey.is_anonymous = TRUE
       OR v_survey.allow_response_editing = FALSE
       OR NOT public.has_any_role(v_survey.editable_by_roles) THEN
      RAISE EXCEPTION 'Response already submitted and editing is not permitted for your role'
        USING ERRCODE = '42501';
    END IF;
    v_is_update := TRUE;
  END IF;

  -- Validate every submitted answer item against survey_questions
  FOR v_item IN
    SELECT elem FROM pg_catalog.jsonb_array_elements(p_answers) AS elem
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each answer entry must be a JSON object'
        USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_question_id := (v_item ->> 'question_id')::UUID;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Invalid question_id in answers payload'
        USING ERRCODE = '22023';
    END;

    IF v_question_id IS NULL THEN
      RAISE EXCEPTION 'Missing question_id in answers payload'
        USING ERRCODE = '22023';
    END IF;

    IF v_question_id = ANY(v_submitted_question_ids) THEN
      RAISE EXCEPTION 'Duplicate answer for question % in submission', v_question_id
        USING ERRCODE = '22023';
    END IF;

    v_answer := v_item -> 'answer';
    IF v_answer IS NULL OR pg_catalog.jsonb_typeof(v_answer) = 'null' THEN
      RAISE EXCEPTION 'Answer cannot be null for question %', v_question_id
        USING ERRCODE = '22023';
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
         OR pg_catalog.btrim(v_answer #>> '{}') = '' THEN
        RAISE EXCEPTION 'Single-choice question requires a non-empty string answer'
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_question.question_type = 'multiple_choice' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'array'
         OR pg_catalog.jsonb_array_length(v_answer) = 0 THEN
        RAISE EXCEPTION 'Multiple-choice question requires at least one selected option'
          USING ERRCODE = '22023';
      END IF;
    ELSIF v_question.question_type = 'rating' THEN
      IF pg_catalog.jsonb_typeof(v_answer) <> 'number' THEN
        RAISE EXCEPTION 'Rating question requires a numeric score between 1 and 5'
          USING ERRCODE = '22023';
      END IF;
      v_rating := (v_answer #>> '{}')::NUMERIC;
      IF v_rating < 1 OR v_rating > 5 THEN
        RAISE EXCEPTION 'Rating must be between 1 and 5'
          USING ERRCODE = '22023';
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

  -- Ensure all required questions on the survey were answered
  SELECT COUNT(*)
  INTO v_missing_required
  FROM public.survey_questions q
  WHERE q.survey_id = p_survey_id
    AND q.is_required = TRUE
    AND NOT (q.id = ANY(v_submitted_question_ids));

  IF v_missing_required > 0 THEN
    RAISE EXCEPTION 'Please answer all required questions before submitting'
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

-- 4. SQL-aggregated Admin Analytics RPC (avoids PostgREST 1,000-row client truncation)
CREATE OR REPLACE FUNCTION public.get_admin_analytics_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total_students INT := 0;
  v_status_counts JSONB := '{}'::jsonb;
  v_verification_counts JSONB := '{}'::jsonb;
  v_departments JSONB := '[]'::jsonb;
  v_published_count INT := 0;
  v_draft_count INT := 0;
  v_average_gpa NUMERIC := NULL;
  v_grade_distribution JSONB := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission('analytics.view') THEN
    RAISE EXCEPTION 'Forbidden: analytics.view permission required'
      USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::INT
  INTO v_total_students
  FROM public.students;

  SELECT COALESCE(pg_catalog.jsonb_object_agg(status, cnt), '{}'::jsonb)
  INTO v_status_counts
  FROM (
    SELECT s.status, COUNT(*)::INT AS cnt
    FROM public.students s
    GROUP BY s.status
  ) status_agg;

  SELECT COALESCE(pg_catalog.jsonb_object_agg(verification_status, cnt), '{}'::jsonb)
  INTO v_verification_counts
  FROM (
    SELECT s.verification_status, COUNT(*)::INT AS cnt
    FROM public.students s
    GROUP BY s.verification_status
  ) ver_agg;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', d.id,
        'code', d.code,
        'name', d.name,
        'capacity', d.capacity,
        'student_count', COALESCE(sc.cnt, 0)
      )
      ORDER BY d.code ASC
    ),
    '[]'::jsonb
  )
  INTO v_departments
  FROM public.departments d
  LEFT JOIN (
    SELECT s.department_id, COUNT(*)::INT AS cnt
    FROM public.students s
    WHERE s.department_id IS NOT NULL
    GROUP BY s.department_id
  ) sc ON sc.department_id = d.id;

  SELECT
    COUNT(*) FILTER (WHERE r.is_published = TRUE)::INT,
    COUNT(*) FILTER (WHERE r.is_published = FALSE)::INT,
    pg_catalog.round(
      (
        SUM(r.grade_point * r.credits) FILTER (WHERE r.is_published = TRUE)
        / NULLIF(SUM(r.credits) FILTER (WHERE r.is_published = TRUE), 0)
      )::NUMERIC,
      2
    )
  INTO v_published_count, v_draft_count, v_average_gpa
  FROM public.results r;

  SELECT COALESCE(pg_catalog.jsonb_object_agg(grade, cnt), '{}'::jsonb)
  INTO v_grade_distribution
  FROM (
    SELECT r.grade, COUNT(*)::INT AS cnt
    FROM public.results r
    WHERE r.is_published = TRUE
    GROUP BY r.grade
  ) grade_agg;

  RETURN pg_catalog.jsonb_build_object(
    'total_students', v_total_students,
    'status_counts', v_status_counts,
    'verification_counts', v_verification_counts,
    'departments', v_departments,
    'results_summary', pg_catalog.jsonb_build_object(
      'published_count', v_published_count,
      'draft_count', v_draft_count,
      'average_gpa', v_average_gpa,
      'grade_distribution', v_grade_distribution
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_analytics_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_analytics_summary() TO authenticated;

COMMIT;
