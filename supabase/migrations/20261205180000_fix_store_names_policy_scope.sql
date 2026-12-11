-- =============================================================================
-- 20261205180000_fix_store_names_policy_scope.sql
--
-- The policy "store_names_read_members" was created without an explicit FOR
-- clause, which in Postgres means cmd = ALL. Because Postgres OR's permissive
-- policies together, that policy alone granted every store member INSERT,
-- UPDATE and DELETE on public.store_names -- so a Manager could rename the
-- store they manage. The policy name and the paired "store_names_write_owner"
-- policy both say "read"/"write", so the intent was clearly read-only.
--
-- Fix: recreate the read policy as FOR SELECT.
-- =============================================================================

DROP POLICY IF EXISTS "store_names_read_members" ON public.store_names;

CREATE POLICY "store_names_read_members" ON public.store_names
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.store_memberships sm
      WHERE sm.owner_user_id = store_names.owner_user_id
        AND sm.member_user_id = auth.uid()
    )
  );

-- Write: only the store owner may set the name. Recreated as FOR ALL so the
-- existing INSERT/UPDATE/DELETE behaviour for the owner is unchanged.
DROP POLICY IF EXISTS "store_names_write_owner" ON public.store_names;

CREATE POLICY "store_names_write_owner" ON public.store_names
  FOR ALL
  TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());
