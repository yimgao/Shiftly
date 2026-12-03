-- Structured, tenant-safe checklists. Staff capabilities never expose team data.
ALTER TABLE public.checklist_items
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS standard text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS parent_item_id uuid REFERENCES public.checklist_items(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS split_at_staff integer CHECK (split_at_staff >= 2);

ALTER TABLE public.checklist_logs
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS notes text;

DO $$ BEGIN
  ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_owner_id_key UNIQUE(user_id,id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_parent_owner_fk
    FOREIGN KEY(user_id,parent_item_id) REFERENCES public.checklist_items(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_not_self_parent
    CHECK(parent_item_id IS DISTINCT FROM id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.employees ADD CONSTRAINT employees_owner_id_key UNIQUE(user_id,id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.shifts ADD CONSTRAINT shifts_employee_owner_fk
    FOREIGN KEY(user_id,employee_id) REFERENCES public.employees(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_logs ADD CONSTRAINT checklist_logs_item_owner_fk
    FOREIGN KEY(user_id,item_id) REFERENCES public.checklist_items(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- One level only; parent/child categories must agree, including on parent edits.
CREATE OR REPLACE FUNCTION public.validate_checklist_hierarchy() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.parent_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM checklist_items p WHERE p.id=NEW.parent_item_id AND p.user_id=NEW.user_id
      AND p.parent_item_id IS NULL AND p.category=NEW.category
  ) THEN RAISE EXCEPTION 'invalid_checklist_parent'; END IF;
  IF EXISTS (SELECT 1 FROM checklist_items c WHERE c.parent_item_id=NEW.id
    AND (NEW.parent_item_id IS NOT NULL OR c.category<>NEW.category)) THEN
    RAISE EXCEPTION 'invalid_checklist_children';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS checklist_hierarchy ON public.checklist_items;
CREATE TRIGGER checklist_hierarchy BEFORE INSERT OR UPDATE ON public.checklist_items
FOR EACH ROW EXECUTE FUNCTION public.validate_checklist_hierarchy();

CREATE TABLE IF NOT EXISTS public.checklist_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  item_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  assigned_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(item_id,assigned_date),
  FOREIGN KEY(user_id,item_id) REFERENCES public.checklist_items(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,employee_id) REFERENCES public.employees(user_id,id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS checklist_assignments_owner_date
  ON public.checklist_assignments(user_id,assigned_date);

ALTER TABLE public.checklist_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checklist_assignments_owner ON public.checklist_assignments;
CREATE POLICY checklist_assignments_owner ON public.checklist_assignments TO authenticated
USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);

GRANT SELECT,INSERT,UPDATE,DELETE ON public.checklist_assignments TO authenticated;

DROP FUNCTION IF EXISTS public.toggle_staff_checklist_item(text,uuid,date);

CREATE OR REPLACE FUNCTION public.get_staff_portal_data(p_token text,p_week text,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  RETURN jsonb_build_object(
    'employee',jsonb_build_object('id',e.id,'name',e.name,'role',e.role,'color',e.color),
    'my_shifts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'day_index',s.day_index,
      'start_time',s.start_time,'end_time',s.end_time,'role',s.role) ORDER BY s.day_index,s.start_time)
      FROM shifts s WHERE s.user_id=e.user_id AND s.employee_id=e.id AND s.week=p_week
        AND s.status='published'),'[]'::jsonb),
    'checklist_items',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'category',i.category,
      'title',i.title,'description',i.description,'standard',i.standard,'sort_order',i.sort_order,
      'parent_item_id',i.parent_item_id,'split_at_staff',i.split_at_staff) ORDER BY i.category,i.sort_order,i.id)
      FROM checklist_items i JOIN checklist_assignments a ON a.item_id=i.id AND a.user_id=i.user_id
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND a.assigned_date=p_date),'[]'::jsonb),
    'checklist_logs',COALESCE((SELECT jsonb_agg(to_jsonb(l)-'user_id') FROM checklist_logs l
      JOIN checklist_assignments a ON a.item_id=l.item_id AND a.assigned_date=l.completed_date
        AND a.user_id=l.user_id WHERE a.user_id=e.user_id AND a.employee_id=e.id
        AND l.completed_date=p_date),'[]'::jsonb));
END $$;

-- Capability tickets are not queryable by clients. UUID paths are single-use bearer
-- capabilities, expire after 15 minutes, and contain no employee access token.
CREATE TABLE IF NOT EXISTS public.checklist_photo_uploads (
  path text PRIMARY KEY,
  user_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  item_id uuid NOT NULL,
  assigned_date date NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
  FOREIGN KEY(user_id,item_id) REFERENCES public.checklist_items(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,employee_id) REFERENCES public.employees(user_id,id) ON DELETE CASCADE
);

ALTER TABLE public.checklist_photo_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checklist_photo_uploads FROM anon,authenticated;

CREATE OR REPLACE FUNCTION public.create_staff_checklist_photo_upload(p_token text,p_item_id uuid,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE; v_path text:=gen_random_uuid()::text||'.jpg';
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  IF NOT EXISTS(SELECT 1 FROM checklist_assignments WHERE user_id=e.user_id AND employee_id=e.id
    AND item_id=p_item_id AND assigned_date=p_date) THEN RAISE EXCEPTION 'item_not_assigned'; END IF;
  INSERT INTO checklist_photo_uploads(path,user_id,employee_id,item_id,assigned_date)
    VALUES(v_path,e.user_id,e.id,p_item_id,p_date);
  RETURN jsonb_build_object('bucket','checklist-photos','path',v_path);
END $$;

CREATE OR REPLACE FUNCTION public.can_upload_checklist_photo(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM checklist_photo_uploads t JOIN checklist_assignments a
    ON a.user_id=t.user_id AND a.item_id=t.item_id AND a.employee_id=t.employee_id
      AND a.assigned_date=t.assigned_date WHERE t.path=p_path AND t.expires_at>now());
$$;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('checklist-photos','checklist-photos',true,5242880,ARRAY['image/jpeg'])
ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=5242880,allowed_mime_types=ARRAY['image/jpeg'];

DROP POLICY IF EXISTS checklist_photos_public_read ON storage.objects;
CREATE POLICY checklist_photos_public_read ON storage.objects FOR SELECT TO anon,authenticated
USING(bucket_id='checklist-photos');

DROP POLICY IF EXISTS checklist_photos_ticket_insert ON storage.objects;
CREATE POLICY checklist_photos_ticket_insert ON storage.objects FOR INSERT TO anon,authenticated
WITH CHECK(bucket_id='checklist-photos' AND public.can_upload_checklist_photo(name));

CREATE OR REPLACE FUNCTION public.complete_staff_checklist_item(
  p_token text,p_item_id uuid,p_date date,p_photo_url text,p_notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE; l checklist_logs%ROWTYPE;
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  IF p_photo_url IS NULL OR btrim(p_photo_url)='' THEN RAISE EXCEPTION 'photo_required'; END IF;
  -- Serialize against assignment reshuffles as well as concurrent completions.
  PERFORM pg_advisory_xact_lock(hashtextextended(e.user_id::text||p_date::text,0));
  IF NOT EXISTS(SELECT 1 FROM checklist_assignments WHERE user_id=e.user_id AND employee_id=e.id
    AND item_id=p_item_id AND assigned_date=p_date) THEN RAISE EXCEPTION 'item_not_assigned'; END IF;
  SELECT * INTO l FROM checklist_logs WHERE item_id=p_item_id AND completed_date=p_date AND user_id=e.user_id;
  IF FOUND THEN RETURN to_jsonb(l)||jsonb_build_object('completed',true); END IF;
  IF NOT EXISTS(SELECT 1 FROM checklist_photo_uploads t JOIN storage.objects o
    ON o.bucket_id='checklist-photos' AND o.name=t.path
    WHERE t.user_id=e.user_id AND t.employee_id=e.id AND t.item_id=p_item_id AND t.assigned_date=p_date
      AND (p_photo_url=t.path OR p_photo_url LIKE '%/storage/v1/object/public/checklist-photos/'||t.path))
    THEN RAISE EXCEPTION 'invalid_photo'; END IF;
  INSERT INTO checklist_logs(user_id,item_id,completed_date,completed_by,photo_url,notes)
    VALUES(e.user_id,p_item_id,p_date,e.name,p_photo_url,p_notes) RETURNING * INTO l;
  RETURN to_jsonb(l)||jsonb_build_object('completed',true);
END $$;

CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text,p_date date,p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner_id uuid:=auth.uid(); staff uuid[]; tasks uuid[]; n int; k int; j int; tmp uuid;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('Opening','Closing') OR p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_assignment_parameters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text||p_date::text,0));
  -- Refresh is deliberately stable; only explicit force changes a persisted set.
  IF p_force IS NOT TRUE AND EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category) THEN
    RETURN jsonb_build_object('assignments',(SELECT jsonb_agg(to_jsonb(a)) FROM checklist_assignments a
      JOIN checklist_items i ON i.id=a.item_id WHERE a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category));
  END IF;
  SELECT array_agg(id ORDER BY id) INTO staff FROM (SELECT DISTINCT e.id FROM employees e JOIN shifts s
    ON s.employee_id=e.id AND s.user_id=e.user_id WHERE e.user_id=owner_id AND s.status='published'
      AND s.week=to_char(date_trunc('week',p_date::timestamp),'YYYY-MM-DD')
      AND s.day_index=extract(isodow FROM p_date)::int-1
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END) eligible;
  n:=COALESCE(cardinality(staff),0);
  -- Retain completed assignments and their hierarchy mode. A completed parent
  -- prevents splitting; any completed child keeps that family split even if staffing falls.
  DELETE FROM checklist_assignments a USING checklist_items i WHERE a.item_id=i.id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND i.category=p_category
    AND NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=a.item_id AND l.completed_date=p_date);
  IF n>0 THEN
    WITH parents AS (
      SELECT p.*, (NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=p.id AND l.completed_date=p_date)
        AND EXISTS(SELECT 1 FROM checklist_items c WHERE c.parent_item_id=p.id)
        AND (n>=p.split_at_staff OR EXISTS(SELECT 1 FROM checklist_items c JOIN checklist_logs l ON l.item_id=c.id
          WHERE c.parent_item_id=p.id AND l.completed_date=p_date))) AS split
      FROM checklist_items p WHERE p.user_id=owner_id AND p.category=p_category AND p.parent_item_id IS NULL
    ), active AS (
      SELECT id FROM parents WHERE NOT COALESCE(split,false)
      UNION ALL SELECT c.id FROM checklist_items c JOIN parents p ON c.parent_item_id=p.id WHERE p.split
    ) SELECT array_agg(id ORDER BY id) INTO tasks FROM active a
      WHERE NOT EXISTS(SELECT 1 FROM checklist_logs l WHERE l.item_id=a.id AND l.completed_date=p_date);
    -- Explicit Fisher-Yates on BOTH arrays, followed by round-robin allocation.
    IF n>1 THEN FOR k IN REVERSE n..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=staff[k]; staff[k]:=staff[j]; staff[j]:=tmp;
    END LOOP; END IF;
    IF COALESCE(cardinality(tasks),0)>1 THEN FOR k IN REVERSE cardinality(tasks)..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=tasks[k]; tasks[k]:=tasks[j]; tasks[j]:=tmp;
    END LOOP; END IF;
    FOR k IN 1..COALESCE(cardinality(tasks),0) LOOP
      INSERT INTO checklist_assignments(user_id,item_id,employee_id,assigned_date)
      VALUES(owner_id,tasks[k],staff[((k-1)%n)+1],p_date) ON CONFLICT(item_id,assigned_date) DO NOTHING;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('assignments',COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM checklist_assignments a
    JOIN checklist_items i ON i.id=a.item_id WHERE a.user_id=owner_id AND a.assigned_date=p_date
      AND i.category=p_category),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.seed_default_checklist(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE parent_id uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'not_authorized'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text,1));
  IF EXISTS(SELECT 1 FROM checklist_items WHERE user_id=p_user_id) THEN RETURN; END IF;
  INSERT INTO checklist_items(user_id,category,title,description,standard,sort_order) VALUES
    (p_user_id,'Opening','Unlock and inspect entrances','Disarm the alarm and inspect entrances before opening.','Doors operate safely; exits unobstructed; photograph entrance.',1),
    (p_user_id,'Opening','Warm up equipment','Start espresso machine and ovens; inspect operating temperatures.','Equipment ready at manufacturer operating temperatures; photograph displays.',2),
    (p_user_id,'Opening','Prepare service stock','Stock cups, lids, napkins and the pastry display.','Clean display, labeled fresh stock and full service supplies.',3),
    (p_user_id,'Closing','Reconcile registers','Count cash and reconcile against the daily sales report.','Float secured and discrepancies recorded; do not photograph sensitive financial details.',1),
    (p_user_id,'Closing','Remove waste','Empty waste and recycling bins; fit clean liners.','Bins empty, lined and surrounding floor clean.',3),
    (p_user_id,'Closing','Secure premises','Check equipment shutdown, exits and final lockup.','Appliances safely off, doors locked; photograph secured entrance without security codes.',4);
  INSERT INTO checklist_items(user_id,category,title,description,standard,sort_order,split_at_staff)
    VALUES(p_user_id,'Closing','A: Clean service areas','Clean equipment and all preparation surfaces.','Equipment cleaned to manufacturer guidance; food-contact surfaces sanitized and dry.',2,4)
    RETURNING id INTO parent_id;
  INSERT INTO checklist_items(user_id,category,title,description,standard,sort_order,parent_item_id) VALUES
    (p_user_id,'Closing','A1: Clean machines','Backflush espresso machine and clean removable parts.','No residue; parts clean and reassembled; photograph machine.',21,parent_id),
    (p_user_id,'Closing','A2: Sanitize prep stations','Wash and sanitize counters, sinks and preparation tools.','Food-contact surfaces visibly clean, sanitized and dry; photograph workstations.',22,parent_id);
END $$;

REVOKE ALL ON FUNCTION public.create_staff_checklist_photo_upload(text,uuid,date),
  public.can_upload_checklist_photo(text),public.complete_staff_checklist_item(text,uuid,date,text,text),
  public.auto_assign_checklist(text,date,boolean),public.seed_default_checklist(uuid),
  public.get_staff_portal_data(text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_staff_checklist_photo_upload(text,uuid,date),
  public.can_upload_checklist_photo(text),public.complete_staff_checklist_item(text,uuid,date,text,text),
  public.get_staff_portal_data(text,text,date) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.auto_assign_checklist(text,date,boolean),public.seed_default_checklist(uuid) TO authenticated;