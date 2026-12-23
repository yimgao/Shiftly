-- Checklist monitoring: deterministic store / section / employee completion tracking.
--
-- Additive only. No existing rows are deleted, truncated or rewritten.
--
-- What this adds:
--   1. checklist_logs.employee_id       -- exact per-person attribution going forward
--   2. checklist_sections.due_time_of_day -- optional manager deadline override
--   3. checklist_monitoring_snapshots  -- daily rollup for trend/history
--   4. store_checklist_monitoring(...) -- the fact source the Overview and the AI read
--   5. snapshot_checklist_monitoring(...) -- persists one day's facts
--
-- Design rules:
--   * The database is the single source of truth for completion. The AI never
--     computes completion itself; it only interprets these numbers.
--   * A section is the unit of assignment; completion is item-level evidence.
--   * Deadlines are derived, never invented: `Opening` work is due at the end
--     of the operating day it was assigned, `Closing` work is due at the end of
--     the following day. A manager can override with an explicit due time in
--     checklist_sections.due_time_of_day.
--   * `checklist_logs.completed_by` is free text and employee names are NOT
--     unique (employees share display names), so attribution always goes
--     through employee_id, never through the name string.

-- ---------------------------------------------------------------------------
-- 1. Per-person attribution on completion evidence
-- ---------------------------------------------------------------------------

ALTER TABLE public.checklist_logs
  ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS checklist_logs_employee_completed_idx
  ON public.checklist_logs (user_id, employee_id, completed_date);

-- Backfill attribution for rows that already exist, using the photo-upload
-- receipt that proves who performed the work. This is a best-effort, purely
-- additive enrichment: rows that cannot be matched keep a NULL employee_id and
-- remain fully usable.
UPDATE public.checklist_logs l
   SET employee_id = t.employee_id
  FROM (
    SELECT DISTINCT ON (user_id, item_id, assigned_date)
           user_id, item_id, assigned_date, employee_id
      FROM public.checklist_photo_uploads
     ORDER BY user_id, item_id, assigned_date, expires_at DESC
  ) t
 WHERE t.user_id = l.user_id
   AND t.item_id = l.item_id
   AND t.assigned_date = l.completed_date
   AND l.employee_id IS NULL
   AND EXISTS (
     SELECT 1 FROM public.employees e
      WHERE e.id = t.employee_id AND e.user_id = l.user_id
   );

-- ---------------------------------------------------------------------------
-- 2. Explicit per-section due time (optional manager override)
-- ---------------------------------------------------------------------------

ALTER TABLE public.checklist_sections
  ADD COLUMN IF NOT EXISTS due_time_of_day time;

COMMENT ON COLUMN public.checklist_sections.due_time_of_day IS
  'Optional local time-of-day deadline for this section. When NULL the category default applies (Opening: same day, Closing: next day).';

-- ---------------------------------------------------------------------------
-- 3. Daily monitoring snapshots
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.checklist_monitoring_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  assigned_sections integer NOT NULL DEFAULT 0,
  assigned_items integer NOT NULL DEFAULT 0,
  completed_items integer NOT NULL DEFAULT 0,
  completion_rate numeric(5,2) NOT NULL DEFAULT 0,
  overdue_sections integer NOT NULL DEFAULT 0,
  critical_sections integer NOT NULL DEFAULT 0,
  employees_tracked integer NOT NULL DEFAULT 0,
  employees_at_risk integer NOT NULL DEFAULT 0,
  facts jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, snapshot_date)
);

ALTER TABLE public.checklist_monitoring_snapshots ENABLE ROW LEVEL SECURITY;

-- Tenant isolation, identical in shape to the six business tables
-- (employees, shifts, checklist_items, checklist_logs, checklist_sections,
-- checklist_assignments): one ALL policy scoped to the caller's ACTIVE store.
--
-- A snapshot row belongs to the store that owns it (`user_id` is that
-- store's owner_user_id). `current_store_owner()` resolves the caller's
-- active store, so:
--   * the owner of a store sees that store's snapshots;
--   * a manager sees the snapshots of the store they are currently managing,
--     and after switching stores with set_active_store() they see the other
--     store's snapshots instead -- the same rule the rest of the app uses.
-- The EXISTS-on-memberships variant was deliberately NOT used: it would let a
-- manager read every store they belong to at once, which no other table
-- allows and which would disagree with store_checklist_monitoring(), whose
-- facts are scoped to the active store only.
DROP POLICY IF EXISTS "store_members_access" ON public.checklist_monitoring_snapshots;
CREATE POLICY "store_members_access" ON public.checklist_monitoring_snapshots
  FOR ALL TO authenticated
  USING (user_id = (SELECT public.current_store_owner()))
  WITH CHECK (user_id = (SELECT public.current_store_owner()));

CREATE INDEX IF NOT EXISTS checklist_monitoring_snapshots_user_date_idx
  ON public.checklist_monitoring_snapshots (user_id, snapshot_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_monitoring_snapshots TO authenticated;
-- `anon` gets nothing: no table privilege and no policy. Enforced below in the
-- test suite so a future migration cannot silently widen this.

-- ---------------------------------------------------------------------------
-- 4. The monitoring fact source
-- ---------------------------------------------------------------------------

-- Returns rows describing the store-wide state, each section and each employee
-- for a given date. Callers read the rows whose `row_kind` they need:
--   'store'    -- one row, store-wide completion
--   'section'  -- one row per assigned section
--   'employee' -- one row per assigned employee
--
-- Completion is measured at item level: an item counts as complete when there
-- is a checklist_logs row for it on the assigned date.
--
-- Deadlines are derived from the section category and the optional manager
-- override:
--   * `due_time_of_day` set  -> that local time on the assigned day
--   * `Opening` category     -> end of the assigned day
--   * `Closing` category     -> end of the following day
--
-- A section is overdue when it is past due and still incomplete; it is
-- critical when it is both overdue and incomplete.
--
CREATE OR REPLACE FUNCTION public.store_checklist_monitoring(p_date date)
RETURNS TABLE (
  row_kind text,
  user_id uuid,
  assigned_date date,
  section_id uuid,
  section_name text,
  category text,
  employee_id uuid,
  employee_name text,
  assigned_items integer,
  completed_items integer,
  completion_rate numeric,
  is_overdue boolean,
  is_critical boolean,
  due_at timestamptz,
  last_activity_at timestamptz,
  overdue_count integer,
  notes text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid := public.current_store_owner();
  v_today date := COALESCE(p_date, CURRENT_DATE);
  -- The store operates on America/New_York wall-clock days (the same zone the
  -- frontend uses, see src/lib/overview.ts STORE_TIME_ZONE). Deadline instants
  -- must therefore be built from store-local wall-clock times, NOT from the
  -- database session timezone. Supabase runs Postgres in UTC, so casting a
  -- naive date to timestamptz would place "end of day" at 00:00 UTC -- 19:00
  -- or 20:00 of the PREVIOUS day in New York -- and every section would look
  -- overdue several hours early. `AT TIME ZONE` attaches the store's offset
  -- to the wall-clock value and yields the correct absolute instant.
  v_tz constant text := 'America/New_York';
  -- Monitoring reference point. For today this is the current time; for a
  -- past date it is the end of that store-local day, so a historical review
  -- only reports deadlines that had actually passed on the day being reviewed.
  v_now timestamptz := LEAST(
    now(),
    ((COALESCE(p_date, CURRENT_DATE) + interval '1 day')::timestamp
       AT TIME ZONE v_tz)
  );
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'no_active_store';
  END IF;

  -- Store-wide summary -------------------------------------------------
  RETURN QUERY
  WITH scope AS (
    SELECT it.id AS item_id, it.section_id, a.employee_id
      FROM public.checklist_assignments a
      JOIN public.checklist_items it
        ON it.section_id = a.section_id
       AND it.user_id = a.user_id
     WHERE a.user_id = v_owner
       AND a.assigned_date = v_today
  ),
  done AS (
    SELECT DISTINCT s.item_id
      FROM scope s
      JOIN public.checklist_logs l
        ON l.item_id = s.item_id
       AND l.completed_date = v_today
       AND l.user_id = v_owner
  ),
  counts AS (
    SELECT (SELECT COUNT(*)::int FROM scope) AS assigned_items,
           (SELECT COUNT(*)::int FROM done) AS completed_items
  )
  SELECT 'store'::text,
         v_owner,
         v_today,
         NULL::uuid,
         NULL::text,
         NULL::text,
         NULL::uuid,
         NULL::text,
         c.assigned_items,
         c.completed_items,
         CASE WHEN c.assigned_items = 0 THEN 0
              ELSE ROUND(100.0 * c.completed_items / c.assigned_items, 2)
         END,
         (c.assigned_items > c.completed_items)::boolean,
         FALSE::boolean,
         NULL::timestamptz,
         (SELECT MAX(l.completed_at)
            FROM public.checklist_logs l
           WHERE l.user_id = v_owner AND l.completed_date = v_today),
         0::int,
         format('Store completion for %s', v_today)
    FROM counts c;

  -- Per-section --------------------------------------------------------
  RETURN QUERY
  WITH scope AS (
    SELECT it.id AS item_id, it.section_id, a.employee_id
      FROM public.checklist_assignments a
      JOIN public.checklist_items it
        ON it.section_id = a.section_id
       AND it.user_id = a.user_id
     WHERE a.user_id = v_owner
       AND a.assigned_date = v_today
  ),
  done AS (
    SELECT DISTINCT s.item_id
      FROM scope s
      JOIN public.checklist_logs l
        ON l.item_id = s.item_id
       AND l.completed_date = v_today
       AND l.user_id = v_owner
  ),
  section_state AS (
    SELECT s.section_id,
           (array_agg(DISTINCT s.employee_id))[1] AS employee_id,
           COUNT(*)::int AS assigned_items,
           COUNT(d.item_id)::int AS completed_items
      FROM scope s
      LEFT JOIN done d ON d.item_id = s.item_id
     GROUP BY s.section_id
  )
  SELECT 'section'::text,
         v_owner,
         v_today,
         sec.id,
         sec.name,
         sec.category,
         e.id,
         e.name,
         ss.assigned_items,
         ss.completed_items,
         CASE WHEN ss.assigned_items = 0 THEN 0
              ELSE ROUND(100.0 * ss.completed_items / ss.assigned_items, 2)
         END,
         (ss.completed_items < ss.assigned_items AND due.due_at < v_now)::boolean,
         (ss.completed_items < ss.assigned_items AND due.due_at < v_now)::boolean,
         due.due_at,
         (SELECT MAX(l.completed_at)
            FROM public.checklist_logs l
            JOIN public.checklist_items ci ON ci.id = l.item_id
           WHERE l.user_id = v_owner
             AND l.completed_date = v_today
             AND ci.section_id = sec.id),
         0::int,
         CASE WHEN ss.completed_items < ss.assigned_items AND due.due_at < v_now
              THEN format('%s incomplete past %s', sec.name, due.due_at)
              ELSE NULL END
    FROM section_state ss
    JOIN public.checklist_sections sec ON sec.id = ss.section_id
    JOIN public.employees e ON e.id = ss.employee_id
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN sec.due_time_of_day IS NOT NULL
                 THEN ((v_today + sec.due_time_of_day)::timestamp AT TIME ZONE v_tz)
               WHEN sec.category = 'Opening'
                 THEN ((v_today + interval '1 day')::timestamp AT TIME ZONE v_tz)
               WHEN sec.category = 'Closing'
                 THEN ((v_today + interval '2 days')::timestamp AT TIME ZONE v_tz)
               ELSE ((v_today + interval '1 day')::timestamp AT TIME ZONE v_tz)
             END AS due_at
    ) due;

  -- Per-employee -------------------------------------------------------
  RETURN QUERY
  WITH scope AS (
    SELECT it.id AS item_id, it.section_id, a.employee_id
      FROM public.checklist_assignments a
      JOIN public.checklist_items it
        ON it.section_id = a.section_id
       AND it.user_id = a.user_id
     WHERE a.user_id = v_owner
       AND a.assigned_date = v_today
  ),
  done AS (
    SELECT DISTINCT s.item_id, l.employee_id
      FROM scope s
      JOIN public.checklist_logs l
        ON l.item_id = s.item_id
       AND l.completed_date = v_today
       AND l.user_id = v_owner
  ),
  employee_state AS (
    SELECT s.employee_id,
           COUNT(*)::int AS assigned_items,
           COUNT(d.item_id)::int AS completed_items
      FROM scope s
      LEFT JOIN done d
        ON d.item_id = s.item_id
       AND d.employee_id = s.employee_id
     GROUP BY s.employee_id
  ),
  employee_overdue AS (
    SELECT s.employee_id,
           COUNT(DISTINCT s.section_id)::int AS overdue_count
      FROM scope s
      JOIN public.checklist_sections sec ON sec.id = s.section_id
      LEFT JOIN done d ON d.item_id = s.item_id
     WHERE d.item_id IS NULL
       AND (
         (sec.due_time_of_day IS NOT NULL AND ((v_today + sec.due_time_of_day)::timestamp AT TIME ZONE v_tz) < v_now)
         OR (sec.due_time_of_day IS NULL AND sec.category = 'Opening' AND ((v_today + interval '1 day')::timestamp AT TIME ZONE v_tz) < v_now)
         OR (sec.due_time_of_day IS NULL AND sec.category = 'Closing' AND ((v_today + interval '2 days')::timestamp AT TIME ZONE v_tz) < v_now)
       )
     GROUP BY s.employee_id
  )
  SELECT 'employee'::text,
         v_owner,
         v_today,
         NULL::uuid,
         NULL::text,
         NULL::text,
         es.employee_id,
         e.name,
         es.assigned_items,
         es.completed_items,
         CASE WHEN es.assigned_items = 0 THEN 0
              ELSE ROUND(100.0 * es.completed_items / es.assigned_items, 2)
         END,
         (es.completed_items < es.assigned_items)::boolean,
         (es.completed_items < es.assigned_items)::boolean,
         NULL::timestamptz,
         (SELECT MAX(l.completed_at)
            FROM public.checklist_logs l
           WHERE l.user_id = v_owner
             AND l.completed_date = v_today
             AND l.employee_id = es.employee_id),
         COALESCE(eo.overdue_count, 0)::int,
         CASE WHEN es.completed_items < es.assigned_items
              THEN format('%s of %s items outstanding', es.assigned_items - es.completed_items, es.assigned_items)
              ELSE 'All assigned items complete' END
    FROM employee_state es
    JOIN public.employees e ON e.id = es.employee_id
    LEFT JOIN employee_overdue eo ON eo.employee_id = es.employee_id;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.store_checklist_monitoring(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_checklist_monitoring(date) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Snapshot writer
-- ---------------------------------------------------------------------------

-- Records today's deterministic facts so trends can be compared over time.
-- It only reads and inserts; it never changes checklist state.
CREATE OR REPLACE FUNCTION public.snapshot_checklist_monitoring(p_date date)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid := public.current_store_owner();
  v_today date := COALESCE(p_date, CURRENT_DATE);
  v_snapshot uuid;
  v_assigned integer := 0;
  v_completed integer := 0;
  v_sections integer := 0;
  v_employees integer := 0;
  v_at_risk integer := 0;
  v_overdue integer := 0;
  v_critical integer := 0;
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'no_active_store';
  END IF;

  WITH rows AS (
    SELECT row_kind,
           section_id,
           assigned_items,
           completed_items,
           is_overdue,
           is_critical
      FROM public.store_checklist_monitoring(v_today)
  )
  SELECT
    COALESCE(MAX(assigned_items) FILTER (WHERE row_kind = 'store'), 0)::int,
    COALESCE(MAX(completed_items) FILTER (WHERE row_kind = 'store'), 0)::int,
    COUNT(DISTINCT section_id) FILTER (WHERE row_kind = 'section')::int,
    COUNT(*) FILTER (WHERE row_kind = 'employee')::int,
    COUNT(*) FILTER (WHERE row_kind = 'employee' AND is_critical)::int,
    COUNT(*) FILTER (WHERE row_kind = 'section' AND is_overdue)::int,
    COUNT(*) FILTER (WHERE row_kind = 'section' AND is_critical)::int
    INTO v_assigned, v_completed, v_sections, v_employees, v_at_risk, v_overdue, v_critical
    FROM rows;

  INSERT INTO public.checklist_monitoring_snapshots (
    user_id, snapshot_date, assigned_sections, assigned_items, completed_items,
    completion_rate, overdue_sections, critical_sections,
    employees_tracked, employees_at_risk, facts
  )
  VALUES (
    v_owner, v_today, v_sections, v_assigned, v_completed,
    CASE WHEN v_assigned = 0 THEN 0
         ELSE ROUND(100.0 * v_completed / v_assigned, 2) END,
    v_overdue, v_critical, v_employees, v_at_risk,
    jsonb_build_object(
      'assigned_sections', v_sections,
      'assigned_items', v_assigned,
      'completed_items', v_completed,
      'overdue_sections', v_overdue,
      'critical_sections', v_critical,
      'employees_tracked', v_employees,
      'employees_at_risk', v_at_risk,
      'generated_at', now()
    )
  )
  ON CONFLICT (user_id, snapshot_date)
  DO UPDATE SET
    assigned_sections = EXCLUDED.assigned_sections,
    assigned_items = EXCLUDED.assigned_items,
    completed_items = EXCLUDED.completed_items,
    completion_rate = EXCLUDED.completion_rate,
    overdue_sections = EXCLUDED.overdue_sections,
    critical_sections = EXCLUDED.critical_sections,
    employees_tracked = EXCLUDED.employees_tracked,
    employees_at_risk = EXCLUDED.employees_at_risk,
    facts = EXCLUDED.facts,
    created_at = now()
  RETURNING id INTO v_snapshot;

  RETURN v_snapshot;
END;
$$;

REVOKE ALL ON FUNCTION public.snapshot_checklist_monitoring(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.snapshot_checklist_monitoring(date) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Record the employee who actually performed the work
-- ---------------------------------------------------------------------------

-- Staff completion now writes the employee id alongside the display name, so
-- per-person tracking is exact instead of inferred from a non-unique string.
CREATE OR REPLACE FUNCTION public.complete_staff_checklist_item(
  p_token text, p_item_id uuid, p_date date, p_photo_url text, p_notes text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE e employees%ROWTYPE; l checklist_logs%ROWTYPE;
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  IF p_photo_url IS NULL OR btrim(p_photo_url)='' THEN RAISE EXCEPTION 'photo_required'; END IF;
  -- Serialize against assignment reshuffles as well as concurrent completions.
  PERFORM pg_advisory_xact_lock(hashtextextended(e.user_id::text||p_date::text,0));
  IF NOT EXISTS(
    SELECT 1 FROM checklist_items i
    JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
    WHERE i.id=p_item_id AND a.employee_id=e.id AND a.assigned_date=p_date
  ) THEN RAISE EXCEPTION 'item_not_assigned'; END IF;
  SELECT * INTO l FROM checklist_logs WHERE item_id=p_item_id AND completed_date=p_date AND user_id=e.user_id;
  IF FOUND THEN RETURN to_jsonb(l)||jsonb_build_object('completed',true); END IF;
  IF NOT EXISTS(SELECT 1 FROM checklist_photo_uploads t JOIN storage.objects o
    ON o.bucket_id='checklist-photos' AND o.name=t.path
    WHERE t.user_id=e.user_id AND t.employee_id=e.id AND t.item_id=p_item_id AND t.assigned_date=p_date
      AND (p_photo_url=t.path OR p_photo_url LIKE '%/storage/v1/object/public/checklist-photos/'||t.path))
    THEN RAISE EXCEPTION 'invalid_photo'; END IF;
  INSERT INTO checklist_logs(user_id,item_id,completed_date,completed_by,employee_id,photo_url,notes)
    VALUES(e.user_id,p_item_id,p_date,e.name,e.id,p_photo_url,p_notes) RETURNING * INTO l;
  RETURN to_jsonb(l)||jsonb_build_object('completed',true);
END;
$$;

REVOKE ALL ON FUNCTION public.complete_staff_checklist_item(text,uuid,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_staff_checklist_item(text,uuid,date,text,text) TO anon, authenticated;
