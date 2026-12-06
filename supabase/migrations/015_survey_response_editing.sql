-- ============================================================================
-- BatchSphere — 015_survey_response_editing.sql
-- Per-survey, role-scoped survey response editing with strict immutability,
-- hardened INSERT/UPDATE RLS policies, and minimal authenticated grants.
-- ============================================================================

BEGIN;

-- 1. Schema additions on public.surveys and public.survey_responses
ALTER TABLE public.surveys
  ADD COLUMN IF NOT EXISTS allow_response_editing BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.surveys
  ADD COLUMN IF NOT EXISTS editable_by_roles TEXT[] NOT NULL DEFAULT ARRAY['student']::TEXT[];

ALTER TABLE public.surveys
  DROP CONSTRAINT IF EXISTS surveys_editable_by_roles_check;

ALTER TABLE public.surveys
  ADD CONSTRAINT surveys_editable_by_roles_check CHECK (
    pg_catalog.array_position(editable_by_roles, NULL) IS NULL
    AND COALESCE(
      editable_by_roles <@ ARRAY[
        'batch_owner',
        'main_representative',
        'assistant_representative',
        'academic_representative',
        'department_representative',
        'event_coordinator',
        'finance_representative',
        'student'
      ]::TEXT[],
      FALSE
    )
  );

ALTER TABLE public.survey_responses
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 2. Role-matching helper for multi-role users
CREATE OR REPLACE FUNCTION public.has_any_role(allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND allowed_roles IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.profile_id = auth.uid()
        AND r.slug = ANY(allowed_roles)
    );
$$;

REVOKE ALL ON FUNCTION public.has_any_role(TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_role(TEXT[]) TO authenticated, service_role;

-- 3. Database-controlled timestamps on INSERT + immutability on UPDATE
CREATE OR REPLACE FUNCTION public.enforce_survey_response_insert_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.submitted_at := pg_catalog.now();
  NEW.updated_at := NEW.submitted_at;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_survey_response_insert_timestamps() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_survey_responses_insert_timestamps ON public.survey_responses;
CREATE TRIGGER trg_survey_responses_insert_timestamps
  BEFORE INSERT ON public.survey_responses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_survey_response_insert_timestamps();

CREATE OR REPLACE FUNCTION public.enforce_survey_response_update_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.survey_id IS DISTINCT FROM OLD.survey_id
     OR NEW.question_id IS DISTINCT FROM OLD.question_id
     OR NEW.respondent_id IS DISTINCT FROM OLD.respondent_id
     OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'Only answer may be updated on an existing survey response';
  END IF;

  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_survey_response_update_immutability() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_survey_responses_immutability ON public.survey_responses;
CREATE TRIGGER trg_survey_responses_immutability
  BEFORE UPDATE ON public.survey_responses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_survey_response_update_immutability();

-- 4. Hardened INSERT and narrow UPDATE RLS policies on public.survey_responses
DROP POLICY IF EXISTS "survey_responses_insert" ON public.survey_responses;
CREATE POLICY "survey_responses_insert" ON public.survey_responses
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.surveys s
      JOIN public.survey_questions q
        ON q.id = survey_responses.question_id
       AND q.survey_id = s.id
      WHERE s.id = survey_responses.survey_id
        AND s.status = 'active'
        AND (s.closes_at IS NULL OR s.closes_at > pg_catalog.now())
        AND (
          survey_responses.respondent_id = auth.uid()
          OR (s.is_anonymous = TRUE AND survey_responses.respondent_id IS NULL)
        )
    )
  );

DROP POLICY IF EXISTS "survey_responses_update_own" ON public.survey_responses;
CREATE POLICY "survey_responses_update_own" ON public.survey_responses
  FOR UPDATE TO authenticated
  USING (
    respondent_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.surveys s
      WHERE s.id = survey_responses.survey_id
        AND s.status = 'active'
        AND (s.closes_at IS NULL OR s.closes_at > pg_catalog.now())
        AND s.allow_response_editing = TRUE
        AND public.has_any_role(s.editable_by_roles)
    )
  )
  WITH CHECK (
    respondent_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.surveys s
      WHERE s.id = survey_responses.survey_id
        AND s.status = 'active'
        AND (s.closes_at IS NULL OR s.closes_at > pg_catalog.now())
        AND s.allow_response_editing = TRUE
        AND public.has_any_role(s.editable_by_roles)
    )
  );

-- 5. Minimal authenticated grants (no DELETE grants)
GRANT SELECT, INSERT, UPDATE ON TABLE public.surveys TO authenticated;
GRANT SELECT, INSERT ON TABLE public.survey_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.survey_responses TO authenticated;

COMMIT;
