-- ============================================================================
-- BatchSphere — 019_harden_documents_storage_rls.sql
-- Enforce document visibility and portal_policy.allow_unverified_document_access
-- consistently across public.documents and storage.objects (bucket 'documents').
-- ============================================================================

BEGIN;

-- 1. Visibility & policy helper used by both public.documents and storage.objects RLS
CREATE OR REPLACE FUNCTION public.can_access_document(doc_visibility TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  policy_json JSONB;
  v_allow_unverified BOOLEAN := FALSE;
  v_is_verified_student BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.has_permission('documents.manage') OR public.is_admin_or_rep() THEN
    RETURN TRUE;
  END IF;

  IF doc_visibility = 'reps_only' THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.profile_id = auth.uid()
      AND s.verification_status = 'verified'
  ) INTO v_is_verified_student;

  IF doc_visibility = 'verified_only' THEN
    RETURN v_is_verified_student;
  END IF;

  IF doc_visibility IN ('all_batch', 'all') THEN
    IF v_is_verified_student THEN
      RETURN TRUE;
    END IF;

    SELECT s.value
    INTO policy_json
    FROM public.system_settings s
    WHERE s.key = 'portal_policy'
    LIMIT 1;

    IF policy_json IS NOT NULL
      AND pg_catalog.jsonb_typeof(policy_json) = 'object'
      AND pg_catalog.jsonb_typeof(policy_json->'allow_unverified_document_access') = 'boolean'
    THEN
      v_allow_unverified := (policy_json->>'allow_unverified_document_access')::BOOLEAN;
    END IF;

    RETURN v_allow_unverified;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_document(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_document(TEXT) TO authenticated, service_role;

-- 2. Harden public.documents SELECT RLS using can_access_document(visibility)
DROP POLICY IF EXISTS "documents_select" ON public.documents;
CREATE POLICY "documents_select" ON public.documents
  FOR SELECT TO authenticated
  USING (public.can_access_document(visibility));

-- 3. Harden storage.objects SELECT RLS for the private 'documents' bucket
DROP POLICY IF EXISTS "documents_auth_read" ON storage.objects;
CREATE POLICY "documents_auth_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND (
      public.has_permission('documents.manage')
      OR EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.file_path = storage.objects.name
          AND public.can_access_document(d.visibility)
      )
    )
  );

COMMIT;
