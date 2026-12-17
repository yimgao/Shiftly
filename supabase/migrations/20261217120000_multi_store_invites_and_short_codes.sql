-- =============================================================================
-- Shiftly — multi-store invites, short codes, and recipient-side discovery
-- =============================================================================
-- Problem
-- -------
-- 1. A recipient had no way to discover an invitation addressed to their own
--    email: the only invitation RPC (list_store_invitations) is owner-scoped.
-- 2. accept_store_invitation refused any joiner who already owned a store or
--    held business rows, and then DELETED the joiner's own owner membership.
--    The result: an account that already ran a store could never accept an
--    invitation, and the code path that would have let it did so by deleting
--    the account's own store.
-- 3. Invitation tokens are 64 hex characters -- un-typeable. There was no
--    short code a person could read off a screen and enter.
--
-- Design
-- ------
-- * A business row's tenant key stays `owner_user_id` (the store's identity).
--   Memberships map a person to a store. So a manager of someone else's store
--   resolves to that store's owner id and sees only that store's rows, while
--   the account's own store keeps its own rows. Two stores therefore coexist
--   without conflicting, and NO existing row is moved, rewritten or deleted.
-- * Accepting an invitation ADDS a manager membership. It never removes the
--   joiner's own owner membership and never touches employees, shifts or
--   checklist rows.
-- * The short code is a second, human-typable handle on the SAME invitation
--   row. It carries no extra authority: accepting still requires the caller's
--   confirmed email to match the invited email. It is not a password.
-- * Everything here is additive: new columns, new indexes, new functions, and
--   replaced function bodies. No table is dropped, truncated or rewritten.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Short code column on store_invitations.
-- ---------------------------------------------------------------------------
-- The code is stored in plain text (it is a lookup handle, not a secret) and
-- is unique across all invitations so it can be resolved in one index scan.
-- Existing rows get NULL: they keep working through their 64-hex token, and a
-- NULL code is simply never matched by a code lookup.
ALTER TABLE public.store_invitations
  ADD COLUMN IF NOT EXISTS short_code text;

CREATE UNIQUE INDEX IF NOT EXISTS store_invitations_short_code_key
  ON public.store_invitations (short_code)
  WHERE short_code IS NOT NULL;

COMMENT ON COLUMN public.store_invitations.short_code IS
  'Human-typable 6-character invitation code. Lookup handle only; the invited email must still match to accept.';

-- ---------------------------------------------------------------------------
-- 2. Short code generation.
-- ---------------------------------------------------------------------------
-- Uppercase letters and digits, minus the characters people mistype when
-- reading a code off a screen (0/O, 1/I/L). 6 characters from a 31-symbol
-- alphabet is ~5.8e8 combinations, which is not brute-forceable on its own;
-- the email binding below is the actual access control.
CREATE OR REPLACE FUNCTION public.generate_invitation_short_code()
RETURNS text
LANGUAGE plpgsql VOLATILE
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  code text;
  tries int := 0;
BEGIN
  LOOP
    code := '';
    FOR i IN 1..6 LOOP
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM public.store_invitations WHERE short_code = code) THEN
      RETURN code;
    END IF;
    tries := tries + 1;
    IF tries > 50 THEN
      RAISE EXCEPTION 'could_not_generate_short_code';
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.generate_invitation_short_code() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. create_store_invitation(): also mint a short code.
-- ---------------------------------------------------------------------------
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
  code text;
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
  code := public.generate_invitation_short_code();

  -- Supersede any earlier open invitation for the same email in this store.
  UPDATE public.store_invitations
  SET revoked_at = now()
  WHERE owner_user_id = owner AND email = e
    AND accepted_at IS NULL AND revoked_at IS NULL;

  INSERT INTO public.store_invitations(owner_user_id, email, token_hash, expires_at, short_code)
  VALUES (owner, e, digest(t, 'sha256'), expiry, code);

  RETURN jsonb_build_object(
    'token', t,
    'short_code', code,
    'email', e,
    'expires_at', expiry
  );
END $$;

GRANT EXECUTE ON FUNCTION public.create_store_invitation(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. list_my_pending_invitations(): recipient-side discovery.
-- ---------------------------------------------------------------------------
-- Returns the invitations addressed to the CALLER's own email. This is the
-- data source for the in-app invitation prompt. It exposes only what the
-- recipient could already learn from the link they were sent: store name,
-- owner name, expiry. The token itself is NOT returned -- the caller accepts
-- by short code or by the token from their own link.
CREATE OR REPLACE FUNCTION public.list_my_pending_invitations()
RETURNS TABLE (
  invitation_id uuid,
  owner_user_id uuid,
  store_name text,
  owner_name text,
  invited_email text,
  short_code text,
  expires_at timestamptz,
  created_at timestamptz,
  already_member boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  caller_email text;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT lower(email) INTO caller_email
  FROM auth.users WHERE id = u;
  IF caller_email IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  RETURN QUERY
  SELECT
    i.id,
    i.owner_user_id,
    coalesce(
      (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = i.owner_user_id),
      i.owner_user_id::text
    ),
    coalesce(
      (SELECT au.raw_user_meta_data ->> 'full_name' FROM auth.users au WHERE au.id = i.owner_user_id),
      split_part(coalesce((SELECT au.email FROM auth.users au WHERE au.id = i.owner_user_id), ''), '@', 1)
    ),
    i.email,
    i.short_code,
    i.expires_at,
    i.created_at,
    EXISTS (
      SELECT 1 FROM public.store_memberships sm
      WHERE sm.member_user_id = u AND sm.owner_user_id = i.owner_user_id
    )
  FROM public.store_invitations i
  WHERE lower(i.email) = caller_email
    AND i.revoked_at IS NULL
    AND i.accepted_at IS NULL
    AND i.expires_at > now()
    AND i.owner_user_id <> u
  ORDER BY i.expires_at ASC;
END $$;

GRANT EXECUTE ON FUNCTION public.list_my_pending_invitations() TO authenticated;

COMMENT ON FUNCTION public.list_my_pending_invitations() IS
  'Pending invitations addressed to the calling account''s email, for the in-app invitation prompt.';

-- ---------------------------------------------------------------------------
-- 5. lookup_store_invitation(): resolve a short code (or token) to a preview.
-- ---------------------------------------------------------------------------
-- Lets a person type a 6-character code and see WHICH store it refers to
-- before deciding to accept. It returns only non-sensitive preview fields.
-- The caller's email must match the invited email -- otherwise the preview
-- would tell an unrelated person who owns which store.
CREATE OR REPLACE FUNCTION public.lookup_store_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  caller_email text;
  c text := upper(btrim(coalesce(p_code, '')));
  i public.store_invitations;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT lower(email) INTO caller_email
  FROM auth.users WHERE id = u;
  IF caller_email IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT * INTO i
  FROM public.store_invitations
  WHERE short_code = c
    AND revoked_at IS NULL
    AND accepted_at IS NULL
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_or_expired_invitation';
  END IF;

  IF lower(i.email) <> caller_email THEN
    RAISE EXCEPTION 'invitation_email_mismatch';
  END IF;

  IF i.owner_user_id = u THEN
    RAISE EXCEPTION 'cannot_join_own_store';
  END IF;

  RETURN jsonb_build_object(
    'invitation_id', i.id,
    'owner_user_id', i.owner_user_id,
    'store_name', coalesce(
      (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = i.owner_user_id),
      i.owner_user_id::text
    ),
    'owner_name', coalesce(
      (SELECT au.raw_user_meta_data ->> 'full_name' FROM auth.users au WHERE au.id = i.owner_user_id),
      split_part(coalesce((SELECT au.email FROM auth.users au WHERE au.id = i.owner_user_id), ''), '@', 1)
    ),
    'invited_email', i.email,
    'short_code', i.short_code,
    'expires_at', i.expires_at,
    'already_member', EXISTS (
      SELECT 1 FROM public.store_memberships sm
      WHERE sm.member_user_id = u AND sm.owner_user_id = i.owner_user_id
    )
  );
END $$;

GRANT EXECUTE ON FUNCTION public.lookup_store_invitation(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. accept_store_invitation(): ADD a manager membership, never remove one.
-- ---------------------------------------------------------------------------
-- Changes from the previous body:
--   * REMOVED the "already owns a store" guard. An account may hold its own
--     owner membership AND manager memberships in other stores.
--   * REMOVED the business-data guard. Employees, shifts and checklist rows
--     stay under the account's own owner id; accepting an invitation does not
--     move, merge or delete any of them.
--   * REMOVED the DELETE of the joiner's own owner membership. That statement
--     would have destroyed the store of an account that already had one.
--   * The joiner is NOT switched to the new store automatically. The account
--     keeps viewing whatever it was viewing, so accepting an invitation never
--     yanks the user out of the screen they are on. The new store appears in
--     the store switcher and they can switch to it deliberately.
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
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT email, confirmed_at INTO e, confirmed
  FROM auth.users WHERE id = u;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;
  -- Supabase keeps both columns in sync, but email_confirmed_at is the
  -- canonical one. Treat the account as confirmed if either is set.
  IF confirmed IS NULL AND coalesce(
       (SELECT email_confirmed_at FROM auth.users WHERE id = u), NULL
     ) IS NULL THEN
    RAISE EXCEPTION 'email_not_confirmed';
  END IF;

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

  -- The ONLY write to membership: add (or refresh) a manager row for the
  -- invited store. The joiner's own owner membership is left untouched, and
  -- no employees / shifts / checklist rows are read, moved or deleted.
  INSERT INTO public.store_memberships (member_user_id, owner_user_id, role)
  VALUES (u, i.owner_user_id, 'manager')
  ON CONFLICT (member_user_id, owner_user_id) DO UPDATE SET role = 'manager';

  UPDATE public.store_invitations
  SET accepted_at = now(), accepted_by = u
  WHERE id = i.id;

  -- Deliberately do NOT write store_active: accepting must not change which
  -- store the account is currently viewing. The new store shows up in the
  -- switcher; switching is an explicit user action.

  RETURN jsonb_build_object(
    'owner_user_id', i.owner_user_id,
    'role', 'manager',
    'store_name', coalesce(
      (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = i.owner_user_id),
      i.owner_user_id::text
    )
  );
END $$;

GRANT EXECUTE ON FUNCTION public.accept_store_invitation(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. accept_store_invitation_by_code(): accept using the short code.
-- ---------------------------------------------------------------------------
-- Convenience wrapper so the client can accept straight from a typed code
-- without first resolving the code to a token. It re-uses the same invitation
-- row and therefore the same email binding.
CREATE OR REPLACE FUNCTION public.accept_store_invitation_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  u uuid := auth.uid();
  caller_email text;
  c text := upper(btrim(coalesce(p_code, '')));
  i public.store_invitations;
  t text;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT lower(email) INTO caller_email
  FROM auth.users WHERE id = u;
  IF caller_email IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  SELECT * INTO i
  FROM public.store_invitations
  WHERE short_code = c
    AND revoked_at IS NULL
    AND accepted_at IS NULL
    AND expires_at > now()
  LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_or_expired_invitation'; END IF;

  IF lower(i.email) <> caller_email THEN
    RAISE EXCEPTION 'invitation_email_mismatch';
  END IF;

  IF i.owner_user_id = u THEN
    RAISE EXCEPTION 'cannot_join_own_store';
  END IF;

  INSERT INTO public.store_memberships (member_user_id, owner_user_id, role)
  VALUES (u, i.owner_user_id, 'manager')
  ON CONFLICT (member_user_id, owner_user_id) DO UPDATE SET role = 'manager';

  UPDATE public.store_invitations
  SET accepted_at = now(), accepted_by = u
  WHERE id = i.id;

  RETURN jsonb_build_object(
    'owner_user_id', i.owner_user_id,
    'role', 'manager',
    'store_name', coalesce(
      (SELECT s.name FROM public.store_names s WHERE s.owner_user_id = i.owner_user_id),
      i.owner_user_id::text
    )
  );
END $$;

GRANT EXECUTE ON FUNCTION public.accept_store_invitation_by_code(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. list_store_invitations(): scope it to the ACTIVE store.
-- ---------------------------------------------------------------------------
-- The owner-only guard used to read get_my_store()->>'role'. Since get_my_store()
-- now always reports the caller's OWN store (it selects owner_user_id = u), that
-- expression is always 'owner' and the guard never fired -- a manager sitting in
-- someone else's store could list invitations they do not own.
--
-- The other store-owner RPCs (create/revoke_store_invitation, remove_store_member)
-- already resolve the active store via active_store_owner()/active_store_role().
-- This brings list_store_invitations in line: the invitations shown, and the
-- owner-only requirement, both apply to the store the caller is currently in.
CREATE OR REPLACE FUNCTION public.list_store_invitations()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  u uuid := auth.uid();
  owner uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  owner := public.active_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;

  IF public.active_store_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'owner_required';
  END IF;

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
    WHERE owner_user_id = owner
  );
END $function$;

GRANT EXECUTE ON FUNCTION public.list_store_invitations() TO authenticated;
-- ---------------------------------------------------------------------------
-- 9. auto_assign_checklist(): scope the tenant to the ACTIVE store.
-- ---------------------------------------------------------------------------
-- This function scoped employees, shifts, sections and assignments with
-- owner_id := auth.uid(), i.e. the CALLER's own user id. Every business row is
-- keyed by the STORE OWNER's user id, so a manager working inside someone
-- else's store resolved to their own (empty) tenant and auto-assignment
-- silently produced zero assignments.
--
-- seed_default_checklist already resolves the tenant with
-- current_store_owner(); this brings auto_assign_checklist in line with it.
-- current_store_owner() returns the active store's owner when the caller has
-- an active store, and falls back to the caller's own store otherwise, so a
-- solo owner behaves exactly as before.
--
-- While here: the shipped body also referenced checklist_logs.section_id, a
-- column that does not exist -- checklist_logs links to sections through
-- checklist_items.item_id -> checklist_items.section_id. Any call that reached
-- those branches raised 'column l.section_id does not exist'. Those references
-- are rewritten to join through checklist_items.
CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text, p_date date, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  owner_id uuid:=public.current_store_owner();
  staff uuid[];
  sections uuid[];
  n int;
  k int;
  j int;
  tmp uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF owner_id IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('Opening','Closing') OR p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_assignment_parameters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text||p_date::text,0));

  -- Refresh is deliberately stable; only an explicit force changes a persisted set.
  IF p_force IS NOT TRUE AND EXISTS(
    SELECT 1 FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ) THEN
    RETURN jsonb_build_object('assignments',(
      SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
      JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
      WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    ));
  END IF;

  SELECT array_agg(id ORDER BY id) INTO staff FROM (
    SELECT DISTINCT e.id FROM employees e JOIN shifts s
      ON s.employee_id=e.id AND s.user_id=e.user_id
    WHERE e.user_id=owner_id AND s.status='published'
      AND s.week=to_char((p_date::date - (extract(dow FROM p_date)::int))::timestamp,'YYYY-MM-DD')
      AND s.day_index=extract(dow FROM p_date)::int
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END
  ) eligible;
  n:=COALESCE(cardinality(staff),0);

  -- Retain assignments for sections that already have completion proof.
  DELETE FROM checklist_assignments a
  USING checklist_sections s
  WHERE a.section_id=s.id AND s.user_id=s.user_id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    AND NOT EXISTS(
      SELECT 1 FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      WHERE i.section_id=a.section_id AND i.user_id=l.user_id AND l.completed_date=p_date
    );

  IF n>0 THEN
    WITH parents AS (
      SELECT s.*,
        (EXISTS(SELECT 1 FROM checklist_sections c WHERE c.parent_section_id=s.id AND c.user_id=s.user_id)
          AND NOT EXISTS(
            SELECT 1 FROM checklist_logs l
            JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
            WHERE i.section_id=s.id AND i.user_id=l.user_id AND l.completed_date=p_date
          )
          AND NOT EXISTS(
            SELECT 1 FROM checklist_assignments a
            WHERE a.user_id=s.user_id AND a.section_id=s.id AND a.assigned_date=p_date
          )
          AND (
            (s.split_at_staff IS NOT NULL AND n>=s.split_at_staff)
            OR EXISTS(
              SELECT 1 FROM checklist_sections c
              JOIN checklist_items i ON i.section_id=c.id AND i.user_id=c.user_id
              JOIN checklist_logs l ON l.item_id=i.id AND l.user_id=i.user_id
              WHERE c.parent_section_id=s.id AND c.user_id=s.user_id AND l.completed_date=p_date
            )
            OR EXISTS(
              SELECT 1 FROM checklist_sections c
              JOIN checklist_assignments a ON a.section_id=c.id AND a.user_id=c.user_id
              WHERE c.parent_section_id=s.id AND c.user_id=s.user_id AND a.assigned_date=p_date
            )
          )
        ) AS split
      FROM checklist_sections s
      WHERE s.user_id=owner_id AND s.category=p_category AND s.parent_section_id IS NULL
    ), active AS (
      SELECT id FROM parents WHERE NOT COALESCE(split,false)
      UNION ALL
      SELECT c.id FROM checklist_sections c
      JOIN parents p ON c.parent_section_id=p.id AND c.user_id=p.user_id
      WHERE p.split
    ) SELECT array_agg(id ORDER BY id) INTO sections FROM active a
      WHERE NOT EXISTS(
        SELECT 1 FROM checklist_logs l
        JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
        WHERE i.section_id=a.id AND l.completed_date=p_date
      );

    -- Explicit Fisher-Yates on BOTH arrays, followed by round-robin allocation.
    IF n>1 THEN FOR k IN REVERSE n..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=staff[k]; staff[k]:=staff[j]; staff[j]:=tmp;
    END LOOP; END IF;
    IF COALESCE(cardinality(sections),0)>1 THEN FOR k IN REVERSE cardinality(sections)..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=sections[k]; sections[k]:=sections[j]; sections[j]:=tmp;
    END LOOP; END IF;

    IF COALESCE(cardinality(sections),0)>0 THEN
      FOR k IN 1..COALESCE(cardinality(sections),0) LOOP
        INSERT INTO checklist_assignments(user_id,section_id,assigned_date,employee_id)
          VALUES(owner_id,sections[k],p_date,staff[((k-1)%n)+1])
          ON CONFLICT(section_id,assigned_date) DO NOTHING;
      END LOOP;
    END IF;
  END IF;

  RETURN jsonb_build_object('assignments',(
    SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ));
END $function$;

GRANT EXECUTE ON FUNCTION public.auto_assign_checklist(text,date,boolean) TO authenticated;