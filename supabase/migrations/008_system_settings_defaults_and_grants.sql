-- ============================================================================
-- BatchSphere — 008_system_settings_defaults_and_grants.sql
-- Seed additional single-batch settings keys, enforce updated_at & atomic
-- tamper-resistant audit logging on system_settings, and apply minimal grants.
-- ============================================================================

-- 1. Seed additional single-batch settings keys without overwriting existing values
INSERT INTO public.system_settings (key, value, description) VALUES
  (
    'portal_policy',
    '{"portal_maintenance_mode": false, "maintenance_message": "The student portal is undergoing scheduled maintenance.", "allow_unverified_announcements": true, "allow_unverified_document_access": false}'::jsonb,
    'Student portal availability and visibility rules'
  ),
  (
    'privacy_policy',
    '{"directory_visibility": "active_only", "show_email_in_directory": true, "show_phone_in_directory": false, "allow_student_profile_edits": true}'::jsonb,
    'Student directory privacy and profile edit rules'
  ),
  (
    'system_preferences',
    '{"timezone": "Asia/Colombo", "date_format": "YYYY-MM-DD", "default_notification_channels": {"in_app": true, "email": true}, "audit_log_retention_days": 365}'::jsonb,
    'Batch-wide locale, notification, and retention preferences'
  )
ON CONFLICT (key) DO NOTHING;

-- 2. Keep system_settings.updated_at accurate automatically
DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Enforce verified actor_id and atomic audit logging on system_settings
--    - For authenticated requests (auth.uid() IS NOT NULL), auth.uid() is ALWAYS
--      recorded as actor_id (ignoring any client-supplied NEW.updated_by).
--    - Only when auth.uid() IS NULL (trusted service_role/migration) is
--      NEW.updated_by used as fallback.
--    - Any failure to insert into public.audit_logs aborts & rolls back the
--      system_settings change in the same transaction.
CREATE OR REPLACE FUNCTION public.audit_system_settings_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  effective_actor_id UUID;
BEGIN
  effective_actor_id := COALESCE(auth.uid(), NEW.updated_by);

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values
  ) VALUES (
    effective_actor_id,
    CASE WHEN TG_OP = 'INSERT' THEN 'system_settings.created' ELSE 'system_settings.updated' END,
    'system_settings',
    NEW.key,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.value ELSE NULL END,
    NEW.value
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_system_settings_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_system_settings ON public.system_settings;
CREATE TRIGGER trg_audit_system_settings
  AFTER INSERT OR UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_system_settings_change();

-- 4. Minimal table grants (RLS remains enabled and enforced)
--    - Keep direct INSERT/UPDATE/DELETE on public.audit_logs revoked from authenticated
--    - Allow authenticated SELECT on audit_logs (gated by audit_logs_select RLS)
--    - Allow service_role INSERT on audit_logs (used by server-only recordAuditLog())
--    - Allow authenticated SELECT, INSERT, UPDATE on system_settings (writes gated by settings.manage RLS)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;
GRANT INSERT ON TABLE public.audit_logs TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.system_settings TO authenticated;
