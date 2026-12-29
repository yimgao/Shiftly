/*
# Pilot lead notifications — signups → Edge Function (notify-lead)

Adds an out-of-band notification path for public pilot signups. Before this
change a row landing in `signups` was invisible to the owner; now every
INSERT triggers the `notify-lead` Edge Function, which emails the owner and
auto-replies to the lead.

## 1. `signups.notified_at`
- `notified_at timestamptz` — set only after the notification actually
  succeeded. NULL means "not delivered yet"; a non-NULL value means the
  owner was successfully emailed. Failed rows stay NULL so they can be
  inspected and retried.
- `notified_at` is NOT exposed to the public API. `anon`/`authenticated`
  keep INSERT-only on this table; they can neither read nor write the flag.

## 2. `signups.honeypot`
- Hidden anti-bot field rendered by the landing form. A non-empty value
  means the submission came from a bot: the row is stored (so submissions
  can be counted) but it is never emailed.

## 3. Webhook secret
- The shared secret that authenticates the database → Edge Function hop lives
  in Supabase Vault (`vault.secrets`), never in the repository and never in
  the function source. The trigger reads it at call time.
- The trigger refuses to fire if the secret is missing, so a misconfigured
  project fails loudly instead of silently leaking signups.

## 4. Trigger
- `AFTER INSERT ... FOR EACH ROW` on `signups`.
- Sends the new row to the `notify-lead` function via `pg_net`.
- The trigger is idempotent: it skips rows that are already marked as
  notified, so a re-run or a manual replay does not double-email.
- `pg_net` performs the HTTP request asynchronously, so the INSERT that the
  visitor sees is never delayed or failed by the email provider.

### Why a trigger instead of a Dashboard Database Webhook?
Supabase Database Webhooks are configured in the Dashboard and materialise as
a `supabase_functions` schema, which cannot be created by a migration or by
the CLI — this project has no such schema, and `supabase hooks` is not a
CLI command. A `pg_net` trigger is the version-controlled equivalent: it
fires on the same INSERT, posts to the same Edge Function URL, and carries
the same custom header. The payload shape is deliberately identical to a
Database Webhook's (`{type, table, schema, record}`) and the function accepts
either, so the Dashboard webhook can be swapped in later without touching
the function or the form.

## 5. Grant model
- The trigger function is `SECURITY DEFINER` and owned by the migration
  role, so the anonymous visitor's INSERT still works: the visitor never
  needs `pg_net` or `vault` privileges of their own.
- `anon`/`authenticated` are explicitly denied `notified_at` writes.

## Setup (run once, out of band — not part of this migration)
  1. Put the webhook secret into Vault:
       select vault.create_secret('<random secret>', 'shiftly_notify_lead_webhook_secret');
  2. Deploy the `notify-lead` function and set the matching secret:
       supabase secrets set NOTIFY_LEAD_WEBHOOK_SECRET=...
  3. Point the trigger at the function:
       select notify_lead_set_endpoint('https://<project-ref>.supabase.co/functions/v1/notify-lead');
*/

-- ---------------------------------------------------------------------------
-- 0. Extensions
-- ---------------------------------------------------------------------------
-- pg_net performs the outbound HTTP call from the trigger. It is installed
-- into the `extensions` schema so the Security Advisor does not flag it in
-- `public`. pg_net owns the `net` schema itself.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. notified_at column
-- ---------------------------------------------------------------------------

ALTER TABLE public.signups
  ADD COLUMN IF NOT EXISTS notified_at timestamptz;

COMMENT ON COLUMN public.signups.notified_at IS
  'Timestamp of the last successful pilot notification. NULL = not yet delivered (or delivery failed) and eligible for retry.';

-- ---------------------------------------------------------------------------
-- 1b. Honeypot column
-- ---------------------------------------------------------------------------
-- The landing form renders a hidden field that real visitors never fill in.
-- Bot submissions are stored (so they can be counted) but never emailed.

ALTER TABLE public.signups
  ADD COLUMN IF NOT EXISTS honeypot text;

COMMENT ON COLUMN public.signups.honeypot IS
  'Hidden anti-bot field. Non-empty means a bot submission: stored but never emailed.';

-- The public form must never be able to mark its own row as notified, and it
-- must not be able to read back the notification state of any signup.
--
-- Only a column-level INSERT grant is given. A table-level `GRANT INSERT`
-- would also allow `notified_at` to be supplied by the client, which would
-- let a caller forge "already notified" and suppress its own email.
-- Column-level REVOKE is avoided as well: on a table where a role holds a
-- table-level UPDATE, revoking a single column rewrites the whole grant into
-- per-column grants and can silently drop that role's INSERT privilege.
-- Instead the table grants are restated explicitly below.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, SELECT ON public.signups FROM anon, authenticated;
GRANT INSERT (business_name, email, team_size, industry, honeypot)
  ON public.signups TO anon, authenticated;

-- service_role needs to read the row and set the delivery flag.
GRANT SELECT, UPDATE ON public.signups TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Endpoint configuration
-- ---------------------------------------------------------------------------
-- The function URL is stored in a single-row config table so it can be
-- changed without a migration, and so the trigger never hard-codes an
-- environment URL in the repository.

CREATE TABLE IF NOT EXISTS public.notify_lead_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  function_url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.notify_lead_config IS
  'Configuration for the pilot lead notification path (single row). function_url points at the notify-lead Edge Function.';

ALTER TABLE public.notify_lead_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notify_lead_config FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notify_lead_config TO service_role;

CREATE OR REPLACE FUNCTION public.notify_lead_set_endpoint(p_url text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  INSERT INTO public.notify_lead_config (id, function_url, updated_at)
  VALUES (true, p_url, now())
  ON CONFLICT (id) DO UPDATE
    SET function_url = EXCLUDED.function_url,
        updated_at = now();
$$;

COMMENT ON FUNCTION public.notify_lead_set_endpoint(text) IS
  'Sets the notify-lead Edge Function URL. Callable by service_role / migration role only.';

REVOKE ALL ON FUNCTION public.notify_lead_set_endpoint(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_lead_set_endpoint(text) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Trigger: signups INSERT → notify-lead Edge Function
-- ---------------------------------------------------------------------------

-- Shared helper that dispatches one signup row to the Edge Function.
-- Kept separate from the trigger so the retry path can reuse it.
CREATE OR REPLACE FUNCTION public.notify_lead_dispatch(p_row public.signups)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret text;
  v_url text;
  v_request_id bigint;
BEGIN
  -- Already notified → do not send again.
  IF p_row.notified_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  -- Honeypot guard. The landing form submits a hidden field that humans
  -- never fill in; if it is set, the row is a bot and must not be emailed.
  IF COALESCE(p_row.honeypot, '') <> '' THEN
    RETURN NULL;
  END IF;

  -- Shared secret that authenticates this database → function hop.
  -- supabase_vault's `decrypted_secrets` view exposes
  -- (id, name, description, secret, decrypted_secret, key_id, nonce,
  --  created_at, updated_at) — there is no `expires_at` column, so expiry
  -- is not filterable here.
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name = 'shiftly_notify_lead_webhook_secret';
  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'notify_lead_on_signup_insert: webhook secret missing in vault; signup % not notified', p_row.id;
    RETURN NULL;
  END IF;

  SELECT function_url INTO v_url FROM public.notify_lead_config WHERE id = true;
  IF v_url IS NULL OR v_url = '' THEN
    RAISE WARNING 'notify_lead_on_signup_insert: function endpoint not configured; signup % not notified', p_row.id;
    RETURN NULL;
  END IF;

  -- pg_net sends the request asynchronously, so the visitor's INSERT is
  -- never blocked on the mail provider.
  -- Production signature: net.http_post(url, body, params, headers, timeout).
  SELECT net.http_post(
    url    := v_url,
    body   := jsonb_build_object(
      'type', 'INSERT',
      'table', 'signups',
      'schema', 'public',
      'record', jsonb_build_object(
        'id', p_row.id,
        'business_name', p_row.business_name,
        'email', p_row.email,
        'team_size', p_row.team_size,
        'industry', p_row.industry,
        'honeypot', p_row.honeypot,
        'created_at', p_row.created_at
      )
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Notify-Lead-Secret', v_secret
    )
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

COMMENT ON FUNCTION public.notify_lead_dispatch(public.signups) IS
  'Dispatches one signup row to the notify-lead Edge Function via pg_net. Returns the pg_net request id, or NULL when nothing was sent (already notified, honeypot, missing secret or endpoint).';

REVOKE ALL ON FUNCTION public.notify_lead_dispatch(public.signups) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_lead_dispatch(public.signups) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_lead_on_signup_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public.notify_lead_dispatch(NEW);
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.notify_lead_on_signup_insert() IS
  'Fires on signups INSERT and dispatches a signed webhook to the notify-lead Edge Function. Marks nothing; the function marks notified_at after a successful send.';

DROP TRIGGER IF EXISTS notify_lead_on_signup_insert_trigger ON public.signups;
CREATE TRIGGER notify_lead_on_signup_insert_trigger
AFTER INSERT ON public.signups
FOR EACH ROW
EXECUTE FUNCTION public.notify_lead_on_signup_insert();

-- ---------------------------------------------------------------------------
-- 4. Marking a row as notified (called by the Edge Function after a
--    successful send). Kept as a function so the Edge Function needs only
--    service_role, never direct table UPDATE.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mark_signup_notified(p_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_at timestamptz;
BEGIN
  UPDATE public.signups
     SET notified_at = now()
   WHERE id = p_id
     AND notified_at IS NULL
  RETURNING notified_at INTO v_at;

  RETURN COALESCE(v_at, (SELECT notified_at FROM public.signups WHERE id = p_id));
END;
$$;

COMMENT ON FUNCTION public.mark_signup_notified(uuid) IS
  'Marks a signup row as successfully notified. Idempotent: only sets notified_at when it is still NULL.';

REVOKE ALL ON FUNCTION public.mark_signup_notified(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_signup_notified(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Retry helpers
-- ---------------------------------------------------------------------------
-- A failed send leaves `notified_at` NULL, so the row is still visible as
-- "not notified". These helpers make the failed rows actionable: one to
-- list them, one to re-dispatch them.

CREATE OR REPLACE FUNCTION public.list_unnotified_signups(p_limit integer DEFAULT 50)
RETURNS TABLE (
  id uuid,
  business_name text,
  email text,
  team_size text,
  industry text,
  created_at timestamptz,
  attempts integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT s.id, s.business_name, s.email, s.team_size, s.industry, s.created_at,
         (SELECT count(*)::integer
            FROM public.signups n
           WHERE n.email = s.email AND n.created_at <= s.created_at) AS attempts
    FROM public.signups s
   WHERE s.notified_at IS NULL
     AND COALESCE(s.honeypot, '') = ''
   ORDER BY s.created_at
   LIMIT GREATEST(COALESCE(p_limit, 50), 0);
$$;

COMMENT ON FUNCTION public.list_unnotified_signups(integer) IS
  'Lists signups that never received a notification (notified_at IS NULL), oldest first. Excludes honeypot (bot) submissions.';

REVOKE ALL ON FUNCTION public.list_unnotified_signups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unnotified_signups(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.retry_unnotified_signups(p_limit integer DEFAULT 50)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_row public.signups;
  v_count integer := 0;
  v_sent integer := 0;
BEGIN
  FOR v_row IN
    SELECT s.* FROM public.signups s
     WHERE s.notified_at IS NULL
       AND COALESCE(s.honeypot, '') = ''
     ORDER BY s.created_at
     LIMIT GREATEST(COALESCE(p_limit, 50), 0)
  LOOP
    v_count := v_count + 1;
    IF public.notify_lead_dispatch(v_row) IS NOT NULL THEN
      v_sent := v_sent + 1;
    END IF;
  END LOOP;

  RETURN v_sent;
END;
$$;

COMMENT ON FUNCTION public.retry_unnotified_signups(integer) IS
  'Re-dispatches the webhook for signups that were never notified. Returns how many webhooks were actually sent. Rows stay notified_at IS NULL until a send succeeds, so this is safe to call repeatedly.';

REVOKE ALL ON FUNCTION public.retry_unnotified_signups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_unnotified_signups(integer) TO service_role;
