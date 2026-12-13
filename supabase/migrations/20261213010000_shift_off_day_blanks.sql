-- =============================================================================
-- 20261213010000_shift_off_day_blanks.sql
--
-- HARDENING of the Off-day invariant introduced by 20261211010000.
--
-- The original CHECK constraint only rejected NULL times:
--
--     (is_off AND start_time IS NULL AND end_time IS NULL)
--     OR (NOT is_off AND start_time IS NOT NULL AND end_time IS NOT NULL)
--
-- But shifts.start_time / end_time are free TEXT, and the client sends
-- '' (empty string) for "no time". An empty string IS NOT NULL, so the
-- constraint accepted it and a "working" shift could be stored with blank
-- times -- a shift that renders as a 0-hour working day and is
-- indistinguishable from a broken row.
--
-- This migration tightens the invariant so that a working shift must carry
-- two non-blank times:
--
--     (is_off AND start_time IS NULL AND end_time IS NULL)
--     OR (NOT is_off AND btrim(start_time) <> '' AND btrim(end_time) <> '')
--
-- Rows that violate the tightened form are normalised first, exactly as the
-- original migration did: a row whose times are missing or blank carries no
-- hours, so it becomes an explicit off day and both times are cleared.
-- That is a value-level correction of rows that are already meaningless as
-- working shifts; it does not delete any row, and it does not touch any
-- row that carries real hours.
-- =============================================================================

-- Normalise any row that cannot satisfy the tightened constraint.
-- A working row with a missing or blank end carries no usable hours, so it
-- becomes an explicit off day with both times cleared.
UPDATE public.shifts
   SET is_off     = true,
       start_time = NULL,
       end_time   = NULL
 WHERE is_off = false
   AND (start_time IS NULL
     OR end_time IS NULL
     OR btrim(start_time) = ''
     OR btrim(end_time) = '');

-- Replace the constraint with the tightened version.
--
-- The times must be compared in a way that REJECTS NULL, not merely fails
-- to prove a value. In SQL a CHECK constraint only rejects a row when its
-- expression evaluates to FALSE -- a NULL result lets the row through. So
-- "btrim(start_time) <> ''" is not enough: with a NULL start_time it
-- evaluates to NULL and the row is accepted. The explicit IS NOT NULL
-- tests close that hole.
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
  'An off day carries no times (NULL); a working day carries two non-blank times.';
