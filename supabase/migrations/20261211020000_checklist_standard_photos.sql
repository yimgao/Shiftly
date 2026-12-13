-- Shiftly — checklist task standard reference photos.
--
-- A manager authors a task and uploads a reference photo that shows what
-- "done" looks like. Employees see that photo, next to the written standard,
-- while they execute the published task.
--
-- These are manager-authored *references*. They are deliberately kept apart
-- from the employee's own completion proof (checklist_logs.photo_url and
-- checklist_photo_uploads), which lives in the same bucket but under a
-- different path prefix and a different set of policies.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

ALTER TABLE public.checklist_items
  ADD COLUMN IF NOT EXISTS standard_photo_url text NOT NULL DEFAULT '';

COMMENT ON COLUMN public.checklist_items.standard_photo_url IS
  'Public URL of the manager-authored reference photo for this task. Empty when no reference has been uploaded.';

-- ---------------------------------------------------------------------------
-- Storage: a dedicated prefix for reference photos.
--
-- checklist_photo_uploads only tracks *employee* completion uploads, so the
-- existing can_upload_checklist_photo() check would reject a manager
-- reference upload. Give reference photos their own prefix check.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_upload_checklist_standard_photo(p_path text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
  SELECT p_path LIKE 'standards/%'
    AND EXISTS (
      SELECT 1
      FROM checklist_items i
      WHERE i.id::text = split_part(split_part(p_path, '/', 2), '/', 1)
        AND i.user_id = public.current_store_owner()
    );
$$;

DROP POLICY IF EXISTS checklist_standard_photos_insert ON storage.objects;
CREATE POLICY checklist_standard_photos_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'checklist-photos'
    AND public.can_upload_checklist_standard_photo(name)
  );

-- Reads need no new policy: the checklist-photos bucket is public and
-- already carries a blanket SELECT policy, which is what lets employees load
-- both their own completion photos and the manager's reference photo
-- through the /staff/:token portal.

-- ---------------------------------------------------------------------------
-- RPC: mint an upload ticket for a task's reference photo.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_checklist_standard_photo_upload(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE
  owner_id uuid;
  v_item public.checklist_items%ROWTYPE;
  v_path text;
BEGIN
  owner_id := (SELECT public.current_store_owner());
  IF owner_id IS NULL THEN RAISE EXCEPTION 'no_active_store'; END IF;

  SELECT * INTO v_item FROM checklist_items i
    WHERE i.id = p_item_id AND i.user_id = owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'item_not_found'; END IF;

  v_path := 'standards/' || v_item.id::text || '/' || gen_random_uuid()::text || '.jpg';
  RETURN jsonb_build_object('bucket', 'checklist-photos', 'path', v_path);
END $$;

-- ---------------------------------------------------------------------------
-- Grant: managers and owners of the active store can mint the ticket.
-- The function itself resolves the tenant from the active store, so a
-- manager of somebody else's store can never mint a ticket for it.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.create_checklist_standard_photo_upload(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_checklist_standard_photo_upload(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- RPC: rebuild the staff portal payload to carry the reference photo.
--
-- Kept in lockstep with 20261211010000_shift_off_days.sql (which added
-- is_off to my_shifts), so this rebuild must keep the is_off key.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_staff_portal_data(p_token text,p_week text,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  RETURN jsonb_build_object(
    'employee',jsonb_build_object('id',e.id,'name',e.name,'role',e.role,'color',e.color),
    'my_shifts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'day_index',s.day_index,
      'start_time',s.start_time,'end_time',s.end_time,'role',s.role,'is_off',s.is_off)
      ORDER BY s.day_index,s.start_time NULLS LAST)
      FROM shifts s WHERE s.user_id=e.user_id AND s.employee_id=e.id AND s.week=p_week
        AND s.status='published'),'[]'::jsonb),
    'checklist_items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',i.id,'section_id',sec.id,'section_name',sec.name,'category',i.category,
      'title',i.title,'description',i.description,'standard',i.standard,
      'standard_photo_url',i.standard_photo_url,
      'sort_order',i.sort_order)
      ORDER BY i.category,sec.sort_order,sec.name,i.sort_order,i.id)
      FROM checklist_items i
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
      JOIN checklist_sections sec ON sec.user_id=i.user_id AND sec.id=a.section_id
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND a.assigned_date=p_date),'[]'::jsonb),
    'checklist_logs',COALESCE((SELECT jsonb_agg(to_jsonb(l)-'user_id') FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
        AND a.assigned_date=l.completed_date
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND l.completed_date=p_date),'[]'::jsonb));
END $$;

