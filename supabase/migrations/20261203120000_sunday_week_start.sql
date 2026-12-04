-- Shiftly: switch the schedule week from Monday-based to Sunday-based.
--
-- Contract change:
--   * shifts.week   = ISO date of the SUNDAY that starts the week
--   * shifts.day_index = 0 (Sunday) .. 6 (Saturday)
--
-- Only test data existed at the time of this migration, so existing rows are
-- migrated in place instead of being left behind on the old Monday grid.
--
-- The two auto_assign_checklist() definitions below are the only server-side
-- code that encoded the Monday assumption:
--   date_trunc('week', p_date)          -> Postgres truncates to Monday
--   extract(isodow FROM p_date)::int-1  -> ISO day of week, Monday = 0
-- They are replaced with Sunday-based equivalents:
--   p_date - (extract(dow FROM p_date)::int)  -> the Sunday of that date's week
--   extract(dow FROM p_date)::int             -> Sunday = 0 .. Saturday = 6

-- ---------------------------------------------------------------------------
-- Migrate existing shift rows from the Monday grid to the Sunday grid.
--
-- A shift stored as (week = Monday W, day_index = N) sits on the calendar date
-- W + N. Its position in the Sunday grid is derived from that real date:
--   new week     = the Sunday on or before (W + N)
--   new day_index = dow(W + N)   -- Sunday = 0 .. Saturday = 6
--
-- This is computed with a single expression rather than a case split, because
-- a Monday-based week and a Sunday-based week overlap: the old Saturday and
-- Sunday land in the *next* Sunday-based week.
-- ---------------------------------------------------------------------------
UPDATE shifts s
SET week = to_char(
      (s.week::date + s.day_index
       - (extract(dow FROM (s.week::date + s.day_index)::timestamp)::int))::timestamp,
      'YYYY-MM-DD'),
    day_index = extract(dow FROM (s.week::date + s.day_index)::timestamp)::int
WHERE s.week ~ '^\d{4}-\d{2}-\d{2}$';

-- NOTE: there is no published_weeks table. Publish state lives on the shifts
-- themselves (shifts.status = 'published'), so the UPDATE above already moves
-- published rows onto the new grid. Nothing else keys off the week start date.

-- ---------------------------------------------------------------------------
-- Sunday-based auto assignment (checklist items, pre-sectioning version).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text,p_date date,p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner_id uuid:=auth.uid(); staff uuid[]; tasks uuid[]; n int; k int; j int; tmp uuid;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('Opening','Closing') OR p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_assignment_parameters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text||p_date::text,0));
  -- Refresh is deliberately stable; only explicit force changes a persisted set.
  IF p_force IS NOT TRUE AND EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category) THEN
    RETURN jsonb_build_object('assignments',(SELECT jsonb_agg(to_jsonb(a)) FROM checklist_assignments a
      JOIN checklist_items i ON i.id=a.item_id WHERE a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category));
  END IF;
  SELECT array_agg(id ORDER BY id) INTO staff FROM (SELECT DISTINCT e.id FROM employees e JOIN shifts s
    ON s.employee_id=e.id AND s.user_id=e.user_id WHERE e.user_id=owner_id AND s.status='published'
      AND s.week=to_char((p_date::date - (extract(dow FROM p_date)::int))::timestamp,'YYYY-MM-DD')
      AND s.day_index=extract(dow FROM p_date)::int
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END) eligible;
  n:=COALESCE(cardinality(staff),0);
  -- Retain completed assignments and their hierarchy mode. A completed parent
  -- prevents splitting; any completed child keeps that family split even if staffing falls.
  DELETE FROM checklist_assignments a USING checklist_items i WHERE a.item_id=i.id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category
    AND NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=a.item_id AND l.completed_date=p_date);
  IF n>0 THEN
    WITH parents AS (
      SELECT p.*, (NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=p.id AND l.completed_date=p_date)
        AND EXISTS(SELECT 1 FROM checklist_items c WHERE c.parent_item_id=p.id)
        AND (n>=p.split_at_staff OR EXISTS(SELECT 1 FROM checklist_items c JOIN checklist_logs l ON l.item_id=c.id
          WHERE c.parent_item_id=p.id AND l.completed_date=p_date))) AS split
      FROM checklist_items p WHERE p.user_id=owner_id AND p.category=p_category AND p.parent_item_id IS NULL
    ), active AS (
      SELECT id FROM parents WHERE NOT COALESCE(split,false)
      UNION ALL SELECT c.id FROM checklist_items c JOIN parents p ON c.parent_item_id=p.id WHERE p.split
    ) SELECT array_agg(id ORDER BY id) INTO tasks FROM active a
      WHERE NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=a.id AND l.completed_date=p_date);
    -- Explicit Fisher-Yates on BOTH arrays, followed by round-robin allocation.
    IF n>1 THEN FOR k IN REVERSE n..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=staff[k]; staff[k]:=staff[j]; staff[j]:=tmp;
    END LOOP; END IF;
    IF n>0 AND COALESCE(cardinality(tasks),0)>0 THEN
      FOR j IN 0..COALESCE(cardinality(tasks),0)-1 LOOP
        INSERT INTO checklist_assignments(user_id,item_id,assigned_date,employee_id)
          VALUES(owner_id,tasks[j+1],p_date,staff[1+(j % n)]) ON CONFLICT DO NOTHING;
      END LOOP;
    END IF;
  END IF;
  RETURN jsonb_build_object('assignments',(SELECT jsonb_agg(to_jsonb(a)) FROM checklist_assignments a
    JOIN checklist_items i ON i.id=a.item_id WHERE a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category));
END $$;

-- ---------------------------------------------------------------------------
-- Sunday-based auto assignment (checklist sections version).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text,p_date date,p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  owner_id uuid:=auth.uid();
  staff uuid[];
  sections uuid[];
  n int;
  k int;
  j int;
  tmp uuid;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('Opening','Closing') OR p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_assignment_parameters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text||p_date::text,0));

  -- Refresh is deliberately stable; only an explicit force changes a persisted set.
  IF p_force IS NOT TRUE AND EXISTS(
    SELECT 1 FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ) THEN
    RETURN jsonb_build_object('assignments',(
      SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
      JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
      WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    ));
  END IF;

  SELECT array_agg(id ORDER BY id) INTO staff FROM (
    SELECT DISTINCT e.id FROM employees e JOIN shifts s
      ON s.employee_id=e.id AND s.user_id=e.user_id
    WHERE e.user_id=owner_id AND s.status='published'
      AND s.week=to_char((p_date::date - (extract(dow FROM p_date)::int))::timestamp,'YYYY-MM-DD')
      AND s.day_index=extract(dow FROM p_date)::int
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END
  ) eligible;
  n:=COALESCE(cardinality(staff),0);

  -- Retain assignments for sections that already have completion proof.
  DELETE FROM checklist_assignments a
  USING checklist_sections s
  WHERE a.section_id=s.id AND s.user_id=s.user_id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    AND NOT EXISTS(
      SELECT 1 FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      WHERE i.section_id=a.section_id AND i.user_id=a.user_id AND l.completed_date=p_date
    );

  IF n>0 THEN
    WITH parents AS (
      SELECT s.*,
        (EXISTS(SELECT 1 FROM checklist_sections c WHERE c.parent_section_id=s.id AND c.user_id=s.user_id)
          AND NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.section_id=s.id AND l.completed_date=p_date)) AS split
      FROM checklist_sections s
      WHERE s.user_id=owner_id AND s.category=p_category AND s.parent_section_id IS NULL
    ), active AS (
      SELECT id FROM parents WHERE NOT COALESCE(split,false)
      UNION ALL SELECT c.id FROM checklist_sections c JOIN parents p ON c.parent_section_id=p.id WHERE p.split
    ) SELECT array_agg(id ORDER BY id) INTO sections FROM active a
      WHERE NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.section_id=a.id AND l.completed_date=p_date);

    IF COALESCE(cardinality(sections),0)>0 THEN
      IF n>1 THEN FOR k IN REVERSE n..2 LOOP
        j:=floor(random()*k)::int+1; tmp:=staff[k]; staff[k]:=staff[j]; staff[j]:=tmp;
      END LOOP; END IF;
      FOR j IN 0..COALESCE(cardinality(sections),0)-1 LOOP
        INSERT INTO checklist_assignments(user_id,section_id,assigned_date,employee_id)
          VALUES(owner_id,sections[j+1],p_date,staff[1+(j % n)]) ON CONFLICT DO NOTHING;
      END LOOP;
    END IF;
  END IF;

  RETURN jsonb_build_object('assignments',(
    SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ));
END $$;
