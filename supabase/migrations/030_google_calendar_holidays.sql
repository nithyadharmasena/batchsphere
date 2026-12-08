-- Store the verified public Sri Lankan Google Calendar separately from
-- manually curated public_holidays and batch events.
BEGIN;

CREATE TABLE IF NOT EXISTS public.google_calendar_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_calendar_id TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  title TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'cancelled')),
  category TEXT NOT NULL
    CHECK (category IN ('poya', 'public', 'observance')),
  original_event_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  last_synced_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT google_calendar_holidays_valid_range CHECK (end_date > start_date),
  CONSTRAINT google_calendar_holidays_source_uid_key
    UNIQUE (source_calendar_id, external_event_id)
);

CREATE INDEX IF NOT EXISTS idx_google_calendar_holidays_active_dates
  ON public.google_calendar_holidays (start_date, end_date)
  WHERE status = 'confirmed';

DROP TRIGGER IF EXISTS trg_google_calendar_holidays_updated_at
  ON public.google_calendar_holidays;
CREATE TRIGGER trg_google_calendar_holidays_updated_at
  BEFORE UPDATE ON public.google_calendar_holidays
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.google_calendar_holidays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.google_calendar_holidays FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.google_calendar_holidays TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.google_calendar_holidays TO service_role;

DROP POLICY IF EXISTS google_calendar_holidays_select ON public.google_calendar_holidays;
CREATE POLICY google_calendar_holidays_select
  ON public.google_calendar_holidays
  FOR SELECT TO authenticated
  USING (public.has_permission('admin.access'));

CREATE TABLE IF NOT EXISTS public.google_calendar_sync_state (
  source_calendar_id TEXT PRIMARY KEY,
  last_successful_sync_at TIMESTAMPTZ NOT NULL,
  imported_count INTEGER NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
  updated_count INTEGER NOT NULL DEFAULT 0 CHECK (updated_count >= 0),
  unchanged_count INTEGER NOT NULL DEFAULT 0 CHECK (unchanged_count >= 0),
  cancelled_count INTEGER NOT NULL DEFAULT 0 CHECK (cancelled_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.google_calendar_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.google_calendar_sync_state FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.google_calendar_sync_state TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.google_calendar_sync_state TO service_role;

DROP POLICY IF EXISTS google_calendar_sync_state_select ON public.google_calendar_sync_state;
CREATE POLICY google_calendar_sync_state_select
  ON public.google_calendar_sync_state
  FOR SELECT TO authenticated
  USING (public.has_permission('admin.access'));

CREATE OR REPLACE FUNCTION public.sync_google_calendar_holidays(
  p_events JSONB,
  p_start_year INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_source_calendar_id CONSTANT TEXT := 'en.lk#holiday@group.v.calendar.google.com';
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_imported INTEGER := 0;
  v_updated INTEGER := 0;
  v_unchanged INTEGER := 0;
  v_cancelled INTEGER := 0;
  v_missing_cancelled INTEGER := 0;
BEGIN
  IF p_events IS NULL
     OR pg_catalog.jsonb_typeof(p_events) <> 'array'
     OR pg_catalog.jsonb_array_length(p_events) = 0
     OR pg_catalog.jsonb_array_length(p_events) > 2000 THEN
    RAISE EXCEPTION 'Invalid Google holiday event snapshot';
  END IF;

  IF p_start_year IS NULL OR p_start_year < 2000 OR p_start_year > 2100 THEN
    RAISE EXCEPTION 'Invalid Google holiday synchronization year';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('google-sri-lanka-holiday-sync')
  );

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_to_recordset(p_events) AS event_row(
      external_event_id TEXT,
      title TEXT,
      start_date DATE,
      end_date DATE,
      description TEXT,
      status TEXT,
      category TEXT,
      original_event_metadata JSONB
    )
    WHERE event_row.external_event_id IS NULL
       OR pg_catalog.length(event_row.external_event_id) NOT BETWEEN 1 AND 255
       OR event_row.title IS NULL
       OR pg_catalog.length(event_row.title) NOT BETWEEN 1 AND 200
       OR event_row.start_date IS NULL
       OR event_row.end_date IS NULL
       OR event_row.end_date <= event_row.start_date
       OR event_row.end_date - event_row.start_date > 366
       OR event_row.status NOT IN ('confirmed', 'cancelled')
       OR event_row.category NOT IN ('poya', 'public', 'observance')
       OR pg_catalog.length(COALESCE(event_row.description, '')) > 5000
  ) THEN
    RAISE EXCEPTION 'Invalid event in Google holiday snapshot';
  END IF;

  IF EXISTS (
    SELECT event_row.external_event_id
    FROM pg_catalog.jsonb_to_recordset(p_events) AS event_row(
      external_event_id TEXT
    )
    GROUP BY event_row.external_event_id
    HAVING pg_catalog.count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate Google holiday event UID in snapshot';
  END IF;

  WITH incoming AS MATERIALIZED (
    SELECT *
    FROM pg_catalog.jsonb_to_recordset(p_events) AS event_row(
      external_event_id TEXT,
      title TEXT,
      start_date DATE,
      end_date DATE,
      description TEXT,
      status TEXT,
      category TEXT,
      original_event_metadata JSONB
    )
  )
  SELECT
    pg_catalog.count(*) FILTER (
      WHERE existing.id IS NULL AND incoming.status = 'confirmed'
    ),
    pg_catalog.count(*) FILTER (
      WHERE existing.id IS NOT NULL
        AND incoming.status = 'confirmed'
        AND (
          existing.title IS DISTINCT FROM incoming.title
          OR existing.start_date IS DISTINCT FROM incoming.start_date
          OR existing.end_date IS DISTINCT FROM incoming.end_date
          OR existing.description IS DISTINCT FROM incoming.description
          OR existing.status IS DISTINCT FROM incoming.status
          OR existing.category IS DISTINCT FROM incoming.category
          OR existing.original_event_metadata IS DISTINCT FROM incoming.original_event_metadata
        )
    ),
    pg_catalog.count(*) FILTER (
      WHERE existing.id IS NOT NULL
        AND existing.status IS NOT DISTINCT FROM incoming.status
        AND existing.title IS NOT DISTINCT FROM incoming.title
        AND existing.start_date IS NOT DISTINCT FROM incoming.start_date
        AND existing.end_date IS NOT DISTINCT FROM incoming.end_date
        AND existing.description IS NOT DISTINCT FROM incoming.description
        AND existing.status IS NOT DISTINCT FROM incoming.status
        AND existing.category IS NOT DISTINCT FROM incoming.category
        AND existing.original_event_metadata IS NOT DISTINCT FROM incoming.original_event_metadata
    ),
    pg_catalog.count(*) FILTER (
      WHERE incoming.status = 'cancelled'
        AND existing.status IS DISTINCT FROM 'cancelled'
    )
  INTO v_imported, v_updated, v_unchanged, v_cancelled
  FROM incoming
  LEFT JOIN public.google_calendar_holidays AS existing
    ON existing.source_calendar_id = v_source_calendar_id
   AND existing.external_event_id = incoming.external_event_id;

  INSERT INTO public.google_calendar_holidays (
    source_calendar_id,
    external_event_id,
    title,
    start_date,
    end_date,
    description,
    status,
    category,
    original_event_metadata,
    last_synced_at
  )
  SELECT
    v_source_calendar_id,
    event_row.external_event_id,
    event_row.title,
    event_row.start_date,
    event_row.end_date,
    event_row.description,
    event_row.status,
    event_row.category,
    COALESCE(event_row.original_event_metadata, '{}'::JSONB),
    v_now
  FROM pg_catalog.jsonb_to_recordset(p_events) AS event_row(
    external_event_id TEXT,
    title TEXT,
    start_date DATE,
    end_date DATE,
    description TEXT,
    status TEXT,
    category TEXT,
    original_event_metadata JSONB
  )
  ON CONFLICT (source_calendar_id, external_event_id) DO UPDATE
  SET title = EXCLUDED.title,
      start_date = EXCLUDED.start_date,
      end_date = EXCLUDED.end_date,
      description = EXCLUDED.description,
      status = EXCLUDED.status,
      category = EXCLUDED.category,
      original_event_metadata = EXCLUDED.original_event_metadata,
      last_synced_at = v_now;

  WITH incoming AS MATERIALIZED (
    SELECT event_row.external_event_id
    FROM pg_catalog.jsonb_to_recordset(p_events) AS event_row(
      external_event_id TEXT
    )
  )
  UPDATE public.google_calendar_holidays AS existing
  SET status = 'cancelled',
      last_synced_at = v_now
  WHERE existing.source_calendar_id = v_source_calendar_id
    AND existing.start_date >= pg_catalog.make_date(p_start_year, 1, 1)
    AND existing.status <> 'cancelled'
    AND NOT EXISTS (
      SELECT 1
      FROM incoming
      WHERE incoming.external_event_id = existing.external_event_id
    );
  GET DIAGNOSTICS v_missing_cancelled = ROW_COUNT;
  v_cancelled := v_cancelled + v_missing_cancelled;

  INSERT INTO public.google_calendar_sync_state (
    source_calendar_id,
    last_successful_sync_at,
    imported_count,
    updated_count,
    unchanged_count,
    cancelled_count,
    updated_at
  )
  VALUES (
    v_source_calendar_id,
    v_now,
    v_imported,
    v_updated,
    v_unchanged,
    v_cancelled,
    v_now
  )
  ON CONFLICT (source_calendar_id) DO UPDATE
  SET last_successful_sync_at = EXCLUDED.last_successful_sync_at,
      imported_count = EXCLUDED.imported_count,
      updated_count = EXCLUDED.updated_count,
      unchanged_count = EXCLUDED.unchanged_count,
      cancelled_count = EXCLUDED.cancelled_count,
      updated_at = EXCLUDED.updated_at;

  RETURN pg_catalog.jsonb_build_object(
    'imported', v_imported,
    'updated', v_updated,
    'unchanged', v_unchanged,
    'cancelled', v_cancelled,
    'syncedAt', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_google_calendar_holidays(JSONB, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_google_calendar_holidays(JSONB, INTEGER)
  TO service_role;

COMMIT;
