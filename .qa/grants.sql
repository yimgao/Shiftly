-- Grants applied AFTER the migrations run, mirroring what Supabase does:
-- every table in public is readable/writable by the `authenticated` role,
-- and the RPCs are executable by it. RLS still decides which rows are
-- visible — the grants only decide whether the statement is permitted at all.
--
-- This file must stay in step with production's actual ACLs. A grant that
-- production does not have is a grant that lets a bug pass QA unnoticed; a
-- missing grant makes QA fail on something production allows. Both directions
-- were audited against the live database (read-only, 2026-12-22):
--
--   production `authenticated` privileges (as of 2026-12-22):
--     employees / shifts / checklist_items / checklist_logs /
--     checklist_sections / checklist_assignments / signups /
--     store_active / store_names                    ALL (SELECT, INSERT, UPDATE,
--                                                 DELETE, REFERENCES, TRIGGER,
--                                                 TRUNCATE)
--     store_memberships                              SELECT only
--     store_invitations                              NONE  (RPC-only)
--     checklist_photo_uploads                       NONE  (RPC-only)
--
--   production `anon` privileges:
--     employees / shifts / checklist_items / checklist_logs /
--     checklist_sections / checklist_assignments / signups /
--     store_active                                   ALL
--     store_names / store_memberships / store_invitations /
--     checklist_photo_uploads                        NONE
--
-- The `anon` grants are INERT in production: every RLS policy on those
-- tables applies to `authenticated` only, so an `anon` statement matches
-- zero rows (SELECT) or is denied (write).
--
-- The `TRUNCATE` / `REFERENCES` / `TRIGGER` half of `authenticated`'s ALL
-- grant is NOT reproduced here, and `anon` gets NO table privileges at all.
-- That is the deliberate, tested divergence introduced by
-- 20261223120000_tighten_table_privileges.sql, which has NOT been applied to
-- production. See that migration's header for the reasoning and the QA
-- evidence. The two states differ on purpose, so QA proves the tightened
-- surface works before production is asked to adopt it.
--
-- `store_invitations` and `checklist_photo_uploads` are deliberately NOT
-- granted to `authenticated`: migration 20261203050000 revokes them so the
-- invitation token hash and the staff upload tickets can only be reached
-- through their RPCs, never by a direct table read. Granting them here (as
-- this file used to) made QA diverge from production in the unsafe
-- direction and hid the real permission boundary. They are revoked below
-- instead of simply being left out of the GRANT list, so the intent is
-- explicit and survives a future edit to the array above.
DO $do$
DECLARE t text;
BEGIN
  -- Tables where production grants `authenticated` ALL. QA grants the DML
  -- half only: SELECT / INSERT / UPDATE / DELETE. TRUNCATE, REFERENCES and
  -- TRIGGER are withheld to match 20261223120000_tighten_table_privileges.sql.
  FOREACH t IN ARRAY ARRAY[
    'employees','shifts','checklist_items','checklist_logs','checklist_sections',
    'checklist_assignments','signups','store_active','store_names'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
      EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
      -- `anon` holds no table privilege at all. The employee portal reaches
      -- the data through SECURITY DEFINER RPCs, which do not depend on the
      -- caller's table privileges.
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
  END LOOP;
END
$do$;

-- RPC-only tables: `authenticated` gets no table privilege at all, exactly as
-- in production. Their data is reachable only through the SECURITY DEFINER
-- RPCs, which apply their own role checks.
REVOKE ALL ON public.store_invitations FROM anon, authenticated;
REVOKE ALL ON public.checklist_photo_uploads FROM anon, authenticated;
GRANT ALL ON public.store_invitations TO service_role;
GRANT ALL ON public.checklist_photo_uploads TO service_role;

-- Mirror production exactly: `store_memberships` is NOT blanket-granted to
-- `authenticated`. It is SELECT-only, and RLS limits a member to their own
-- rows. Writing membership rows happens exclusively inside SECURITY DEFINER
-- RPCs. (The migration that adds this grant is
-- 20261205170000_membership_read_grants.sql -- granting it here too would
-- hide the very bug that grant fixes.)
REVOKE ALL ON public.store_memberships FROM authenticated;
GRANT SELECT ON public.store_memberships TO authenticated;
GRANT ALL ON public.store_memberships TO service_role;
REVOKE ALL ON public.store_names FROM anon;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Every public function is callable by the authenticated role; the
-- SECURITY DEFINER functions carry their own ownership/role checks.
DO $do$
DECLARE fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.sig);
  END LOOP;
END
$do$;
