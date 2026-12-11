-- =============================================================================
-- Shiftly — fix missing 'extensions' schema in search_path
-- =============================================================================
-- 20261205120000_multi_store_membership re-created several SECURITY DEFINER
-- functions with `SET search_path = 'public', 'pg_temp'`. In Supabase,
-- pgcrypto (digest, gen_random_bytes) lives in the `extensions` schema, so
-- `accept_store_invitation` failed with:
--     function digest(text, unknown) does not exist
-- which made it impossible for any manager to accept a store invitation.
--
-- Migration 20261205120000 has been amended in place as well, so fresh
-- installs get the correct path directly. This migration repairs the
-- already-deployed production functions.
-- =============================================================================

CREATE OR REPLACE FUNCTION "public"."current_store_owner"() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
  SELECT coalesce(
    (
      SELECT sa.owner_user_id
      FROM public.store_active sa
      WHERE sa.member_user_id = auth.uid()
    ),
    (
      SELECT sm.owner_user_id
      FROM public.store_memberships sm
      WHERE sm.member_user_id = auth.uid()
      ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
      LIMIT 1
    ),
    auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION "public"."set_active_store"(p_owner_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  m public.store_memberships;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT * INTO m
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u
    AND sm.owner_user_id = p_owner_user_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_a_store_member';
  END IF;

  INSERT INTO public.store_active (member_user_id, owner_user_id)
  VALUES (u, p_owner_user_id)
  ON CONFLICT (member_user_id) DO UPDATE
    SET owner_user_id = EXCLUDED.owner_user_id,
        updated_at = now();

  RETURN jsonb_build_object('owner_user_id', p_owner_user_id, 'role', m.role);
END $$;

CREATE OR REPLACE FUNCTION "public"."get_my_stores"()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  active uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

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
            sm.owner_user_id::text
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

CREATE OR REPLACE FUNCTION "public"."accept_store_invitation"(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  e text;
  confirmed timestamptz;
  i public.store_invitations;
  m public.store_memberships;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT email, confirmed_at INTO e, confirmed
  FROM auth.users WHERE id = u;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF confirmed IS NULL THEN RAISE EXCEPTION 'email_not_confirmed'; END IF;

  SELECT * INTO i
  FROM public.store_invitations
  WHERE token_hash = digest(p_token, 'sha256')
    AND revoked_at IS NULL
    AND accepted_at IS NULL
    AND expires_at > now()
  LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_or_expired_invitation'; END IF;

  IF lower(i.email) <> lower(e) THEN
    RAISE EXCEPTION 'invitation_email_mismatch';
  END IF;

  IF i.owner_user_id = u THEN
    RAISE EXCEPTION 'cannot_join_own_store';
  END IF;

  SELECT * INTO m
  FROM public.store_memberships
  WHERE member_user_id = u
  LIMIT 1;

  IF FOUND AND m.role <> 'owner' THEN
    -- Already a manager somewhere: joining another store is fine, but the
    -- account may only hold one owner membership.
    NULL;
  END IF;

  IF FOUND AND m.role = 'owner' AND m.owner_user_id <> u THEN
    RAISE EXCEPTION 'store_already_assigned';
  END IF;

  -- A joiner may not bring real business data into a store they do not own.
  -- Default checklist templates (auto-seeded for every new account) do not
  -- count: they are configuration, not activity.
  IF EXISTS (SELECT 1 FROM public.employees WHERE user_id = u)
     OR EXISTS (SELECT 1 FROM public.shifts WHERE user_id = u)
     OR EXISTS (SELECT 1 FROM public.checklist_logs WHERE user_id = u)
     OR EXISTS (SELECT 1 FROM public.checklist_assignments WHERE user_id = u)
     OR EXISTS (SELECT 1 FROM public.checklist_photo_uploads WHERE user_id = u) THEN
    RAISE EXCEPTION 'store_already_assigned';
  END IF;

  -- The joiner's own owner membership (if any) must not survive: the store
  -- they are joining becomes their active tenant.
  DELETE FROM public.store_memberships
  WHERE member_user_id = u AND owner_user_id = u AND u <> i.owner_user_id;

  INSERT INTO public.store_memberships (member_user_id, owner_user_id, role)
  VALUES (u, i.owner_user_id, 'manager')
  ON CONFLICT (member_user_id, owner_user_id) DO UPDATE SET role = 'manager';

  UPDATE public.store_invitations
  SET accepted_at = now(), accepted_by = u
  WHERE id = i.id;

  INSERT INTO public.store_active (member_user_id, owner_user_id)
  VALUES (u, i.owner_user_id)
  ON CONFLICT (member_user_id) DO UPDATE
    SET owner_user_id = EXCLUDED.owner_user_id, updated_at = now();

  RETURN jsonb_build_object(
    'owner_user_id', i.owner_user_id,
    'role', 'manager',
    'store_name', coalesce(
      (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = i.owner_user_id),
      i.owner_user_id::text
    )
  );
END $$;

CREATE OR REPLACE FUNCTION "public"."remove_store_member"(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  owner uuid := public.current_store_owner();
BEGIN
  IF owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'owner_only';
  END IF;
  IF p_user_id = owner THEN
    RAISE EXCEPTION 'cannot_remove_owner';
  END IF;
  DELETE FROM public.store_memberships
  WHERE member_user_id = p_user_id AND owner_user_id = owner;
  DELETE FROM public.store_active
  WHERE member_user_id = p_user_id AND owner_user_id = owner;
END $$;

-- Grants are not carried over by CREATE OR REPLACE, so restore them.
GRANT EXECUTE ON FUNCTION public.current_store_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_active_store(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_stores() TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_store_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_store_member(uuid) TO authenticated;
