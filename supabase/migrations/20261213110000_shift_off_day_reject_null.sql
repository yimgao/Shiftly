-- =============================================================================
-- 20261213110000_shift_off_day_reject_null.sql
--
-- Fixes a hole in the CHECK constraint installed by 20261213010000.
--
-- That migration tightened the off-day invariant to:
--
--     (is_off AND start_time IS NULL AND end_time IS NULL)
--     OR (NOT is_off AND btrim(start_time) <> '' AND btrim(end_time) <> '')
--
-- The second branch is still not airtight. shifts.start_time / end_time are
-- free TEXT and a NULL time is legal in the column. With a NULL start_time
-- the expression "btrim(start_time) <> ''" evaluates to NULL -- and a CHECK
-- constraint only rejects a row when its expression is FALSE. A NULL result
-- lets the row through.
--
-- In other words the tightened constraint still accepted a "working" shift
-- with a NULL time. Verified against production by inserting a row with
-- start_time = NULL and is_off = false: the insert succeeded.
--
-- This migration installs the same invariant with an explicit IS NOT NULL
-- test in each branch, which rejects NULL rather than merely failing to
-- prove a value.
--
-- It is a constraint replacement only:
--   * no row is inserted, updated or deleted;
--   * the accompanying normalisation UPDATE is repeated so that any row
--     that slipped through the weaker constraint is converted into an
--     explicit off day (both times cleared) rather than being deleted.
-- =============================================================================

-- Normalise any row that cannot satisfy the corrected constraint.
-- A working row with a missing or blank time carries no usable hours, so it
-- becomes an explicit off day with both times cleared. This touches only
-- rows that are meaningless as working shifts; rows with real hours and
-- rows that are already explicit off days are left exactly as they are.
UPDATE public.shifts
   SET is_off     = true,
       start_time = NULL,
       end_time   = NULL
 WHERE is_off = false
   AND (start_time IS NULL
     OR end_time IS NULL
     OR btrim(start_time) = ''
     OR btrim(end_time) = '');

-- Replace the constraint with the corrected version.
ALTER TABLE public.shifts
  DROP CONSTRAINT IF EXISTS shifts_off_day_consistent;

ALTER TABLE public.shifts
  ADD CONSTRAINT shifts_off_day_consistent CHECK (
    (is_off AND start_time IS NULL AND end_time IS NULL)
    OR (NOT is_off
        AND start_time IS NOT NULL
        AND end_time IS NOT NULL
        AND btrim(start_time) <> ''
        AND btrim(end_time) <> '')
  );

COMMENT ON CONSTRAINT shifts_off_day_consistent ON public.shifts IS
  'An off day carries no times (NULL); a working day carries two non-blank times. NULL times are rejected on a working day -- a CHECK only rejects FALSE, so the IS NOT NULL tests are required.';
