-- Tighten table-level privileges on the store's business tables.
--
-- STATUS: LOCAL / QA ONLY. This migration has NOT been applied to production.
-- Production application requires the user's explicit approval and a backup
-- first (production project ref wyxndyrlhjnrsckpemzo is in active use).
--
-- Why this exists
-- --------------
-- Production grants `authenticated` ALL on the business tables, which includes
-- REFERENCES, TRIGGER and TRUNCATE:
--
--   TRUNCATE  -- bypasses RLS entirely. A store owner could empty the
--                employees / shifts / checklist tables of their own store
--                without passing any row-level policy, and the delete would
--                not be visible to any RLS check or audit trail.
--   REFERENCES -- allows a store owner's row to be referenced as a foreign
--                key target, which can block cleanup of other rows.
--   TRIGGER   -- allows creating triggers that run arbitrary code in the
--                database with the privileges of the table owner.
--
-- The application never needs any of the three. Every legitimate write goes
-- through the normal SELECT / INSERT / UPDATE / DELETE path, which is fully
-- governed by the `store_members_access` RLS policy. Removing these three
-- privileges removes a path that bypasses RLS without removing any capability
-- the app uses.
--
-- `anon` gets ALL on the same tables in production. Those grants are inert
-- (every RLS policy on these tables is scoped to `authenticated`, so an `anon`
-- statement matches zero rows), but they are not needed for anything: the
-- employee staff portal authenticates with a per-employee access token and
-- reads exclusively through SECURITY DEFINER RPCs --
--
--   get_staff_portal_data(text, text, date)
--   complete_staff_checklist_item(text, uuid, date, text, text)
--   create_staff_checklist_photo_upload(text, uuid, date)
--
-- Those functions are `SECURITY DEFINER`, so they read the tables as their
-- owner and are unaffected by the caller's table privileges. They keep their
-- EXECUTE grant for `anon`; only `anon`'s *table* privileges go away. The
-- employee portal therefore keeps working while `anon` can no longer read or
-- write business tables directly.
--
-- Verified in the local QA database (2026-12-23): after revoking `anon`'s
-- table privileges, `has_table_privilege('anon','employees','SELECT')` is
-- false, `has_function_privilege('anon','get_staff_portal_data(...)','EXECUTE')`
-- is true, and the staff RPC still executes under `anon` and reaches its own
-- `invalid_access_token` check -- i.e. it passes the permission layer and
-- fails only on the token itself.
--
-- `checklist_monitoring_snapshots` is the application-owned history table
-- introduced by 20261222120000_checklist_monitoring.sql. It is granted only
-- SELECT / INSERT / UPDATE / DELETE to `authenticated` (no TRUNCATE, no
-- REFERENCES, no TRIGGER) and nothing at all to `anon`.
--
-- Nothing here deletes data. These are privilege changes only.

-- ---------------------------------------------------------------------------
-- 1. Strip the RLS-bypassing and DDL-adjacent privileges from `authenticated`.
-- ---------------------------------------------------------------------------
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
  public.employees,
  public.shifts,
  public.checklist_items,
  public.checklist_logs,
  public.checklist_sections,
  public.checklist_assignments,
  public.signups,
  public.store_active,
  public.store_names
FROM authenticated;

-- ---------------------------------------------------------------------------
-- 2. `anon` gets no table privileges at all on the business tables.
--    The employee portal path is RPC-only (see header note).
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.employees,
  public.shifts,
  public.checklist_items,
  public.checklist_logs,
  public.checklist_sections,
  public.checklist_assignments,
  public.signups,
  public.store_active,
  public.store_names
FROM anon;

-- ---------------------------------------------------------------------------
-- 3. The monitoring snapshot table: CRUD for `authenticated`, nothing for `anon`.
--
--    Conditional on purpose. This migration is applied to production ahead of
--    20261222120000_checklist_monitoring.sql, so the snapshot table does not
--    exist there yet and an unconditional REVOKE/GRANT would abort the whole
--    transaction. Guarding with to_regclass() keeps the migration applicable in
--    either order; once the monitoring migration lands, the same statements
--    take effect.
-- ---------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.checklist_monitoring_snapshots') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.checklist_monitoring_snapshots FROM anon;
    REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.checklist_monitoring_snapshots FROM authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.checklist_monitoring_snapshots TO authenticated;
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- 4. The staff RPCs keep their `anon` EXECUTE grant -- the employee portal
--    needs it, and SECURITY DEFINER means it does not need table access.
--    Re-asserted here so that a future blanket REVOKE cannot silently break
--    the employee portal.
-- ---------------------------------------------------------------------------
DO $do$
DECLARE fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'get_staff_portal_data',
        'complete_staff_checklist_item',
        'create_staff_checklist_photo_upload'
      )
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', fn.sig);
  END LOOP;
END
$do$;
