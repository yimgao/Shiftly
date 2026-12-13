-- =============================================================================
-- 20261211010000_shift_off_days.sql
--
-- FEATURE: an explicit "Off" state for a scheduled day.
--
-- Until now a day with no shift was simply an absent row, which is
-- indistinguishable from "the manager has not got round to this week yet" or
-- from a row that failed to load. The user asked for an explicit Off option
-- whenever a day is not scheduled.
--
-- Design:
--   * shifts.is_off BOOLEAN NOT NULL DEFAULT false
--       - true  => the day is explicitly marked off; start_time/end_time are NULL
--       - false => an ordinary working shift (start_time/end_time are set)
--   * Existing rows keep is_off = false, so no behaviour changes for the
--     already-scheduled weeks.
--   * The column is written by the client through the same RLS-protected table
--     as every other shift field, so a manager can only mark off days in the
--     store they are allowed to write to.
--
-- The CHECK constraint keeps the two states from ever disagreeing: a row
-- cannot be an off day while still carrying working hours.
-- =============================================================================

ALTER TABLE public.shifts
  ADD COLUMN IF NOT EXISTS is_off boolean NOT NULL DEFAULT false;

-- A row that is explicitly off must not carry hours, and a working row must
-- carry both ends. Existing data is normalised first so the constraint can be
-- added safely. Any legacy row that is missing hours becomes an off day,
-- because "no hours" and "off" mean the same thing.
--
-- The times are stored as free text, so a legacy row can be missing one end
-- only ("09:00" with no end), or carry an empty string where the client had
-- no time to send. Every one of those means "this day carries no hours", so
-- they all become off days -- and their times are cleared so the new CHECK
-- constraint can be applied without aborting the migration.
UPDATE public.shifts
   SET is_off  = true,
       start_time = NULL,
       end_time   = NULL
 WHERE is_off = false
   AND (start_time IS NULL
     OR end_time IS NULL
     OR btrim(start_time) = ''
     OR btrim(end_time) = '');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'shifts_off_day_consistent'
  ) THEN
    ALTER TABLE public.shifts
      ADD CONSTRAINT shifts_off_day_consistent CHECK (
        (is_off AND start_time IS NULL AND end_time IS NULL)
        OR (NOT is_off AND start_time IS NOT NULL AND end_time IS NOT NULL)
      );
  END IF;
END $$;

-- Existing rows that were explicitly off keep NULL times; rows that were
-- working keep their times. Nothing else changes.
COMMENT ON COLUMN public.shifts.is_off IS
  'true when the day is explicitly marked as off (no working hours)';

-- -----------------------------------------------------------------------------
-- The staff portal reads shifts through get_staff_portal_data(). The payload
-- has to carry is_off, otherwise the employee view cannot tell an explicit
-- day off from a day that simply has no shift row yet.
--
-- The function is redefined here rather than edited in place so that the
-- migration set stays append-only and re-runnable.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_staff_portal_data(p_token text,p_week text,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  RETURN jsonb_build_object(
    'employee',jsonb_build_object('id',e.id,'name',e.name,'role',e.role,'color',e.color),
    'my_shifts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'day_index',s.day_index,
      'start_time',s.start_time,'end_time',s.end_time,'role',s.role,'is_off',s.is_off)
      ORDER BY s.day_index,s.start_time NULLS LAST)
      FROM shifts s WHERE s.user_id=e.user_id AND s.employee_id=e.id AND s.week=p_week
        AND s.status='published'),'[]'::jsonb),
    'checklist_items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',i.id,'section_id',sec.id,'section_name',sec.name,'category',i.category,
      'title',i.title,'description',i.description,'standard',i.standard,
      'sort_order',i.sort_order)
      ORDER BY i.category,sec.sort_order,sec.name,i.sort_order,i.id)
      FROM checklist_items i
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
      JOIN checklist_sections sec ON sec.user_id=i.user_id AND sec.id=a.section_id
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND a.assigned_date=p_date),'[]'::jsonb),
    'checklist_logs',COALESCE((SELECT jsonb_agg(to_jsonb(l)-'user_id') FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
        AND a.assigned_date=l.completed_date
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND l.completed_date=p_date),'[]'::jsonb));
END $$;
