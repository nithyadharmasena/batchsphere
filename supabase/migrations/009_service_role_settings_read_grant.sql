-- ============================================================================
-- BatchSphere — 009_service_role_settings_read_grant.sql
-- Grant read-only SELECT privilege on public.system_settings to service_role
-- for server-only allowlisted public branding retrieval.
-- ============================================================================

GRANT SELECT ON TABLE public.system_settings TO service_role;
