-- =============================================================================
-- 20261205160000_get_my_stores_autoprovision.sql
--
-- get_my_stores() is the client's single source of truth for the store list
-- and the caller's role in each store. It previously only READ
-- store_memberships, while get_my_store() was the function that auto-created
-- the owner membership row for a brand new account.
--
-- With the client now reading only get_my_stores(), a fresh signup got an
-- empty list and the app showed "Store unavailable" before the first visit.
--
-- Fix: get_my_stores() provisions the owner membership and the default store
-- name the same way get_my_store() does, and becomes VOLATILE because it
-- now writes.
-- =============================================================================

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

COMMENT ON FUNCTION public.get_my_stores() IS
  'Every store the caller belongs to, with their role in each and the active one flagged. Auto-provisions the owner store for a brand new account.';
