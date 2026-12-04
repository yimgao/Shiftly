-- Existing user_id values remain the immutable store tenant key.
CREATE TABLE public.store_memberships (
  member_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK(role IN ('owner','manager')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role='owner') = (owner_user_id=member_user_id))
);
CREATE INDEX store_memberships_owner_idx ON public.store_memberships(owner_user_id);
CREATE TABLE public.store_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash bytea UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_invitations_owner_idx ON public.store_invitations(owner_user_id);
ALTER TABLE public.store_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_invitations ENABLE ROW LEVEL SECURITY;
-- No direct API access, including token hashes. All writes use checked RPCs.
REVOKE ALL ON public.store_memberships,public.store_invitations FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.current_store_owner() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce((SELECT owner_user_id FROM public.store_memberships WHERE member_user_id=auth.uid()),auth.uid());
$$;
CREATE FUNCTION public.get_my_store() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE u uuid:=auth.uid(); m public.store_memberships;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  PERFORM 1 FROM auth.users WHERE id=u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;
  INSERT INTO public.store_memberships(member_user_id,owner_user_id,role) VALUES(u,u,'owner') ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT m FROM public.store_memberships WHERE member_user_id=u;
  RETURN jsonb_build_object('owner_user_id',m.owner_user_id,'role',m.role);
END $$;

CREATE FUNCTION public.create_store_invitation(p_email text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE s jsonb; t text; e text:=lower(btrim(p_email)); expiry timestamptz:=now()+interval '7 days';
BEGIN
  s:=public.get_my_store();
  IF s->>'role'<>'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;
  IF e IS NULL OR length(e)>320 OR e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND lower(email)=e) THEN RAISE EXCEPTION 'cannot_invite_self'; END IF;
  t:=encode(gen_random_bytes(32),'hex');
  UPDATE public.store_invitations SET revoked_at=now() WHERE owner_user_id=auth.uid() AND email=e AND accepted_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.store_invitations(owner_user_id,email,token_hash,expires_at) VALUES(auth.uid(),e,digest(t,'sha256'),expiry);
  RETURN jsonb_build_object('token',t,'email',e,'expires_at',expiry);
END $$;

CREATE FUNCTION public.accept_store_invitation(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE u uuid:=auth.uid(); e text; confirmed timestamptz; i public.store_invitations; m public.store_memberships;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  SELECT lower(email),email_confirmed_at INTO e,confirmed FROM auth.users WHERE id=u FOR UPDATE;
  IF confirmed IS NULL OR e IS NULL THEN RAISE EXCEPTION 'verified_email_required'; END IF;
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid_invitation'; END IF;
  SELECT * INTO i FROM public.store_invitations WHERE token_hash=digest(p_token,'sha256') FOR UPDATE;
  IF NOT FOUND OR i.expires_at<=now() OR i.accepted_at IS NOT NULL OR i.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'invalid_invitation'; END IF;
  IF e<>i.email THEN RAISE EXCEPTION 'invitation_email_mismatch'; END IF;
  IF u=i.owner_user_id THEN RAISE EXCEPTION 'cannot_join_own_store'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.store_memberships WHERE member_user_id=i.owner_user_id AND role='owner') THEN RAISE EXCEPTION 'invalid_invitation'; END IF;
  SELECT * INTO m FROM public.store_memberships WHERE member_user_id=u;
  IF FOUND AND m.role<>'owner' THEN RAISE EXCEPTION 'store_already_assigned'; END IF;
  -- Serialize the empty-store check with concurrent business writes. No data is
  -- ever moved/deleted on joining. Locks last only for this short transaction.
  LOCK TABLE public.employees,public.shifts,public.checklist_items,public.checklist_logs,
    public.checklist_sections,public.checklist_assignments,public.checklist_photo_uploads IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM public.employees WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.shifts WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.checklist_items WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.checklist_logs WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.checklist_sections WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.checklist_assignments WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.checklist_photo_uploads WHERE user_id=u)
    OR EXISTS(SELECT 1 FROM public.store_memberships WHERE owner_user_id=u AND member_user_id<>u)
    OR EXISTS(SELECT 1 FROM public.store_invitations WHERE owner_user_id=u AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now())
    THEN RAISE EXCEPTION 'store_already_assigned'; END IF;
  INSERT INTO public.store_memberships(member_user_id,owner_user_id,role) VALUES(u,i.owner_user_id,'manager')
    ON CONFLICT(member_user_id) DO UPDATE SET owner_user_id=excluded.owner_user_id,role='manager';
  UPDATE public.store_invitations SET accepted_at=now(),accepted_by=u WHERE id=i.id;
  RETURN jsonb_build_object('owner_user_id',i.owner_user_id,'role','manager');
END $$;

CREATE FUNCTION public.list_store_members() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s jsonb;
BEGIN
  s:=public.get_my_store();
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',m.member_user_id,'email',u.email,'role',m.role) ORDER BY m.role DESC,u.email),'[]'::jsonb)
    FROM public.store_memberships m JOIN auth.users u ON u.id=m.member_user_id WHERE m.owner_user_id=(s->>'owner_user_id')::uuid);
END $$;
CREATE FUNCTION public.remove_store_member(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF public.get_my_store()->>'role'<>'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;
  DELETE FROM public.store_memberships WHERE member_user_id=p_user_id AND owner_user_id=auth.uid() AND role='manager';
  IF NOT FOUND THEN RAISE EXCEPTION 'member_not_found'; END IF;
END $$;
CREATE FUNCTION public.list_store_invitations() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF public.get_my_store()->>'role'<>'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'email',email,'expires_at',expires_at,'accepted_at',accepted_at,'revoked_at',revoked_at) ORDER BY created_at DESC),'[]'::jsonb)
    FROM public.store_invitations WHERE owner_user_id=auth.uid());
END $$;
CREATE FUNCTION public.revoke_store_invitation(p_invitation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF public.get_my_store()->>'role'<>'owner' THEN RAISE EXCEPTION 'owner_required'; END IF;
  UPDATE public.store_invitations SET revoked_at=now() WHERE id=p_invitation_id AND owner_user_id=auth.uid() AND accepted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_not_found'; END IF;
END $$;

-- Replace all six business-table policy sets, never the staff capability tables.
DO $policies$
DECLARE t text; p record;
BEGIN
  FOREACH t IN ARRAY ARRAY['employees','shifts','checklist_items','checklist_logs','checklist_sections','checklist_assignments'] LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I',p.policyname,t);
    END LOOP;
    EXECUTE format('CREATE POLICY store_members_access ON public.%I TO authenticated USING (user_id=(SELECT public.current_store_owner())) WITH CHECK (user_id=(SELECT public.current_store_owner()))',t);
  END LOOP;
END $policies$;

-- Explicitly audit/patch the ONLY two existing manager SECURITY DEFINER RPCs.
-- Keep their tested section assignment/seed implementations intact; fail rather
-- than silently skipping a replacement if a prior migration changes the guard.
DO $rpc$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('public.auto_assign_checklist(text,date,boolean)'::regprocedure) INTO def;
  IF position('owner_id uuid:=auth.uid();' IN def)=0 THEN RAISE EXCEPTION 'auto_assign_guard_changed'; END IF;
  EXECUTE replace(def,'owner_id uuid:=auth.uid();','owner_id uuid:=public.current_store_owner();');
  SELECT pg_get_functiondef('public.seed_default_checklist(uuid)'::regprocedure) INTO def;
  IF position('auth.uid() IS DISTINCT FROM p_user_id' IN def)=0 THEN RAISE EXCEPTION 'seed_guard_changed'; END IF;
  EXECUTE replace(def,'auth.uid() IS DISTINCT FROM p_user_id','public.current_store_owner() IS DISTINCT FROM p_user_id');
END $rpc$;
-- Storage audit: existing public-read JPEG bucket and capability-ticket INSERT
-- policies contain no auth.uid owner comparison. Preserve both unchanged, as
-- well as staff portal/completion/upload RPC token guards and ticket privacy.

DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['current_store_owner()','get_my_store()','create_store_invitation(text)','accept_store_invitation(text)','list_store_members()','remove_store_member(uuid)','list_store_invitations()','revoke_store_invitation(uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $grants$;
