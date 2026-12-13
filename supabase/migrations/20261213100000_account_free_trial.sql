-- =============================================================================
-- Shiftly — real Free Trial, starting at account registration
-- =============================================================================
-- The sidebar used to show a hard-coded "Free trial · 12 days left" with a
-- static progress bar, while the marketing Pricing page advertised
-- "Try 14 days free". Neither number was real: nothing was recorded, nothing
-- was counted down, and nothing expired.
--
-- This migration makes the trial real:
--
--   * `account_trials` records, per account, when the trial started, when it
--     ends, how many days it was granted, and whether it is still running.
--   * A trigger on `auth.users` INSERT provisions the trial row AT REGISTRATION,
--     so the clock starts when the account is created -- not when the user
--     first opens the dashboard. The trial start is derived from the auth
--     account's own `created_at`, which is the authoritative registration
--     timestamp.
--   * `get_trial_status()` is the single server-side source of truth. The
--     client renders what the server reports; it never computes the countdown
--     itself and cannot invent one.
--
-- Data safety: this migration only ADDS a table, a trigger and functions. It
-- does not read, rewrite, delete or truncate any existing business row. The
-- one UPDATE below is confined to `account_trials` (a table this migration
-- creates) and backfills trial rows for accounts that already exist.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. The trial table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_trials (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The moment the account was registered (auth.users.created_at).
  trial_started_at timestamptz NOT NULL,
  trial_ends_at timestamptz NOT NULL,
  -- Length of the granted trial, in days. Kept so a future change of the
  -- default does not retroactively alter an existing trial.
  trial_days integer NOT NULL,
  -- 'active'  -> within the trial window
  -- 'expired' -> the window has passed
  -- 'converted' -> a paid plan was started (set by the billing flow)
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_trials_status_check
    CHECK (status IN ('active', 'expired', 'converted')),
  CONSTRAINT account_trials_days_positive
    CHECK (trial_days > 0),
  CONSTRAINT account_trials_window_check
    CHECK (trial_ends_at > trial_started_at)
);

ALTER TABLE public.account_trials ENABLE ROW LEVEL SECURITY;

-- No permissive policies: the row is read and written only through the
-- SECURITY DEFINER functions below, never directly from the browser.

COMMENT ON TABLE public.account_trials IS
  'One row per account: the free trial granted at registration, its window, and its status. Read via get_trial_status().';

-- ---------------------------------------------------------------------------
-- 2. The trial length. 14 days, matching the "Try 14 days free" copy on the
--    Pricing page. Changing it here changes it for every future signup.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE p.proname = 'default_trial_days' AND n.nspname = 'public') THEN
    CREATE FUNCTION public.default_trial_days()
    RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path = 'public', 'pg_temp'
    AS $fn$ SELECT 14 $fn$;
  END IF;
END $$;

COMMENT ON FUNCTION public.default_trial_days() IS
  'Number of days a new account gets in its free trial. Single source of truth for the trial length.';

-- ---------------------------------------------------------------------------
-- 3. Provision the trial at REGISTRATION.
--
--    A trigger on auth.users INSERT fires the instant the account is created,
--    which is what "the trial starts when you register" has to mean. The
--    signup page never has to remember to do anything, and the trial cannot
--    be skipped by signing up and immediately closing the tab.
--
--    The trigger is written to be tolerant: if it cannot write the row it
--    must not abort the signup. get_trial_status() also self-heals, so a
--    missing row is repaired on the next read.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user_trial()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_days integer := public.default_trial_days();
BEGIN
  INSERT INTO public.account_trials (
    user_id, trial_started_at, trial_ends_at, trial_days, status
  )
  VALUES (
    NEW.id,
    NEW.created_at,
    NEW.created_at + make_interval(days => v_days),
    v_days,
    'active'
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Never block an account creation because of the trial bookkeeping.
    RETURN NEW;
END $$;

COMMENT ON FUNCTION public.handle_new_user_trial() IS
  'Fires on auth.users INSERT to start the free trial at registration time.';

DROP TRIGGER IF EXISTS on_auth_user_created_trial ON auth.users;
CREATE TRIGGER on_auth_user_created_trial
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_trial();

-- ---------------------------------------------------------------------------
-- 4. get_trial_status(): the authoritative answer.
--
--    Returns the caller's own trial only. It never exposes another account's
--    row. If the row is missing (an account created before this migration, or
--    a signup whose trigger could not fire) it is provisioned lazily, anchored
--    to the account's real registration time -- so an old account does not
--    get a brand-new 14 days, it gets the trial it was originally entitled
--    to, already expired if that time has passed.
-- ---------------------------------------------------------------------------
-- NOTE: this function is VOLATILE, not STABLE, because it may lazily
-- provision a missing trial row (an INSERT). Postgres rejects writes from a
-- STABLE function. It still returns only the caller's own row.
CREATE OR REPLACE FUNCTION public.get_trial_status()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  registered_at timestamptz;
  v_days integer := public.default_trial_days();
  t public.account_trials;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT created_at INTO registered_at FROM auth.users WHERE id = u;
  IF registered_at IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT * INTO t FROM public.account_trials WHERE user_id = u;

  -- Self-heal: no trial row yet. Provision it from the registration time.
  IF NOT FOUND THEN
    BEGIN
      INSERT INTO public.account_trials (
        user_id, trial_started_at, trial_ends_at, trial_days, status
      )
      VALUES (
        u,
        registered_at,
        registered_at + make_interval(days => v_days),
        v_days,
        'active'
      )
      ON CONFLICT (user_id) DO NOTHING;

      SELECT * INTO t FROM public.account_trials WHERE user_id = u;
    EXCEPTION
      WHEN OTHERS THEN
        -- Read-only fallback: still report a truthful trial window.
        t.user_id := u;
        t.trial_started_at := registered_at;
        t.trial_ends_at := registered_at + make_interval(days => v_days);
        t.trial_days := v_days;
        t.status := 'active';
    END;
  END IF;

  -- An 'active' trial whose window has closed becomes 'expired'.
  IF t.status = 'active' AND t.trial_ends_at <= now() THEN
    t.status := 'expired';
  END IF;

  RETURN jsonb_build_object(
    'status', t.status,
    'trial_days', t.trial_days,
    'trial_started_at', t.trial_started_at,
    'trial_ends_at', t.trial_ends_at,
    -- Whole days left, floored at 0. The day the trial starts counts as a
    -- full day, so a fresh signup sees the full length.
    'days_remaining', GREATEST(
      0,
      ceil(EXTRACT(EPOCH FROM (t.trial_ends_at - now())) / 86400.0)::int
    ),
    'registered_at', registered_at
  );
END $$;

REVOKE ALL ON FUNCTION public.get_trial_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_trial_status() TO authenticated;

COMMENT ON FUNCTION public.get_trial_status() IS
  'The calling account''s free trial: status, total days, and days remaining. The authoritative countdown for the UI.';

-- ---------------------------------------------------------------------------
-- 5. Backfill existing accounts.
--
--    Every account that already exists gets a trial row anchored to its own
--    registration timestamp. This is an INSERT into a brand-new table only;
--    no existing table is read or modified. An account registered long ago
--    therefore comes back as 'expired', which is the truthful answer.
-- ---------------------------------------------------------------------------
INSERT INTO public.account_trials (
  user_id, trial_started_at, trial_ends_at, trial_days, status
)
SELECT
  au.id,
  au.created_at,
  au.created_at + make_interval(days => public.default_trial_days()),
  public.default_trial_days(),
  CASE
    WHEN au.created_at + make_interval(days => public.default_trial_days()) <= now()
      THEN 'expired'
    ELSE 'active'
  END
FROM auth.users au
ON CONFLICT (user_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 6. Keep `status` honest over time.
--
--    The trigger only fires at registration, so a trial that passes its end
--    date while the app is closed would otherwise still read 'active'. This
--    This function refreshes it. get_trial_status() performs the same
--    transition in-memory for the caller's own row (see above); this
--    function additionally sweeps every account, so it is meant to be run
--    periodically (e.g. by pg_cron) or before a bulk report.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_expired_trials()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  n integer;
BEGIN
  UPDATE public.account_trials
  SET status = 'expired', updated_at = now()
  WHERE status = 'active' AND trial_ends_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.refresh_expired_trials() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refresh_expired_trials() TO service_role;

COMMENT ON FUNCTION public.refresh_expired_trials() IS
  'Marks trials whose window has closed as expired. Returns the number of rows updated.';
