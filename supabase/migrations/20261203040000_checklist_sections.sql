-- Three-level checklists: category -> section -> task.
-- Section ownership replaces item-level assignment, while task logs keep their
-- existing photo + notes workflow. The whole migration is idempotent.

CREATE TABLE IF NOT EXISTS public.checklist_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('Opening','Closing')),
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  parent_section_id uuid,
  split_at_staff integer CHECK (split_at_staff >= 2),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE public.checklist_sections ADD CONSTRAINT checklist_sections_owner_id_key UNIQUE(user_id,id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_sections ADD CONSTRAINT checklist_sections_parent_owner_fk
    FOREIGN KEY(user_id,parent_section_id) REFERENCES public.checklist_sections(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_sections ADD CONSTRAINT checklist_sections_not_self_parent
    CHECK(parent_section_id IS DISTINCT FROM id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS checklist_sections_user_category_idx
  ON public.checklist_sections(user_id,category,sort_order);
CREATE INDEX IF NOT EXISTS checklist_sections_parent_idx
  ON public.checklist_sections(parent_section_id);

ALTER TABLE public.checklist_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checklist_sections_owner ON public.checklist_sections;
CREATE POLICY checklist_sections_owner ON public.checklist_sections TO authenticated
USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);

GRANT SELECT,INSERT,UPDATE,DELETE ON public.checklist_sections TO authenticated;

-- One level only; parent and child categories must agree.
CREATE OR REPLACE FUNCTION public.validate_checklist_section_hierarchy() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.parent_section_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM checklist_sections p WHERE p.id=NEW.parent_section_id AND p.user_id=NEW.user_id
      AND p.parent_section_id IS NULL AND p.category=NEW.category
  ) THEN RAISE EXCEPTION 'invalid_checklist_section_parent'; END IF;
  IF EXISTS (SELECT 1 FROM checklist_sections c WHERE c.parent_section_id=NEW.id
    AND (NEW.parent_section_id IS NOT NULL OR c.category<>NEW.category)) THEN
    RAISE EXCEPTION 'invalid_checklist_section_children';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS checklist_section_hierarchy ON public.checklist_sections;
CREATE TRIGGER checklist_section_hierarchy BEFORE INSERT OR UPDATE ON public.checklist_sections
FOR EACH ROW EXECUTE FUNCTION public.validate_checklist_section_hierarchy();

-- Tasks now belong to a section.
ALTER TABLE public.checklist_items ADD COLUMN IF NOT EXISTS section_id uuid;

DO $$ BEGIN
  ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_section_owner_fk
    FOREIGN KEY(user_id,section_id) REFERENCES public.checklist_sections(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS checklist_items_section_idx
  ON public.checklist_items(user_id,section_id);

-- Backfill existing tasks into one section per category. Existing tasks,
-- completions and assignments remain intact.
DO $$
DECLARE r record; v_section uuid;
BEGIN
  FOR r IN SELECT DISTINCT user_id,category FROM public.checklist_items WHERE section_id IS NULL
  LOOP
    SELECT id INTO v_section FROM public.checklist_sections
      WHERE user_id=r.user_id AND category=r.category AND parent_section_id IS NULL
      ORDER BY sort_order,created_at,id LIMIT 1;
    IF v_section IS NULL THEN
      INSERT INTO public.checklist_sections(user_id,category,name,sort_order)
      VALUES(r.user_id,r.category,'Section A',1) RETURNING id INTO v_section;
    END IF;
    UPDATE public.checklist_items SET section_id=v_section
      WHERE user_id=r.user_id AND category=r.category AND section_id IS NULL;
  END LOOP;
END $$;

-- Section-level assignments. Existing item assignments are folded into their
-- section, keeping one owner per section and day.
ALTER TABLE public.checklist_assignments ADD COLUMN IF NOT EXISTS section_id uuid;

UPDATE public.checklist_assignments a
SET section_id=i.section_id
FROM public.checklist_items i
WHERE a.section_id IS NULL AND a.item_id=i.id AND i.section_id IS NOT NULL;

DELETE FROM public.checklist_assignments WHERE section_id IS NULL;

DELETE FROM public.checklist_assignments a
USING public.checklist_assignments b
WHERE a.section_id=b.section_id AND a.assigned_date=b.assigned_date
  AND a.user_id=b.user_id AND a.ctid>b.ctid;

ALTER TABLE public.checklist_assignments ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.checklist_assignments ALTER COLUMN section_id SET NOT NULL;

ALTER TABLE public.checklist_assignments
  DROP CONSTRAINT IF EXISTS checklist_assignments_item_id_assigned_date_key;

DO $$ BEGIN
  ALTER TABLE public.checklist_assignments ADD CONSTRAINT checklist_assignments_section_date_key
    UNIQUE(section_id,assigned_date);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.checklist_assignments ADD CONSTRAINT checklist_assignments_section_owner_fk
    FOREIGN KEY(user_id,section_id) REFERENCES public.checklist_sections(user_id,id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Sever the legacy item link so deleting a task does not delete its section
-- assignment.
UPDATE public.checklist_assignments SET item_id=NULL WHERE section_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS checklist_assignments_section_date
  ON public.checklist_assignments(user_id,section_id,assigned_date);

-- ---------------------------------------------------------------------------
-- Staff portal: only assigned sections and their tasks are exposed.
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
      'start_time',s.start_time,'end_time',s.end_time,'role',s.role) ORDER BY s.day_index,s.start_time)
      FROM shifts s WHERE s.user_id=e.user_id AND s.employee_id=e.id AND s.week=p_week
        AND s.status='published'),'[]'::jsonb),
    'checklist_items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',i.id,'section_id',sec.id,'section_name',sec.name,'category',i.category,
      'title',i.title,'description',i.description,'standard',i.standard,
      'sort_order',i.sort_order)
      ORDER BY i.category,sec.sort_order,sec.name,i.sort_order,i.id)
      FROM checklist_items i
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
      JOIN checklist_sections sec ON sec.user_id=i.user_id AND sec.id=i.section_id
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND a.assigned_date=p_date),'[]'::jsonb),
    'checklist_logs',COALESCE((SELECT jsonb_agg(to_jsonb(l)-'user_id') FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
        AND a.assigned_date=l.completed_date
      WHERE a.user_id=e.user_id AND a.employee_id=e.id AND l.completed_date=p_date),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.create_staff_checklist_photo_upload(p_token text,p_item_id uuid,p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e employees%ROWTYPE; v_path text:=gen_random_uuid()::text||'.jpg';
BEGIN
  SELECT * INTO e FROM employees WHERE access_token=p_token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_access_token'; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM checklist_items i
    JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
    WHERE i.id=p_item_id AND a.employee_id=e.id AND a.assigned_date=p_date
  ) THEN RAISE EXCEPTION 'item_not_assigned'; END IF;
  INSERT INTO checklist_photo_uploads(path,user_id,employee_id,item_id,assigned_date)
    VALUES(v_path,e.user_id,e.id,p_item_id,p_date);
  RETURN jsonb_build_object('bucket','checklist-photos','path',v_path);
END $$;

CREATE OR REPLACE FUNCTION public.can_upload_checklist_photo(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(
    SELECT 1 FROM checklist_photo_uploads t
    JOIN checklist_items i ON i.id=t.item_id AND i.user_id=t.user_id
    JOIN checklist_assignments a ON a.user_id=t.user_id AND a.section_id=i.section_id
      AND a.employee_id=t.employee_id AND a.assigned_date=t.assigned_date
    WHERE t.path=p_path AND t.expires_at>now()
  );
$$;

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
  IF NOT EXISTS(
    SELECT 1 FROM checklist_items i
    JOIN checklist_assignments a ON a.user_id=i.user_id AND a.section_id=i.section_id
    WHERE i.id=p_item_id AND a.employee_id=e.id AND a.assigned_date=p_date
  ) THEN RAISE EXCEPTION 'item_not_assigned'; END IF;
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

-- ---------------------------------------------------------------------------
-- Manager auto-assignment across top-level sections, with child-section split.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text,p_date date,p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  owner_id uuid:=auth.uid();
  staff uuid[];
  sections uuid[];
  n int;
  k int;
  j int;
  tmp uuid;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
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
      AND s.week=to_char(date_trunc('week',p_date::timestamp),'YYYY-MM-DD')
      AND s.day_index=extract(isodow FROM p_date)::int-1
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END
  ) eligible;
  n:=COALESCE(cardinality(staff),0);

  -- Retain assignments for sections that already have completion proof.
  DELETE FROM checklist_assignments a
  USING checklist_sections s
  WHERE a.section_id=s.id AND a.user_id=s.user_id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    AND NOT EXISTS(
      SELECT 1 FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      WHERE i.section_id=a.section_id AND i.user_id=a.user_id AND l.completed_date=p_date
    );

  IF n>0 THEN
    WITH parents AS (
      SELECT s.*,
        (EXISTS(SELECT 1 FROM checklist_sections c WHERE c.parent_section_id=s.id AND c.user_id=s.user_id)
          AND NOT EXISTS(
            SELECT 1 FROM checklist_logs l
            JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
            WHERE i.section_id=s.id AND i.user_id=s.user_id AND l.completed_date=p_date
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
    )
    SELECT array_agg(id ORDER BY id) INTO sections
    FROM active a
    WHERE NOT EXISTS(
      SELECT 1 FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      WHERE i.section_id=a.id AND i.user_id=owner_id AND l.completed_date=p_date
    );

    -- Explicit Fisher-Yates on BOTH arrays, followed by round-robin allocation.
    IF n>1 THEN FOR k IN REVERSE n..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=staff[k]; staff[k]:=staff[j]; staff[j]:=tmp;
    END LOOP; END IF;
    IF COALESCE(cardinality(sections),0)>1 THEN FOR k IN REVERSE cardinality(sections)..2 LOOP
      j:=floor(random()*k)::int+1; tmp:=sections[k]; sections[k]:=sections[j]; sections[j]:=tmp;
    END LOOP; END IF;

    FOR k IN 1..COALESCE(cardinality(sections),0) LOOP
      INSERT INTO checklist_assignments(user_id,section_id,employee_id,assigned_date)
      VALUES(owner_id,sections[k],staff[((k-1)%n)+1],p_date)
      ON CONFLICT(section_id,assigned_date) DO NOTHING;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('assignments',COALESCE((
    SELECT jsonb_agg(to_jsonb(a)) FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ),'[]'::jsonb));
END $$;

-- ---------------------------------------------------------------------------
-- Default data: Opening A/B and Closing A (split at 4) + A1/A2 + B/C/D.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.seed_default_checklist(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_open_a uuid; v_open_b uuid;
  v_close_a uuid; v_close_a1 uuid; v_close_a2 uuid;
  v_close_b uuid; v_close_c uuid; v_close_d uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'not_authorized'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text,1));
  IF EXISTS(SELECT 1 FROM checklist_items WHERE user_id=p_user_id)
    OR EXISTS(SELECT 1 FROM checklist_sections WHERE user_id=p_user_id) THEN RETURN; END IF;

  INSERT INTO checklist_sections(user_id,category,name,sort_order)
    VALUES(p_user_id,'Opening','Section A',1) RETURNING id INTO v_open_a;
  INSERT INTO checklist_sections(user_id,category,name,sort_order)
    VALUES(p_user_id,'Opening','Section B',2) RETURNING id INTO v_open_b;

  INSERT INTO checklist_sections(user_id,category,name,sort_order,split_at_staff)
    VALUES(p_user_id,'Closing','Section A',1,4) RETURNING id INTO v_close_a;
  INSERT INTO checklist_sections(user_id,category,name,sort_order,parent_section_id)
    VALUES(p_user_id,'Closing','Section A1',1,v_close_a) RETURNING id INTO v_close_a1;
  INSERT INTO checklist_sections(user_id,category,name,sort_order,parent_section_id)
    VALUES(p_user_id,'Closing','Section A2',2,v_close_a) RETURNING id INTO v_close_a2;
  INSERT INTO checklist_sections(user_id,category,name,sort_order)
    VALUES(p_user_id,'Closing','Section B',2) RETURNING id INTO v_close_b;
  INSERT INTO checklist_sections(user_id,category,name,sort_order)
    VALUES(p_user_id,'Closing','Section C',3) RETURNING id INTO v_close_c;
  INSERT INTO checklist_sections(user_id,category,name,sort_order)
    VALUES(p_user_id,'Closing','Section D',4) RETURNING id INTO v_close_d;

  INSERT INTO checklist_items(user_id,category,section_id,title,description,standard,sort_order) VALUES
    (p_user_id,'Opening',v_open_a,'Unlock doors & disarm alarm','Inspect the entrance, disarm the alarm and unlock customer doors.','Entrance clear, alarm disarmed and doors ready for opening.',1),
    (p_user_id,'Opening',v_open_a,'Turn on espresso machine & preheat ovens','Start the espresso machine and ovens; check temperature indicators.','Equipment reaches operating temperature with no warning lights.',2),
    (p_user_id,'Opening',v_open_a,'Count opening till / verify float','Count each denomination and compare the total with the opening float.','Float matches the approved amount; record any discrepancy before service.',3),
    (p_user_id,'Opening',v_open_b,'Stock pastry case and cups','Rotate pastries, label allergens and replenish cups at the service counter.','Fresh stock faces forward, labels are visible and cups are filled to par.',4),
    (p_user_id,'Opening',v_open_b,'Check restrooms & seating area','Inspect restrooms and wipe tables, chairs and customer touch points.','Surfaces clean and dry; soap, tissue and seating ready for customers.',5),
    (p_user_id,'Closing',v_close_a,'Reconcile registers and close till','Count cash and reconcile register totals against the daily sales report.','Totals match the report; discrepancies are documented and cash is secured.',1),
    (p_user_id,'Closing',v_close_a,'Clean machines and prep stations','Backflush the espresso machine and sanitize all preparation surfaces.','No residue on equipment; surfaces sanitized and left dry.',2),
    (p_user_id,'Closing',v_close_a1,'Count and reconcile all registers','Count cash and reconcile register totals against the daily sales report.','Totals match the report; discrepancies are documented and cash is secured.',3),
    (p_user_id,'Closing',v_close_a1,'Secure cash drawers','Remove cash drawers, count the float and store them in the safe.','Drawers empty, float verified and cash secured in the safe.',4),
    (p_user_id,'Closing',v_close_a2,'Backflush espresso machine','Run the cleaning cycle and wash removable machine parts.','No coffee residue; parts rinsed and left drying safely.',5),
    (p_user_id,'Closing',v_close_a2,'Sanitize prep stations','Clear counters and sanitize all food preparation surfaces.','Food stored safely; counters sanitized and dry.',6),
    (p_user_id,'Closing',v_close_b,'Take out trash & recycling','Empty bins, separate recycling and carry waste to the collection area.','All bins empty and the waste area clean and secure.',7),
    (p_user_id,'Closing',v_close_b,'Replace bin liners','Fit fresh liners in every bin and return them to their stations.','Every bin lined and positioned for the next day.',8),
    (p_user_id,'Closing',v_close_c,'Wipe tables and chairs','Wipe tables, chairs and customer touch points with approved cleaner.','Tables spotless, chairs aligned and aisles clear.',9),
    (p_user_id,'Closing',v_close_c,'Sweep entrance and patio','Sweep the entrance, patio and surrounding walkway.','Entrance and patio free of debris and ready for opening.',10),
    (p_user_id,'Closing',v_close_d,'Set alarm & lock doors','Check exits, turn off nonessential equipment and arm the alarm.','All doors locked, alarm armed and the premises secure.',11),
    (p_user_id,'Closing',v_close_d,'Turn off nonessential equipment','Switch off lights, signage and equipment that is not needed overnight.','Nonessential equipment off; essential refrigeration remains on.',12);
END $$;

REVOKE ALL ON FUNCTION public.create_staff_checklist_photo_upload(text,uuid,date),
  public.can_upload_checklist_photo(text),public.complete_staff_checklist_item(text,uuid,date,text,text),
  public.auto_assign_checklist(text,date,boolean),public.seed_default_checklist(uuid),
  public.get_staff_portal_data(text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_staff_checklist_photo_upload(text,uuid,date),
  public.can_upload_checklist_photo(text),public.complete_staff_checklist_item(text,uuid,date,text,text),
  public.get_staff_portal_data(text,text,date) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.auto_assign_checklist(text,date,boolean),public.seed_default_checklist(uuid) TO authenticated;
