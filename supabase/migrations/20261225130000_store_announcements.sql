-- Store announcements: manager-authored messages for the staff of one store.
--
-- Additive only. No existing rows are deleted, truncated or rewritten.
--
-- What this adds:
--   1. announcements          -- the announcement rows
--   2. announcement_reads     -- per-employee read receipts
--   3. list_store_announcements(...)   -- manager-facing list (authenticated)
--   4. get_staff_announcements(...)    -- staff-facing list (token authenticated)
--   5. create_store_announcement(...)  -- publish a new announcement
--   6. update_store_announcement(...)  -- edit an existing announcement
--   7. delete_store_announcement(...)  -- remove an announcement
--   8. mark_announcement_read(...)     -- staff marks an announcement as read
--
-- Design rules:
--   * An announcement belongs to a store, not to a person. `user_id` is the
--     store's owner_user_id, matching employees / shifts / checklist_*.
--   * Staff read announcements through their plaintext employee access_token
--     (`/staff/:token`), the same bearer capability the staff portal already
--     uses. No new auth scheme is introduced.
--   * Reads are tracked per employee, so one employee marking an announcement
--     read does not hide it from the rest of the team.
--   * Expiry is optional. `expires_at IS NULL` means it never expires; a
--     non-null value hides it from readers once the clock passes it. The
--     manager list still shows expired rows so they can be deleted.
--   * Only the active store's members can read or write a store's
--     announcements, and the SAME RLS shape as the six business tables is
--     used: one ALL policy scoped to current_store_owner().

-- ---------------------------------------------------------------------------
-- 1. The announcements table
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  -- 'draft' is visible only to managers; 'published' is visible to staff.
  status text NOT NULL DEFAULT 'published',
  -- Optional hard stop. NULL means the announcement never expires.
  expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcements_status_check CHECK (status IN ('draft', 'published')),
  CONSTRAINT announcements_title_check CHECK (length(btrim(title)) > 0)
);

COMMENT ON TABLE public.announcements IS
  'Manager-authored announcements for one store. user_id is the store owner_user_id.';
COMMENT ON COLUMN public.announcements.user_id IS
  'The owner_user_id of the store this announcement belongs to.';
COMMENT ON COLUMN public.announcements.expires_at IS
  'Optional expiry. NULL means it never expires. Expired announcements are hidden from staff but still listed for managers.';

CREATE INDEX IF NOT EXISTS announcements_user_created_idx
  ON public.announcements (user_id, created_at DESC);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- Tenant isolation, identical in shape to the six business tables
-- (employees, shifts, checklist_items, checklist_logs, checklist_sections,
-- checklist_assignments): one ALL policy scoped to the caller's ACTIVE store.
DROP POLICY IF EXISTS "store_members_access" ON public.announcements;
CREATE POLICY "store_members_access" ON public.announcements
  FOR ALL TO authenticated
  USING (user_id = (SELECT public.current_store_owner()))
  WITH CHECK (user_id = (SELECT public.current_store_owner()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Per-employee read receipts
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.announcement_reads (
  announcement_id uuid NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, employee_id)
);

ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;

-- A read receipt is only ever visible to the store it belongs to. The write
-- path is a SECURITY DEFINER function, so the client never writes this table
-- directly; the policy exists to stop cross-store reads.
DROP POLICY IF EXISTS "store_members_access" ON public.announcement_reads;
CREATE POLICY "store_members_access" ON public.announcement_reads
  FOR ALL TO authenticated
  USING (user_id = (SELECT public.current_store_owner()))
  WITH CHECK (user_id = (SELECT public.current_store_owner()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcement_reads TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Manager-facing list
-- ---------------------------------------------------------------------------

-- Returns every announcement for the caller's active store, newest first,
-- including drafts and expired ones. Staff reads go through
-- get_staff_announcements() instead, which filters those out.
CREATE OR REPLACE FUNCTION public.list_store_announcements()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
             jsonb_build_object(
               'id', a.id,
               'title', a.title,
               'body', a.body,
               'status', a.status,
               'expires_at', a.expires_at,
               'created_at', a.created_at,
               'updated_at', a.updated_at,
               'is_expired', (a.expires_at IS NOT NULL AND a.expires_at <= now()),
               'read_count', (SELECT COUNT(*) FROM public.announcement_reads r
                               WHERE r.announcement_id = a.id AND r.user_id = a.user_id)
             ) ORDER BY a.created_at DESC, a.id DESC)
      FROM public.announcements a
     WHERE a.user_id = owner
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.list_store_announcements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_store_announcements() TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Staff-facing list
-- ---------------------------------------------------------------------------

-- Called from the staff portal, which authenticates with the employee's
-- plaintext access_token rather than a Supabase session. Returns only
-- published, unexpired announcements for the employee's store, along with
-- whether THIS employee has already read each one.
CREATE OR REPLACE FUNCTION public.get_staff_announcements(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  e employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.employees WHERE access_token = p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
             jsonb_build_object(
               'id', a.id,
               'title', a.title,
               'body', a.body,
               'created_at', a.created_at,
               'expires_at', a.expires_at,
               'is_read', EXISTS (SELECT 1 FROM public.announcement_reads r
                                    WHERE r.announcement_id = a.id AND r.employee_id = e.id)
             ) ORDER BY a.created_at DESC, a.id DESC)
      FROM public.announcements a
     WHERE a.user_id = e.user_id
       AND a.status = 'published'
       AND (a.expires_at IS NULL OR a.expires_at > now())
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.get_staff_announcements(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_staff_announcements(text) TO authenticated, anon;

-- ---------------------------------------------------------------------------
-- 5. Create / update / delete
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_store_announcement(
  p_title text,
  p_body text DEFAULT '',
  p_status text DEFAULT 'published',
  p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  u uuid := auth.uid();
  owner uuid;
  title text := btrim(coalesce(p_title, ''));
  body text := coalesce(p_body, '');
  new_id uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF title = '' THEN RAISE EXCEPTION 'title_required'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;

  INSERT INTO public.announcements (user_id, title, body, status, expires_at, created_by)
  VALUES (owner, title, body, p_status, p_expires_at, u)
  RETURNING id INTO new_id;

  RETURN jsonb_build_object('id', new_id, 'created', true);
END $$;

REVOKE ALL ON FUNCTION public.create_store_announcement(text, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_store_announcement(text, text, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_store_announcement(
  p_id uuid,
  p_title text DEFAULT NULL,
  p_body text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL,
  p_clear_expiry boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  owner uuid;
  next_title text := btrim(coalesce(p_title, ''));
  next_status text := coalesce(p_status, '');
BEGIN
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  -- A NULL means "leave unchanged" for the text fields, so an empty body
  -- still clears the body. The expiry needs an explicit flag, otherwise a
  -- manager could set one but never remove it again.
  IF p_status IS NOT NULL AND p_status NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'invalid_status';
  END IF;
  IF p_title IS NOT NULL AND next_title = '' THEN
    RAISE EXCEPTION 'title_required';
  END IF;

  UPDATE public.announcements a
     SET title       = CASE WHEN p_title IS NULL THEN a.title ELSE next_title END,
         body        = CASE WHEN p_body IS NULL THEN a.body ELSE coalesce(p_body, '') END,
         status      = CASE WHEN p_status IS NULL THEN a.status ELSE p_status END,
         expires_at  = CASE
                         WHEN p_clear_expiry THEN NULL
                         WHEN p_expires_at IS NULL THEN a.expires_at
                         ELSE p_expires_at
                       END,
         updated_at  = now()
   WHERE a.id = p_id AND a.user_id = owner;

  IF NOT FOUND THEN RAISE EXCEPTION 'announcement_not_found'; END IF;
  RETURN jsonb_build_object('id', p_id, 'updated', true);
END $$;

REVOKE ALL ON FUNCTION public.update_store_announcement(uuid, text, text, text, timestamptz, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_announcement(uuid, text, text, text, timestamptz, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_store_announcement(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  owner uuid;
BEGIN
  owner := public.current_store_owner();
  IF owner IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;

  DELETE FROM public.announcements a
   WHERE a.id = p_id AND a.user_id = owner;

  IF NOT FOUND THEN RAISE EXCEPTION 'announcement_not_found'; END IF;
  RETURN jsonb_build_object('id', p_id, 'deleted', true);
END $$;

REVOKE ALL ON FUNCTION public.delete_store_announcement(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_announcement(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Mark as read
-- ---------------------------------------------------------------------------

-- Records that THIS employee read an announcement. Idempotent: marking twice
-- keeps the first read timestamp.
CREATE OR REPLACE FUNCTION public.mark_announcement_read(p_token text, p_announcement_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  e employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.employees WHERE access_token = p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;

  INSERT INTO public.announcement_reads (announcement_id, employee_id, user_id, read_at)
  VALUES (p_announcement_id, e.id, e.user_id, now())
  ON CONFLICT (announcement_id, employee_id) DO NOTHING;

  RETURN jsonb_build_object('marked', true);
END $$;

REVOKE ALL ON FUNCTION public.mark_announcement_read(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_announcement_read(text, uuid) TO authenticated, anon;
