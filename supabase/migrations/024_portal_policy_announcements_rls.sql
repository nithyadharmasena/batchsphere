-- ============================================================================
-- BatchSphere — 024_portal_policy_announcements_rls.sql
-- Enforce portal_policy.allow_unverified_announcements on public.announcements
-- SELECT RLS while keeping verified students and admins/reps able to read.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.portal_allows_unverified_announcements()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT
        CASE
          WHEN pg_catalog.jsonb_typeof(s.value->'allow_unverified_announcements') = 'boolean'
            THEN (s.value->>'allow_unverified_announcements')::BOOLEAN
          ELSE TRUE
        END
      FROM public.system_settings s
      WHERE s.key = 'portal_policy'
      LIMIT 1
    ),
    TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.portal_allows_unverified_announcements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_allows_unverified_announcements() TO authenticated, service_role;

GRANT SELECT ON TABLE public.announcements TO authenticated;

DROP POLICY IF EXISTS "announcements_select" ON public.announcements;
CREATE POLICY "announcements_select" ON public.announcements
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_rep()
    OR public.has_permission('announcements.manage')
    OR EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.profile_id = auth.uid()
        AND st.verification_status = 'verified'
    )
    OR public.portal_allows_unverified_announcements()
  );

COMMIT;
