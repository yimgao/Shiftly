-- =============================================================================
-- Shiftly — human-readable store names
-- =============================================================================
-- Two problems:
--
--   1. A store that was never named renders as its raw UUID
--      (`181356b8-7ebc-429b-87b0-b2f68fb70da6`) in the header, the store
--      switcher and the invitation list. That is noise for the manager.
--
--   2. `public.store_names` was only ever written by the owner from the
--      Store access screen, so a brand new store had no row at all.
--
-- This migration:
--   * seeds a default name for every store that has none, derived from the
--     owner's email so the name is recognisable;
--   * keeps the RPC fallbacks sensible (`My store` rather than a UUID);
--   * lets the owner rename the store at any time (unchanged behaviour).
-- =============================================================================

-- ------------------------------------------------------------------ default name
-- "My store" is the owner-facing default. The owner's email local part is
-- used instead when it is available, because that reads better in a list of
-- stores: "ayla's store".
DO $do$
DECLARE
  r record;
  v_label text;
BEGIN
  FOR r IN
    SELECT DISTINCT sm.owner_user_id
    FROM public.store_memberships sm
    WHERE sm.role = 'owner'
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.store_names sn WHERE sn.owner_user_id = r.owner_user_id
    ) THEN
      SELECT split_part(lower(u.email), '@', 1) INTO v_label
      FROM auth.users u
      WHERE u.id = r.owner_user_id;

      IF v_label IS NULL OR v_label = '' THEN
        v_label := 'my';
      END IF;

      INSERT INTO public.store_names (owner_user_id, name)
      VALUES (r.owner_user_id, v_label || '''s store')
      ON CONFLICT (owner_user_id) DO NOTHING;
    END IF;
  END LOOP;
END
$do$;

-- --------------------------------------------------------------- get_my_stores
CREATE OR REPLACE FUNCTION public.get_my_stores()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  active uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  -- Auto-provision a brand new account, exactly like get_my_store() does.
  -- Without this the list is empty for a fresh signup and the client has no
  -- store to render, which blocks the app before the first visit.
  PERFORM 1 FROM auth.users WHERE id = u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;

  INSERT INTO public.store_memberships(member_user_id, owner_user_id, role)
  VALUES (u, u, 'owner') ON CONFLICT DO NOTHING;

  INSERT INTO public.store_names (owner_user_id, name)
  VALUES (u, coalesce(
    (SELECT split_part(lower(au.email), '@', 1) || '''s store' FROM auth.users au WHERE au.id = u),
    'My store'
  ))
  ON CONFLICT (owner_user_id) DO NOTHING;

  SELECT sa.owner_user_id INTO active
  FROM public.store_active sa
  WHERE sa.member_user_id = u;

  RETURN COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'owner_user_id', sm.owner_user_id,
          'role', sm.role,
          'is_active', (sm.owner_user_id = active),
          'name', coalesce(
            (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = sm.owner_user_id),
            'My store'
          )
        )
        ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
      )
      FROM public.store_memberships sm
      WHERE sm.member_user_id = u
    ),
    '[]'::jsonb
  );
END $$;

REVOKE ALL ON FUNCTION public.get_my_stores() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_stores() TO authenticated;

-- ----------------------------------------------------- list_store_invitations
-- Same payload shape as before (the Store access screen depends on it).
-- Only the search_path is widened so pgcrypto resolves, and the owner-only
-- guard is kept explicit.
CREATE OR REPLACE FUNCTION public.list_store_invitations() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public', 'extensions', 'pg_temp' AS $$
BEGIN
  IF public.get_my_store()->>'role' <> 'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;
  RETURN (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id,
          'email', email,
          'expires_at', expires_at,
          'accepted_at', accepted_at,
          'revoked_at', revoked_at
        ) ORDER BY created_at DESC
      ),
      '[]'::jsonb
    )
    FROM public.store_invitations
    WHERE owner_user_id = auth.uid()
  );
END $$;

REVOKE ALL ON FUNCTION public.list_store_invitations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_store_invitations() TO authenticated;

-- ------------------------------------------------------ get_my_store (legacy)
-- Auto-creates the owner membership for a brand new account. Seed the
-- matching store name at the same time so the store is never nameless.
CREATE OR REPLACE FUNCTION public.get_my_store() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public', 'extensions', 'pg_temp' AS $$
DECLARE
  u uuid := auth.uid();
  m public.store_memberships;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  PERFORM 1 FROM auth.users WHERE id = u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;

  INSERT INTO public.store_memberships(member_user_id, owner_user_id, role)
  VALUES (u, u, 'owner') ON CONFLICT DO NOTHING;

  INSERT INTO public.store_names (owner_user_id, name)
  VALUES (u, coalesce(
    (SELECT split_part(lower(au.email), '@', 1) || '''s store' FROM auth.users au WHERE au.id = u),
    'My store'
  ))
  ON CONFLICT (owner_user_id) DO NOTHING;

  SELECT * INTO STRICT m
  FROM public.store_memberships
  WHERE member_user_id = u AND owner_user_id = u;

  RETURN jsonb_build_object('owner_user_id', m.owner_user_id, 'role', m.role);
END $$;

REVOKE ALL ON FUNCTION public.get_my_store() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_store() TO authenticated;
