/*
# Restore table-level INSERT for the public signup form and guard `notified_at` with RLS

## Why this migration exists

`20261223140000_pilot_lead_notifications.sql` granted the public roles INSERT
on `public.signups` at the *column* level only:

    REVOKE INSERT, ... FROM anon, authenticated;
    GRANT INSERT (business_name, email, team_size, industry, honeypot) TO anon, authenticated;

That is correct at the SQL layer, but it breaks PostgREST. The REST API
checks table-level privileges before it ever looks at column-level grants, so
the public form failed with:

    42501 permission denied for table signups

The original table migration (`20261203021134_create_signups.sql`) granted
table-level INSERT, and that grant is what PostgREST requires.

## The fix

Restore the table-level INSERT grant and move the "the public form must not be
able to mark its own row as notified" rule from the GRANT layer to the RLS
layer, using a `WITH CHECK` constraint on the INSERT policy.

RLS `WITH CHECK` is the right tool here because it is evaluated on the *new*
row after any defaults are applied, so it catches a client that supplies
`notified_at` explicitly as well as one that does not. A column-level grant
cannot express that rule at all: Postgres grants INSERT on a column only when
that column is named in the statement, so the column grant approach relies on
the client simply not naming the column.

## Rules enforced here

1. `anon` and `authenticated` may INSERT rows into `public.signups`.
2. A public INSERT may not set `notified_at`. It must be left NULL so the
   delivery trigger can claim it.
3. The public roles still get no SELECT, UPDATE or DELETE, so a visitor can
   neither read the notification state of other rows nor write it.
4. `service_role` keeps full access for the Edge Function.
*/

-- ---------------------------------------------------------------------------
-- 1. Table-level privileges
-- ---------------------------------------------------------------------------

-- PostgREST needs a table-level INSERT grant; column-level grants alone are
-- rejected with "permission denied for table signups".
GRANT INSERT ON public.signups TO anon, authenticated;

-- The public roles must not be able to read, change or delete rows.
REVOKE SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public.signups FROM anon, authenticated;

-- service_role needs to read the row and set the delivery flag.
GRANT SELECT, UPDATE ON public.signups TO service_role;

-- ---------------------------------------------------------------------------
-- 2. RLS: forbid the public form from claiming its own row as notified
-- ---------------------------------------------------------------------------

-- `notified_at IS NULL` is the whole rule. It rejects a client that tries to
-- set the flag itself, and it accepts the normal case where the column is
-- simply omitted (Postgres fills in the NULL default).
--
-- Note this replaces the previous unconditional `WITH CHECK (true)` policy.
DROP POLICY IF EXISTS "anon_insert_signups" ON public.signups;

CREATE POLICY "anon_insert_signups" ON public.signups
FOR INSERT
TO anon, authenticated
WITH CHECK (notified_at IS NULL);

COMMENT ON POLICY "anon_insert_signups" ON public.signups IS
  'Public signup form: anon and authenticated may insert a row, but may not set notified_at themselves.';
