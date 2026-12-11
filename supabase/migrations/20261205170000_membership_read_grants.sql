-- =============================================================================
-- 20261205170000_membership_read_grants.sql
--
-- `public.store_memberships` had RLS enabled but NO policies and NO grant to
-- `authenticated`. The RLS policy on `public.store_names` is defined as:
--
--   CREATE POLICY "store_names_read_members" ON public.store_names
--     USING (EXISTS (
--       SELECT 1 FROM public.store_memberships sm
--       WHERE sm.owner_user_id = store_names.owner_user_id
--         AND sm.member_user_id = auth.uid()))
--
-- Postgres evaluates that subquery as the *authenticated* role, so it hit
-- "permission denied for table store_memberships" and every direct client
-- read/write of `store_names` failed. In practice only the SECURITY DEFINER
-- RPCs worked (they bypass RLS), which is why the rename button in Store
-- Settings threw "permission denied" in production.
--
-- Fix: grant SELECT to `authenticated` and add a read-only RLS policy so a
-- member can only ever see membership rows for stores they belong to. The
-- write path stays entirely inside the SECURITY DEFINER RPCs, which are the
-- only thing allowed to add/remove members.
--
-- Also revokes the stray `anon` grant on `store_names`: anonymous callers
-- have no business reading store names.
-- =============================================================================

GRANT SELECT ON public.store_memberships TO authenticated;

ALTER TABLE public.store_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_memberships_read_own" ON public.store_memberships;
CREATE POLICY "store_memberships_read_own" ON public.store_memberships
  FOR SELECT
  TO authenticated
  USING (member_user_id = auth.uid());

REVOKE ALL ON public.store_names FROM anon;

COMMENT ON TABLE public.store_memberships IS
  'Store membership: member_user_id is the person, owner_user_id is the store tenant id, role is owner|manager. Members may read their own rows; writes happen only through SECURITY DEFINER RPCs.';
