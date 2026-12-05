-- ============================================================================
-- BatchSphere — 007_authenticated_auth_select_grants.sql
-- Grant minimal schema USAGE and table SELECT privileges to `authenticated`
-- for auth/profile/RBAC resolution. RLS remains enabled and enforced.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON TABLE
  public.profiles,
  public.user_roles,
  public.roles,
  public.role_permissions,
  public.permissions,
  public.students
TO authenticated;
