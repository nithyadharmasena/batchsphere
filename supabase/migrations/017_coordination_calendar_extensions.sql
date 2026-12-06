-- ============================================================================
-- BatchSphere — 017_coordination_calendar_extensions.sql
-- Minimally extend public.events for Coordination Calendar (responsible rep
-- and document attachment) and ensure explicit authenticated grants.
-- ============================================================================

BEGIN;

-- 1. Extend public.events with responsible representative and optional attachment
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS responsible_rep_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attachment_document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_events_responsible_rep
  ON public.events (responsible_rep_id)
  WHERE responsible_rep_id IS NOT NULL;

-- 2. Ensure explicit minimal grants on public.events (RLS remains enforced:
--    events_select for authenticated, events_manage for has_permission('events.manage'))
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;

COMMIT;
