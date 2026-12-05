-- ============================================================================
-- BatchSphere — 006_bootstrap_security_hardening.sql
-- Security hardening for initial Super Admin bootstrap, role_permissions,
-- initial-owner immutability, singleton safety, and SECURITY DEFINER search_path
-- ============================================================================

-- 1. Harden is_batch_owner() with empty search_path and full qualification
CREATE OR REPLACE FUNCTION public.is_batch_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.profile_id = auth.uid()
      AND r.slug = 'batch_owner'
  );
$$;

REVOKE ALL ON FUNCTION public.is_batch_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_batch_owner() TO authenticated, service_role;

-- 2. RLS-independent helper to check if a profile is the initial Super Admin
CREATE OR REPLACE FUNCTION public.is_initial_super_admin(target_profile_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.system_bootstrap_state sbs
    WHERE sbs.id = TRUE
      AND sbs.is_initialized = TRUE
      AND sbs.initial_super_admin_profile_id = target_profile_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_initial_super_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_initial_super_admin(UUID) TO authenticated, service_role;

-- 3. Trigger to prevent UPDATE (demotion/transfer) or DELETE of the initial Super Admin's batch_owner role
CREATE OR REPLACE FUNCTION public.protect_initial_super_admin_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_old_owner_role BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.roles r
    WHERE r.id = OLD.role_id
      AND r.slug = 'batch_owner'
  ) INTO is_old_owner_role;

  IF is_old_owner_role AND public.is_initial_super_admin(OLD.profile_id) THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Cannot delete the initial Super Admin batch_owner role assignment'
        USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE' AND (
      NEW.profile_id IS DISTINCT FROM OLD.profile_id
      OR NEW.role_id IS DISTINCT FROM OLD.role_id
    ) THEN
      RAISE EXCEPTION 'Cannot demote or transfer the initial Super Admin batch_owner role assignment'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_initial_super_admin_role() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_protect_initial_super_admin_role ON public.user_roles;
CREATE TRIGGER trg_protect_initial_super_admin_role
  BEFORE UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_initial_super_admin_role();

-- 4. Update user_roles UPDATE and DELETE RLS policies to use RLS-independent is_initial_super_admin()
DROP POLICY IF EXISTS "user_roles_update_authorized" ON public.user_roles;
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
    AND NOT (
      EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
      AND public.is_initial_super_admin(user_roles.profile_id)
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

DROP POLICY IF EXISTS "user_roles_delete_authorized" ON public.user_roles;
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
    AND NOT (
      EXISTS (
        SELECT 1 FROM public.roles r
        WHERE r.id = user_roles.role_id AND r.slug = 'batch_owner'
      )
      AND public.is_initial_super_admin(user_roles.profile_id)
    )
  );

-- 5. Prevent indirect privilege escalation through role_permissions:
-- Only batch_owner may modify the permission matrix
DROP POLICY IF EXISTS "role_permissions_manage" ON public.role_permissions;
DROP POLICY IF EXISTS "role_permissions_owner_only" ON public.role_permissions;
CREATE POLICY "role_permissions_owner_only" ON public.role_permissions
  FOR ALL TO authenticated
  USING (public.is_batch_owner())
  WITH CHECK (public.is_batch_owner());

-- 6. Harden bootstrap_initial_super_admin() with SET search_path = '' and guaranteed singleton row
CREATE OR REPLACE FUNCTION public.bootstrap_initial_super_admin(
  target_profile_id UUID,
  target_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  state_row public.system_bootstrap_state%ROWTYPE;
  owner_role_id UUID;
  owner_exists BOOLEAN;
  profile_email TEXT;
  normalized_email TEXT;
BEGIN
  normalized_email := pg_catalog.lower(pg_catalog.btrim(pg_catalog.coalesce(target_email, '')));
  IF target_profile_id IS NULL OR normalized_email = '' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'invalid_input',
      'initialized', FALSE
    );
  END IF;

  -- Ensure singleton row exists even if previously missing, then lock it
  INSERT INTO public.system_bootstrap_state (id, is_initialized)
  VALUES (TRUE, FALSE)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO state_row
  FROM public.system_bootstrap_state
  WHERE id = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Singleton system_bootstrap_state row is missing';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.slug = 'batch_owner'
  ) INTO owner_exists;

  IF pg_catalog.coalesce(state_row.is_initialized, FALSE) OR owner_exists THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'already_initialized',
      'initialized', TRUE
    );
  END IF;

  -- Ensure profile exists and matches the verified email
  SELECT pg_catalog.lower(pg_catalog.btrim(email)) INTO profile_email
  FROM public.profiles
  WHERE id = target_profile_id;

  IF profile_email IS NULL OR profile_email <> normalized_email THEN
    RETURN pg_catalog.jsonb_build_object(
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
    initialized_at = pg_catalog.now()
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
    pg_catalog.jsonb_build_object('is_initialized', FALSE),
    pg_catalog.jsonb_build_object(
      'is_initialized', TRUE,
      'role', 'batch_owner',
      'email', normalized_email
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'status', 'bootstrapped',
    'initialized', TRUE,
    'profile_id', target_profile_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_initial_super_admin(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_initial_super_admin(UUID, TEXT) TO service_role;
