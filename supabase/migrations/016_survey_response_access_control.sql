-- ============================================================================
-- BatchSphere — 016_survey_response_access_control.sql
-- Seed surveys.responses.view permission, restrict survey_responses SELECT RLS
-- so anonymous responses are visible only to batch_owner and non-anonymous
-- responses require surveys.responses.view, and allow batch_owner to manage
-- role_permissions in the Role Management UI.
-- ============================================================================

BEGIN;

-- 1. Seed dedicated response-viewing permission
INSERT INTO public.permissions (key, module, description)
VALUES (
  'surveys.responses.view',
  'Surveys',
  'View non-anonymous survey responses and respondent details'
)
ON CONFLICT (key) DO NOTHING;

-- Ensure batch_owner has the permission in role_permissions
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.slug = 'batch_owner'
  AND p.key = 'surveys.responses.view'
ON CONFLICT DO NOTHING;

-- 2. Restrict survey_responses SELECT RLS:
--    - Own responses: respondent_id = auth.uid()
--    - Batch Owner: all responses (anonymous and non-anonymous)
--    - surveys.responses.view: non-anonymous surveys only
DROP POLICY IF EXISTS "survey_responses_select" ON public.survey_responses;
CREATE POLICY "survey_responses_select" ON public.survey_responses
  FOR SELECT TO authenticated
  USING (
    respondent_id = auth.uid()
    OR public.is_batch_owner()
    OR (
      public.has_permission('surveys.responses.view')
      AND EXISTS (
        SELECT 1
        FROM public.surveys s
        WHERE s.id = survey_responses.survey_id
          AND s.is_anonymous = FALSE
      )
    )
  );

-- 3. Allow batch_owner (enforced by role_permissions_owner_only RLS) to manage role_permissions
GRANT SELECT, INSERT, DELETE ON TABLE public.role_permissions TO authenticated;

COMMIT;
