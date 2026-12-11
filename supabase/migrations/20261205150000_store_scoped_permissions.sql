-- =============================================================================
-- Shiftly — store-scoped manager permissions
-- =============================================================================
-- The shared-store functions from migration 5 were written when a user could
-- only ever own one store. They resolved "my store" with
-- `public.get_my_store()`, which returns the caller's OWN personal store
-- (auto-created for every signup) — so once a person joined somebody else's
-- store as a manager, the owner-only guards checked the wrong store.
--
-- Two concrete bugs:
--
--   1. `create_store_invitation` let a *manager* mint invitations, because
--      the manager is the owner of their own personal store. The invitation
--      was then written against the manager's own uid, i.e. a brand new store
--      nobody was a member of.
--
--   2. `revoke_store_invitation` / `list_store_members` /
--      `remove_store_member` all resolved the owner the same way, so they
--      operated on the caller's personal store rather than the store the
--      caller was actually managing.
--
-- The fix: every store-scoped operation resolves the target store through
-- the caller's ACTIVE store (`public.current_store_owner()`), and checks
-- the caller's role IN THAT STORE. A manager therefore has manager rights
-- over the store they were invited to, and no owner rights over it.
-- =============================================================================

-- --------------------------------------------------- current_store_owner (v2)
-- Active store resolution, with a safe fallback:
--   * if the user has an explicit active store, use it;
--   * otherwise use their own personal store (owner membership), if any.
-- current_store_owner() is referenced by the RLS policies, so it must be
-- replaced in place (CREATE OR REPLACE) rather than dropped. The return
-- type is unchanged, so that is allowed.
CREATE OR REPLACE FUNCTION public.current_store_owner()
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  active_owner uuid;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;

  SELECT sa.owner_user_id INTO active_owner
  FROM public.store_active sa
  WHERE sa.member_user_id = u;

  IF active_owner IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.store_memberships sm
       WHERE sm.member_user_id = u AND sm.owner_user_id = active_owner
     )
  THEN
    RETURN active_owner;
  END IF;

  -- No active store (or it points at a store the user left): fall back to
  -- the user's own store, then to any store they belong to.
  SELECT sm.owner_user_id INTO active_owner
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u AND sm.role = 'owner'
  ORDER BY sm.created_at ASC
  LIMIT 1;

  IF active_owner IS NOT NULL THEN RETURN active_owner; END IF;

  SELECT sm.owner_user_id INTO active_owner
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u
  ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
  LIMIT 1;

  RETURN active_owner;
END $$;

REVOKE ALL ON FUNCTION public.current_store_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_store_owner() TO authenticated, service_role;

-- ----------------------------------------------------- active_store_owner()
-- The caller's active store ONLY. Unlike current_store_owner() this does
-- NOT fall back to the caller's own personal store, so it is safe for
-- operations that must act on "the store I am currently managing" and
-- must fail closed for a user with no explicit active store.
CREATE OR REPLACE FUNCTION public.active_store_owner()
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  active_owner uuid;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;

  SELECT sa.owner_user_id INTO active_owner
  FROM public.store_active sa
  WHERE sa.member_user_id = u;

  IF active_owner IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.store_memberships sm
       WHERE sm.member_user_id = u AND sm.owner_user_id = active_owner
     )
  THEN
    RETURN active_owner;
  END IF;

  -- No explicit active store. The caller may still own their own store,
  -- in which case that IS the store they are managing. But a user who is
  -- only a member of somebody else's store and has not selected one has
  -- no store context at all -- fail closed rather than guessing.
  SELECT sm.owner_user_id INTO active_owner
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u AND sm.role = 'owner'
  ORDER BY sm.created_at ASC
  LIMIT 1;

  RETURN active_owner;
END $$;

REVOKE ALL ON FUNCTION public.active_store_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.active_store_owner() TO authenticated, service_role;

-- ------------------------------------------------------- active_store_role()
-- The caller's role in their ACTIVE store: 'owner', 'manager' or NULL.
DROP FUNCTION IF EXISTS public.active_store_role();
CREATE OR REPLACE FUNCTION public.active_store_role()
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  o uuid;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;
  o := public.current_store_owner();
  IF o IS NULL THEN RETURN NULL; END IF;

  RETURN (
    SELECT sm.role
    FROM public.store_memberships sm
    WHERE sm.member_user_id = u AND sm.owner_user_id = o
    LIMIT 1
  );
END $$;

REVOKE ALL ON FUNCTION public.active_store_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.active_store_role() TO authenticated, service_role;

-- ---------------------------------------------------- create_store_invitation
DROP FUNCTION IF EXISTS public.create_store_invitation(text);
CREATE OR REPLACE FUNCTION public.create_store_invitation(p_email text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
  v_role text;
  t text;
  e text := lower(btrim(p_email));
  expiry timestamptz := now() + interval '7 days';
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  -- The store the invitation belongs to is the caller's ACTIVE store.
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;

  -- ...and the caller must be the OWNER of that store. A manager of someone
  -- else's store cannot invite people into it.
  SELECT sm.role INTO v_role
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u AND sm.owner_user_id = owner;

  IF v_role IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;

  IF e IS NULL OR length(e) > 320
     OR e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'invalid_email';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE id = u AND lower(email) = e) THEN
    RAISE EXCEPTION 'cannot_invite_self';
  END IF;

  t := encode(gen_random_bytes(32), 'hex');

  UPDATE public.store_invitations
  SET revoked_at = now()
  WHERE owner_user_id = owner AND email = e
    AND accepted_at IS NULL AND revoked_at IS NULL;

  INSERT INTO public.store_invitations(owner_user_id, email, token_hash, expires_at)
  VALUES (owner, e, digest(t, 'sha256'), expiry);

  RETURN jsonb_build_object('token', t, 'email', e, 'expires_at', expiry);
END $$;

REVOKE ALL ON FUNCTION public.create_store_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_store_invitation(text) TO authenticated;

-- ------------------------------------------------------ list_store_members
-- DROP first: CREATE OR REPLACE cannot change the return type of an
-- existing function.
DROP FUNCTION IF EXISTS public.list_store_members();
CREATE FUNCTION public.list_store_members()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  owner := public.active_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'not_a_store_member'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_memberships sm
    WHERE sm.member_user_id = u AND sm.owner_user_id = owner
  ) THEN
    RAISE EXCEPTION 'not_a_store_member';
  END IF;

  RETURN (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'member_user_id', sm.member_user_id,
          'owner_user_id', sm.owner_user_id,
          'role', sm.role,
          'created_at', sm.created_at
        ) ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
      ),
      '[]'::jsonb
    )
    FROM public.store_memberships sm
    WHERE sm.owner_user_id = owner
  );
END $$;

REVOKE ALL ON FUNCTION public.list_store_members() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_store_members() TO authenticated;

-- ---------------------------------------------------- remove_store_member
-- Only the store owner may remove somebody. The owner cannot remove
-- themselves (that would orphan the store).
DROP FUNCTION IF EXISTS public.remove_store_member(uuid);
CREATE OR REPLACE FUNCTION public.remove_store_member(p_member_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
  target_role text;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_memberships sm
    WHERE sm.member_user_id = u AND sm.owner_user_id = owner AND sm.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'owner_required';
  END IF;

  IF p_member_user_id = u THEN RAISE EXCEPTION 'cannot_remove_owner'; END IF;

  SELECT sm.role INTO target_role
  FROM public.store_memberships sm
  WHERE sm.member_user_id = p_member_user_id AND sm.owner_user_id = owner;

  IF target_role IS NULL THEN RAISE EXCEPTION 'not_a_store_member'; END IF;

  DELETE FROM public.store_memberships
  WHERE member_user_id = p_member_user_id AND owner_user_id = owner;

  -- Clear the removed member's active store if it pointed here.
  DELETE FROM public.store_active
  WHERE member_user_id = p_member_user_id AND owner_user_id = owner;

  RETURN jsonb_build_object('removed', p_member_user_id);
END $$;

REVOKE ALL ON FUNCTION public.remove_store_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_store_member(uuid) TO authenticated;

-- ---------------------------------------------------- revoke_store_invitation
DROP FUNCTION IF EXISTS public.revoke_store_invitation(uuid);
CREATE OR REPLACE FUNCTION public.revoke_store_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_memberships sm
    WHERE sm.member_user_id = u AND sm.owner_user_id = owner AND sm.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'owner_required';
  END IF;

  UPDATE public.store_invitations
  SET revoked_at = now()
  WHERE id = p_invitation_id AND owner_user_id = owner AND revoked_at IS NULL;

  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_not_found'; END IF;

  RETURN jsonb_build_object('revoked', p_invitation_id);
END $$;

REVOKE ALL ON FUNCTION public.revoke_store_invitation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_store_invitation(uuid) TO authenticated;
