-- =============================================================================
-- Shiftly — multi-store membership + multi-manager support
-- =============================================================================
-- Goal: two managers can view and edit the SAME store's schedule, each with
-- their own account. A user may belong to several stores and switch between
-- them. Employee links (/staff/:token) are untouched.
--
-- Design notes
-- ------------
-- The tenant key of every business row stays `owner_user_id` (the store's
-- identity). Memberships map a person to a store. So both managers resolve to
-- the same `owner_user_id` and therefore see the same employees / shifts /
-- checklist rows.
--
-- `store_memberships` currently has PK (member_user_id), which caps a person
-- at exactly one store. We widen it to (member_user_id, owner_user_id) so one
-- account can hold several memberships.
--
-- RLS needs to know WHICH store the request is scoped to. We do not trust a
-- client-supplied claim, so the active store is recorded server-side in
-- `store_active` (one row per member, updated through a SECURITY DEFINER
-- RPC) and read by `current_store_owner()`.
--
-- The previous guard in accept_store_invitation rejected any joiner that had
-- *any* row in the business tables. But every new account is auto-seeded with
-- a default Opening/Closing checklist (checklist_sections + checklist_items),
-- so that guard made every freshly created account permanently un-joinable.
-- We now only treat genuine activity (employees / shifts / completed checklist
-- logs) as "already has a store of its own".
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Let one account belong to several stores.
-- ---------------------------------------------------------------------------
ALTER TABLE public.store_memberships DROP CONSTRAINT IF EXISTS store_memberships_pkey;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'store_memberships_pkey'
      AND conrelid = 'public.store_memberships'::regclass
  ) THEN
    ALTER TABLE public.store_memberships
      ADD CONSTRAINT store_memberships_pkey PRIMARY KEY (member_user_id, owner_user_id);
  END IF;
END $$;

-- A person may only hold one owner membership (their own store).
CREATE UNIQUE INDEX IF NOT EXISTS store_memberships_single_owner
  ON public.store_memberships (member_user_id)
  WHERE role = 'owner';

-- ---------------------------------------------------------------------------
-- 2. Active-store pointer.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_active (
  member_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_active ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: only the SECURITY DEFINER RPCs below may read it.

COMMENT ON TABLE public.store_active IS
  'Which store a member is currently viewing. Written only via set_active_store(); read by current_store_owner() to scope RLS.';

-- ---------------------------------------------------------------------------
-- 3. current_store_owner(): resolve the caller's active store.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_store_owner() RETURNS uuid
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

COMMENT ON FUNCTION public.current_store_owner() IS
  'Store tenant key for the calling user: their active store if one is set, otherwise their only/first membership, otherwise themselves.';

-- ---------------------------------------------------------------------------
-- 4. set_active_store(): the client records which store it is viewing.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_active_store(p_owner_user_id uuid)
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

REVOKE ALL ON FUNCTION public.set_active_store(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_active_store(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. get_my_stores(): every store this account can open.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_stores()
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

REVOKE ALL ON FUNCTION public.get_my_stores() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_stores() TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. A human-readable name for each store.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_names (
  owner_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_names ENABLE ROW LEVEL SECURITY;

-- Read-only: any member of the store may read its display name.
-- This MUST be FOR SELECT. As a bare policy (cmd = ALL) it would also permit
-- INSERT/UPDATE/DELETE, because Postgres OR's permissive policies together --
-- which would let a manager rename the store.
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

-- Write: only the store owner may set the name.
CREATE POLICY "store_names_write_owner" ON public.store_names
  FOR ALL
  TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE ON public.store_names TO authenticated;
GRANT ALL ON public.store_names TO service_role;

COMMENT ON TABLE public.store_names IS
  'Display name for each store, owned by the store owner (owner_user_id).';

-- ---------------------------------------------------------------------------
-- 7. get_my_store(): keep working, and become side-effect free.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_store() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  m public.store_memberships;
  active uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  PERFORM 1 FROM auth.users WHERE id = u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;

  -- A brand-new account owns a store of its own (its tenant key is its own
  -- user id). Managers keep the membership they were granted.
  INSERT INTO public.store_memberships (member_user_id, owner_user_id, role)
  VALUES (u, u, 'owner')
  ON CONFLICT (member_user_id, owner_user_id) DO NOTHING;

  -- Prefer the store the member is currently viewing.
  SELECT sa.owner_user_id INTO active
  FROM public.store_active sa
  WHERE sa.member_user_id = u;

  SELECT * INTO m
  FROM public.store_memberships sm
  WHERE sm.member_user_id = u
    AND (active IS NULL OR sm.owner_user_id = active)
  ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT * INTO m
    FROM public.store_memberships sm
    WHERE sm.member_user_id = u
    ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_store';
  END IF;

  RETURN jsonb_build_object('owner_user_id', m.owner_user_id, 'role', m.role);
END $$;

-- ---------------------------------------------------------------------------
-- 8. accept_store_invitation(): only real activity blocks a join.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_store_invitation(p_token text)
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

-- ---------------------------------------------------------------------------
-- 9. list_store_members(): show who can open this store.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.list_store_members();

CREATE FUNCTION public.list_store_members()
RETURNS TABLE (user_id uuid, email text, role text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  owner uuid := public.current_store_owner();
BEGIN
  RETURN QUERY
  SELECT sm.member_user_id, au.email, sm.role, sm.created_at
  FROM public.store_memberships sm
  JOIN auth.users au ON au.id = sm.member_user_id
  WHERE sm.owner_user_id = owner
  ORDER BY (sm.role = 'owner') DESC, sm.created_at ASC;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Keep the old single-store guards honest.
--     remove_store_member must not be able to remove the owner.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_store_member(p_user_id uuid)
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
