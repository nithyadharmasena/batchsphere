-- ============================================================================
-- BatchSphere — 005_super_admin_bootstrap.sql
-- One-time, atomic initial Super Admin (batch_owner) bootstrap & RLS hardening
-- ============================================================================

-- 1. Singleton bootstrap state table (at most one row, id = TRUE)
CREATE TABLE IF NOT EXISTS public.system_bootstrap_state (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  is_initialized BOOLEAN NOT NULL DEFAULT FALSE,
  initial_super_admin_profile_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  initial_super_admin_email TEXT,
  initialized_at TIMESTAMPTZ
);

INSERT INTO public.system_bootstrap_state (id, is_initialized)
VALUES (TRUE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- If a batch_owner was already provisioned manually before this migration,
-- mark bootstrap as initialized so the one-time mechanism stays locked.
UPDATE public.system_bootstrap_state sbs
SET
  is_initialized = TRUE,
  initial_super_admin_profile_id = existing.profile_id,
  initial_super_admin_email = existing.email,
  initialized_at = COALESCE(sbs.initialized_at, NOW())
FROM (
  SELECT ur.profile_id, p.email
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  JOIN public.profiles p ON p.id = ur.profile_id
  WHERE r.slug = 'batch_owner'
  ORDER BY ur.assigned_at ASC
  LIMIT 1
) AS existing
WHERE sbs.id = TRUE
  AND sbs.is_initialized = FALSE;

ALTER TABLE public.system_bootstrap_state ENABLE ROW LEVEL SECURITY;

-- Only users with audit_logs.view or batch_owner can read bootstrap state;
-- no authenticated or anon user can insert, update, or delete it directly.
CREATE POLICY "bootstrap_state_select_admin" ON public.system_bootstrap_state
  FOR SELECT TO authenticated
  USING (public.has_permission('audit_logs.view'));

-- 2. Atomic, serialized, one-time bootstrap RPC (callable only by service_role)
CREATE OR REPLACE FUNCTION public.bootstrap_initial_super_admin(
  target_profile_id UUID,
  target_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  state_row public.system_bootstrap_state%ROWTYPE;
  owner_role_id UUID;
  owner_exists BOOLEAN;
  profile_email TEXT;
  normalized_email TEXT;
BEGIN
  normalized_email := lower(trim(COALESCE(target_email, '')));
  IF target_profile_id IS NULL OR normalized_email = '' THEN
    RETURN jsonb_build_object(
      'status', 'invalid_input',
      'initialized', FALSE
    );
  END IF;

  -- Lock the singleton row to serialize concurrent bootstrap attempts
  SELECT * INTO state_row
  FROM public.system_bootstrap_state
  WHERE id = TRUE
  FOR UPDATE;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.slug = 'batch_owner'
  ) INTO owner_exists;

  IF COALESCE(state_row.is_initialized, FALSE) OR owner_exists THEN
    RETURN jsonb_build_object(
      'status', 'already_initialized',
      'initialized', TRUE
    );
  END IF;

  -- Ensure profile exists and matches the verified email
  SELECT lower(trim(email)) INTO profile_email
  FROM public.profiles
  WHERE id = target_profile_id;

  IF profile_email IS NULL OR profile_email <> normalized_email THEN
    RETURN jsonb_build_object(
      'status', 'profile_mismatch',
      'initialized', FALSE
    );
  END IF;

  SELECT id INTO owner_role_id
  FROM public.roles
  WHERE slug = 'batch_owner'
  LIMIT 1;

  IF owner_role_id IS NULL THEN
    RAISE EXCEPTION 'System role batch_owner is missing';
  END IF;

  INSERT INTO public.user_roles (profile_id, role_id, assigned_by)
  VALUES (target_profile_id, owner_role_id, target_profile_id)
  ON CONFLICT (profile_id, role_id) DO NOTHING;

  UPDATE public.system_bootstrap_state
  SET
    is_initialized = TRUE,
    initial_super_admin_profile_id = target_profile_id,
    initial_super_admin_email = normalized_email,
    initialized_at = NOW()
  WHERE id = TRUE;

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values
  ) VALUES (
    target_profile_id,
    'system.initial_super_admin_bootstrapped',
    'system_bootstrap_state',
    target_profile_id::text,
    jsonb_build_object('is_initialized', FALSE),
    jsonb_build_object(
      'is_initialized', TRUE,
      'role', 'batch_owner',
      'email', normalized_email
    )
  );

  RETURN jsonb_build_object(
    'status', 'bootstrapped',
    'initialized', TRUE,
    'profile_id', target_profile_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_initial_super_admin(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_initial_super_admin(UUID, TEXT) TO service_role;

-- 3. Harden user_roles RLS to prevent privilege escalation into batch_owner
-- Helper to check if current user holds batch_owner specifically
CREATE OR REPLACE FUNCTION public.is_batch_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.profile_id = auth.uid()
      AND r.slug = 'batch_owner'
  );
$$;

DROP POLICY IF EXISTS "user_roles_manage" ON public.user_roles;

CREATE POLICY "user_roles_insert_authorized" ON public.user_roles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('roles.manage')
    AND (
      public.is_batch_owner()
      OR NOT EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
    )
  );

CREATE POLICY "user_roles_update_authorized" ON public.user_roles
  FOR UPDATE TO authenticated
  USING (
    public.has_permission('roles.manage')
    AND (
      public.is_batch_owner()
      OR NOT EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
    )
  )
  WITH CHECK (
    public.has_permission('roles.manage')
    AND (
      public.is_batch_owner()
      OR NOT EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
    )
  );

CREATE POLICY "user_roles_delete_authorized" ON public.user_roles
  FOR DELETE TO authenticated
  USING (
    public.has_permission('roles.manage')
    AND (
      public.is_batch_owner()
      OR NOT EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
    )
    -- Prevent deleting the initial super admin's batch_owner assignment
    AND NOT (
      EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
      AND EXISTS (
        SELECT 1 FROM public.system_bootstrap_state sbs
        WHERE sbs.id = TRUE
          AND sbs.initial_super_admin_profile_id = user_roles.profile_id
      )
    )
  );
