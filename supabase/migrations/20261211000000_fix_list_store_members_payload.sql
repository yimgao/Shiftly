-- =============================================================================
-- 20261211000000_fix_list_store_members_payload.sql
--
-- BUG (live): the multi-store client (src/pages/StoreSettings.tsx) expects
-- list_store_members() to return rows shaped { user_id, email, role } -- the
-- shape produced by 20261205120000_multi_store_membership.sql.
--
-- But 20261205150000_store_scoped_permissions.sql REPLACED that function with
-- a jsonb version that returns { member_user_id, owner_user_id, role,
-- created_at }. Two consequences in production:
--
--   1. member.user_id is undefined -> React keys are undefined and the
--      "Remove" button can never match a member (remove() bails out early
--      because member.user_id is undefined, so the confirm button never
--      renders).
--   2. member.email is undefined -> the members list renders blank names.
--
-- There is no profiles table in this project and the client cannot read
-- auth.users directly, so the email has to be joined in server-side.
--
-- FIX: keep the jsonb array return type (existing callers use
-- jsonb_array_length(list_store_members())), but restore the client-expected
-- keys inside each element: user_id, email, role, created_at.
--
-- The m15 hardening is kept: the store being administered is the caller's
-- ACTIVE store (active_store_owner()), and the caller must be a member of it.
-- member_user_id / owner_user_id are ALSO retained alongside the restored
-- keys so that no existing consumer loses information.
-- =============================================================================

DROP FUNCTION IF EXISTS public.list_store_members();

CREATE FUNCTION public.list_store_members()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  -- The store being administered is the caller's ACTIVE store, and the
  -- caller must actually be a member of it.
  owner := public.active_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'not_a_store_member'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_memberships sm
    WHERE sm.member_user_id = u AND sm.owner_user_id = owner
  ) THEN
    RAISE EXCEPTION 'not_a_store_member';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'user_id',       sm.member_user_id,   -- client-facing key (restored)
        'email',         au.email,            -- client-facing key (restored)
        'role',          sm.role,
        'created_at',    sm.created_at,
        'member_user_id', sm.member_user_id,  -- kept for existing consumers
        'owner_user_id',  sm.owner_user_id    -- kept for existing consumers
      )
      ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
    )
    FROM public.store_memberships sm
    JOIN auth.users au ON au.id = sm.member_user_id
    WHERE sm.owner_user_id = owner
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.list_store_members() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_store_members() TO authenticated;
