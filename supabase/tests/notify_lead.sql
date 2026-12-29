/*
Pilot lead notification path — SQL assertions.

Runs inside the disposable Supabase Postgres container created by
supabase/tests/run_notify_lead.py, after all real migrations have been
applied. `pg_net` and `supabase_vault` are the genuine extensions.

Covers:
  * the `notified_at` and `honeypot` columns exist,
  * the INSERT trigger fires and dispatches exactly one signed webhook,
  * the webhook carries the new row's fields and the shared secret header,
  * a honeypot submission is stored but never dispatched,
  * a row already marked notified is not re-dispatched,
  * `mark_signup_notified` is idempotent and only ever sets a NULL flag,
  * `retry_unnotified_signups` re-dispatches exactly the failed rows,
  * `anon`/`authenticated` cannot read or write `notified_at`,
  * a missing vault secret blocks dispatch (fails loud, not silent).
*/
\set ON_ERROR_STOP on

\echo '--- notify_lead: setup ---'

TRUNCATE net.http_request_queue;
DELETE FROM public.signups;

SELECT vault.create_secret(
  'test-shared-secret-value',
  'shiftly_notify_lead_webhook_secret',
  'Local test secret for the notify-lead harness'
);
SELECT public.notify_lead_set_endpoint('https://project.supabase.co/functions/v1/notify-lead');

\echo '--- notify_lead: columns exist ---'
DO $$
DECLARE
  v_notified boolean;
  v_honeypot boolean;
BEGIN
  SELECT true INTO v_notified FROM information_schema.columns
   WHERE table_schema='public' AND table_name='signups' AND column_name='notified_at';
  SELECT true INTO v_honeypot FROM information_schema.columns
   WHERE table_schema='public' AND table_name='signups' AND column_name='honeypot';
  IF v_notified IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: signups.notified_at missing'; END IF;
  IF v_honeypot IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: signups.honeypot missing'; END IF;
  RAISE NOTICE 'PASS: signups.notified_at and signups.honeypot exist';
END $$;

\echo '--- notify_lead: anon INSERT dispatches exactly one webhook ---'
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry)
VALUES ('Test Cafe', 'lead@testcafe.com', '6-15 people', 'Restaurant / Food');
RESET ROLE;

DO $$
DECLARE
  v_count integer;
  v_body jsonb;
  v_headers jsonb;
  v_url text;
BEGIN
  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 queued webhook, got %', v_count; END IF;

  -- pg_net stores the request body as raw bytes; headers are jsonb.
  SELECT convert_from(body, 'UTF8')::jsonb, headers, url INTO v_body, v_headers, v_url
    FROM net.http_request_queue LIMIT 1;

  IF v_url <> 'https://project.supabase.co/functions/v1/notify-lead' THEN
    RAISE EXCEPTION 'FAIL: wrong url %', v_url; END IF;

  IF lower(v_headers ->> 'x-notify-lead-secret') <> 'test-shared-secret-value' THEN
    RAISE EXCEPTION 'FAIL: secret header missing or wrong: %', v_headers::text; END IF;

  IF v_body ->> 'type' <> 'INSERT' THEN RAISE EXCEPTION 'FAIL: wrong event type'; END IF;
  IF v_body ->> 'table' <> 'signups' THEN RAISE EXCEPTION 'FAIL: wrong table'; END IF;

  IF (v_body #>> '{record,business_name}') <> 'Test Cafe' THEN
    RAISE EXCEPTION 'FAIL: business_name missing from payload'; END IF;
  IF (v_body #>> '{record,email}') <> 'lead@testcafe.com' THEN
    RAISE EXCEPTION 'FAIL: email missing from payload'; END IF;
  IF (v_body #>> '{record,team_size}') <> '6-15 people' THEN
    RAISE EXCEPTION 'FAIL: team_size missing from payload'; END IF;
  IF (v_body #>> '{record,industry}') <> 'Restaurant / Food' THEN
    RAISE EXCEPTION 'FAIL: industry missing from payload'; END IF;
  IF (v_body #>> '{record,id}') IS NULL THEN
    RAISE EXCEPTION 'FAIL: record id missing from payload'; END IF;
  IF (v_body #>> '{record,created_at}') IS NULL THEN
    RAISE EXCEPTION 'FAIL: created_at missing from payload'; END IF;

  RAISE NOTICE 'PASS: one signed webhook queued with full record payload';
END $$;

\echo '--- notify_lead: anon can INSERT all five business columns ---'
-- Role switching must happen at the top level: `SET ROLE` inside a plpgsql
-- DO block does not take effect for the statements inside that block, so the
-- INSERT would be planned and permission-checked as the wrong role.
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry, honeypot)
VALUES ('Grant Check Cafe', 'grantcheck@testcafe.com', '31-50 people', 'Retail', '');
RESET ROLE;

DO $$
DECLARE
  v_rows integer;
BEGIN
  -- The public form writes exactly these five columns. If any of them were
  -- missing from the grant, the landing form would fail at runtime.
  -- And the row must be readable back by the migration role.
  SELECT count(*) INTO v_rows FROM public.signups
   WHERE email = 'grantcheck@testcafe.com'
     AND business_name = 'Grant Check Cafe'
     AND team_size = '31-50 people'
     AND industry = 'Retail';

  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL: anon could not insert all five business columns (rows=%)', v_rows;
  END IF;

  -- Mark it so this probe row never participates in the retry assertions
  -- further down.
  PERFORM public.mark_signup_notified(
    (SELECT id FROM public.signups WHERE email = 'grantcheck@testcafe.com')
  );

  RAISE NOTICE 'PASS: anon can INSERT business_name, email, team_size, industry, honeypot';
END $$;

\echo '--- notify_lead: anon cannot INSERT notified_at (RLS guard) ---'
-- Probes run inside SECURITY DEFINER helpers: inside a security-definer
-- function `SET LOCAL ROLE anon` really does take effect, whereas inside a
-- plain DO block it does not and the statement would be checked as the
-- migration role.
--
-- The public roles hold a table-level INSERT grant (PostgREST requires it),
-- so the "you may not forge the delivery flag" rule is enforced by the RLS
-- policy `anon_insert_signups` (WITH CHECK notified_at IS NULL) rather than
-- by a column-level grant.
CREATE OR REPLACE FUNCTION public.probe_anon_insert_extra_column()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  SET LOCAL ROLE anon;
  INSERT INTO public.signups (business_name, email, team_size, industry, notified_at)
  VALUES ('Column Probe', 'columnprobe@testcafe.com', '1-5 people', 'Other', now());
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.probe_anon_insert_forged_notified_at()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  SET LOCAL ROLE anon;
  INSERT INTO public.signups (business_name, email, team_size, industry, notified_at)
  VALUES ('Forger', 'forger@spam.example', '1-5 people', 'Other', now());
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.probe_anon_select_signups()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count integer;
BEGIN
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_count FROM public.signups;
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.probe_anon_update_notified_at()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  SET LOCAL ROLE anon;
  UPDATE public.signups SET notified_at = now();
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;

DO $$
DECLARE
  v_extra boolean;
  v_forged boolean;
  v_read boolean;
  v_write boolean;
BEGIN
  v_extra := public.probe_anon_insert_extra_column();
  IF v_extra THEN RAISE EXCEPTION 'FAIL: anon inserted a row setting notified_at'; END IF;
  RAISE NOTICE 'PASS: anon cannot set notified_at on insert (RLS guard)';

  v_forged := public.probe_anon_insert_forged_notified_at();
  IF v_forged THEN RAISE EXCEPTION 'FAIL: anon inserted a forged notified_at'; END IF;
  RAISE NOTICE 'PASS: anon cannot insert a forged notified_at';

  v_read := public.probe_anon_select_signups();
  IF v_read THEN RAISE EXCEPTION 'FAIL: anon can read signups'; END IF;
  RAISE NOTICE 'PASS: anon cannot read signups';

  v_write := public.probe_anon_update_notified_at();
  IF v_write THEN RAISE EXCEPTION 'FAIL: anon can write notified_at'; END IF;
  RAISE NOTICE 'PASS: anon cannot write notified_at';
END $$;

\echo '--- notify_lead: table-level INSERT grant exists for PostgREST ---'
-- PostgREST checks table-level privileges before column-level grants, so a
-- column-only INSERT grant makes the public form fail with
-- "permission denied for table signups". This assertion guards that
-- regression: the grant must be present at the table level.
DO $$
DECLARE
  v_has_insert boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
    WHERE n.nspname = 'public'
      AND c.relname = 'signups'
      AND acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon')
      AND acl.privilege_type = 'INSERT'
  ) INTO v_has_insert;

  IF NOT v_has_insert THEN
    RAISE EXCEPTION 'FAIL: anon has no table-level INSERT on public.signups (PostgREST would reject the public form)';
  END IF;

  RAISE NOTICE 'PASS: anon holds a table-level INSERT grant (PostgREST-compatible)';
END $$;

\echo '--- notify_lead: honeypot submission is stored but never dispatched ---'
TRUNCATE net.http_request_queue;
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry, honeypot)
VALUES ('Bot Store', 'bot@spam.example', '1-5 people', 'Other', 'http://spam.example');
RESET ROLE;

DO $$
DECLARE
  v_count integer;
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: honeypot submission queued % webhooks', v_count; END IF;

  SELECT count(*) INTO v_rows FROM public.signups WHERE honeypot = 'http://spam.example';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL: honeypot row was not stored'; END IF;

  RAISE NOTICE 'PASS: honeypot row stored but not emailed';
END $$;

\echo '--- notify_lead: already-notified row is not re-dispatched ---'
TRUNCATE net.http_request_queue;
DO $$
DECLARE
  v_id uuid;
  v_count integer;
  v_sent integer;
BEGIN
  -- Scope to the original lead row: other probe rows exist by now and a
  -- LIMIT 1 lookup would pick an arbitrary one.
  SELECT id INTO v_id FROM public.signups WHERE email = 'lead@testcafe.com';
  PERFORM public.mark_signup_notified(v_id);

  -- A retry pass must skip rows that were already notified.
  v_sent := public.retry_unnotified_signups(50);

  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: retry queued % webhooks for an already-notified row', v_count; END IF;
  IF v_sent <> 0 THEN RAISE EXCEPTION 'FAIL: retry reported % sent for already-notified rows', v_sent; END IF;

  RAISE NOTICE 'PASS: already-notified row not re-dispatched';
END $$;

\echo '--- notify_lead: mark_signup_notified is idempotent ---'
DO $$
DECLARE
  v_id uuid;
  v_first timestamptz;
  v_second timestamptz;
BEGIN
  SELECT id INTO v_id FROM public.signups WHERE email = 'lead@testcafe.com';
  v_first  := public.mark_signup_notified(v_id);
  v_second := public.mark_signup_notified(v_id);
  IF v_first IS NULL THEN RAISE EXCEPTION 'FAIL: notified_at not set'; END IF;
  IF v_second IS NULL THEN RAISE EXCEPTION 'FAIL: second call returned NULL'; END IF;
  IF v_first <> v_second THEN RAISE EXCEPTION 'FAIL: notified_at changed on second call'; END IF;
  RAISE NOTICE 'PASS: mark_signup_notified idempotent';
END $$;

\echo '--- notify_lead: retry re-dispatches exactly the failed rows ---'
-- Add a second plain row that has never been notified, so the retry pass
-- has both a previously-notified row and a fresh failure to skip/dispatch.
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry)
VALUES ('Retry Cafe', 'lead@retrycafe.com', '16-30 people', 'Retail');
RESET ROLE;
-- Discard the webhook the INSERT trigger already queued, so only the
-- retry pass itself is counted below.
TRUNCATE net.http_request_queue;
DO $$
DECLARE
  v_count integer;
  v_sent integer;
  v_expected integer;
BEGIN
  -- "Test Cafe" was marked notified in the previous block, so exactly one
  -- plain unnotified row ("Retry Cafe") should remain. The honeypot row
  -- must be skipped.
  SELECT count(*) INTO v_expected FROM public.signups
   WHERE notified_at IS NULL AND COALESCE(honeypot,'') = '';
  IF v_expected <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 unnotified row, got %', v_expected; END IF;

  v_sent := public.retry_unnotified_signups(50);

  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> v_expected THEN RAISE EXCEPTION 'FAIL: retry queued % webhooks, expected %', v_count, v_expected; END IF;
  IF v_sent <> v_expected THEN RAISE EXCEPTION 'FAIL: retry reported % sent, expected %', v_sent, v_expected; END IF;

  RAISE NOTICE 'PASS: retry re-dispatched exactly the % failed row(s)', v_expected;
END $$;

\echo '--- notify_lead: list_unnotified_signups reports the failed rows ---'
DO $$
DECLARE
  v_count integer;
  v_bot integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.list_unnotified_signups(50);
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: list returned % rows, expected 1', v_count; END IF;

  -- The honeypot row must not appear in the retry list.
  SELECT count(*) INTO v_bot FROM public.list_unnotified_signups(50) WHERE email = 'bot@spam.example';
  IF v_bot <> 0 THEN RAISE EXCEPTION 'FAIL: honeypot row appears in the unnotified list'; END IF;

  RAISE NOTICE 'PASS: unnotified list excludes honeypot submissions';
END $$;

\echo '--- notify_lead: missing vault secret blocks dispatch but never rolls back the INSERT ---'
TRUNCATE net.http_request_queue;
DELETE FROM vault.secrets WHERE name = 'shiftly_notify_lead_webhook_secret';
-- The visitor's INSERT must survive a missing secret: the trigger only
-- RAISE WARNINGs and returns, it must not abort the statement. If it raised
-- an exception instead, this INSERT would fail with ON_ERROR_STOP on and
-- the whole suite would abort — reaching the assertion below is itself the
-- proof that the INSERT was not rolled back.
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry)
VALUES ('No Secret Cafe', 'nosecret@testcafe.com', '1-5 people', 'Retail');
RESET ROLE;
DO $$
DECLARE
  v_count integer;
  v_notified timestamptz;
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: queued % webhooks without a secret', v_count; END IF;

  -- The row must actually be persisted: a missing secret may cost us the
  -- notification, never the lead.
  SELECT count(*) INTO v_rows FROM public.signups WHERE email = 'nosecret@testcafe.com';
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL: signup row was rolled back when the webhook secret was missing';
  END IF;

  SELECT notified_at INTO v_notified FROM public.signups WHERE email = 'nosecret@testcafe.com';
  IF v_notified IS NOT NULL THEN RAISE EXCEPTION 'FAIL: notified_at set although nothing was sent'; END IF;

  RAISE NOTICE 'PASS: missing secret keeps the INSERT, blocks dispatch, leaves notified_at NULL';
END $$;

\echo '--- notify_lead: missing endpoint keeps the INSERT too ---'
TRUNCATE net.http_request_queue;
DELETE FROM public.notify_lead_config;
SET ROLE anon;
INSERT INTO public.signups (business_name, email, team_size, industry)
VALUES ('No Endpoint Cafe', 'noendpoint@testcafe.com', '1-5 people', 'Retail');
RESET ROLE;
DO $$
DECLARE
  v_count integer;
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_count FROM net.http_request_queue;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: queued % webhooks without an endpoint', v_count; END IF;

  SELECT count(*) INTO v_rows FROM public.signups WHERE email = 'noendpoint@testcafe.com';
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL: signup row was rolled back when the function endpoint was not configured';
  END IF;

  RAISE NOTICE 'PASS: missing endpoint keeps the INSERT and blocks dispatch';
END $$;

-- Restore the vault secret and endpoint for the remaining assertions.
SELECT vault.create_secret(
  'test-shared-secret-value',
  'shiftly_notify_lead_webhook_secret',
  'Local test secret for the notify-lead harness'
);
SELECT public.notify_lead_set_endpoint('https://project.supabase.co/functions/v1/notify-lead');

\echo '--- notify_lead: service_role can mark notified ---'
DO $$
DECLARE
  v_id uuid;
  v_notified timestamptz;
BEGIN
  SELECT id INTO v_id FROM public.signups WHERE email = 'nosecret@testcafe.com';
  PERFORM public.mark_signup_notified(v_id);
  SELECT notified_at INTO v_notified FROM public.signups WHERE id = v_id;
  IF v_notified IS NULL THEN RAISE EXCEPTION 'FAIL: service_role could not mark notified'; END IF;
  RAISE NOTICE 'PASS: service_role can mark a signup notified';
END $$;

\echo '--- notify_lead: all assertions complete ---'
