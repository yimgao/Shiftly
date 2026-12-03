\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF;
RAISE NOTICE 'PASS: %',label; END $$;
CREATE FUNCTION pg_temp.rejects(statement text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: % [%]',label,SQLERRM; RETURN; END;
 RAISE EXCEPTION 'FAIL (accepted): %',label;
END $$;
CREATE TEMP TABLE evidence(path text,item_id uuid,employee_id uuid,token text,log_id uuid);
CREATE TEMP TABLE snapshot AS SELECT * FROM checklist_assignments WITH NO DATA;
GRANT ALL ON evidence,snapshot TO anon,authenticated;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);
SELECT seed_default_checklist(auth.uid());
SELECT pg_temp.ok((SELECT count(*)=9 AND bool_and(description<>'' AND standard<>'') FROM checklist_items),'seed structured defaults');
SELECT seed_default_checklist(auth.uid());
SELECT pg_temp.ok((SELECT count(*)=9 FROM checklist_items),'seed idempotent');
SELECT pg_temp.rejects($q$SELECT seed_default_checklist('22222222-2222-2222-2222-222222222222')$q$,'seed tenant auth guard');
INSERT INTO employees(id,user_id,name,role,color,access_token)
SELECT md5('employee'||n)::uuid,auth.uid(),'Staff '||n,'Barista','blue','staff-'||n FROM generate_series(1,4) n;
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
SELECT auth.uid(),md5('employee'||n)::uuid,'2026-12-07',0,CASE WHEN n=1 THEN '08:00' ELSE '14:00' END,'18:00','published' FROM generate_series(1,3) n;
-- A duplicate shift must not double-count staff; draft/future shifts do not qualify.
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status) VALUES
(auth.uid(),md5('employee1')::uuid,'2026-12-07',0,'08:00','18:00','published'),
(auth.uid(),md5('employee4')::uuid,'2026-12-07',0,'08:00','18:00','draft'),
(auth.uid(),md5('employee4')::uuid,'2026-12-07',1,'08:00','18:00','published');
SELECT auto_assign_checklist('Opening','2026-12-07');
SELECT pg_temp.ok((SELECT count(*)=3 AND count(DISTINCT employee_id)=1 AND min(employee_id::text)=md5('employee1')::uuid::text FROM checklist_assignments),'one opening worker receives every opening task');
SELECT auto_assign_checklist('Closing','2026-12-07');
SELECT pg_temp.ok((SELECT count(*)=4 AND count(DISTINCT employee_id)=3 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE category='Closing'),'three closing staff balanced round robin');
SELECT pg_temp.ok(NOT EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE parent_item_id IS NOT NULL),'below threshold uses parent');
INSERT INTO snapshot SELECT * FROM checklist_assignments;
SELECT auto_assign_checklist('Closing','2026-12-07');
SELECT pg_temp.ok(NOT EXISTS((SELECT * FROM snapshot EXCEPT SELECT * FROM checklist_assignments) UNION ALL (SELECT * FROM checklist_assignments EXCEPT SELECT * FROM snapshot)),'refresh persists exact assignment rows');
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
VALUES(auth.uid(),md5('employee4')::uuid,'2026-12-07',0,'14:00','18:00','published');
SELECT auto_assign_checklist('Closing','2026-12-07',true);
SELECT pg_temp.ok((SELECT count(*)=5 AND count(DISTINCT employee_id)=4 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE category='Closing'),'four closing staff distribute split tasks');
SELECT pg_temp.ok((SELECT count(*)=2 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE parent_item_id IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE split_at_staff IS NOT NULL),'split replaces parent with A1 and A2');
INSERT INTO evidence(item_id,employee_id,token) SELECT a.item_id,a.employee_id,e.access_token FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id JOIN employees e ON e.id=a.employee_id WHERE i.parent_item_id IS NOT NULL LIMIT 1;
RESET ROLE;
-- Second tenant has private data and cannot reference the first tenant's relations.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color,access_token) VALUES(md5('outsider')::uuid,auth.uid(),'Private Person','Owner','red','outsider');
SELECT pg_temp.ok((SELECT count(*)=0 FROM checklist_assignments),'assignment RLS isolation');
SELECT pg_temp.rejects($q$INSERT INTO checklist_assignments(user_id,item_id,employee_id,assigned_date) SELECT auth.uid(),item_id,md5('outsider')::uuid,'2026-12-08' FROM evidence$q$,'cross-tenant assignment item rejected');
SELECT pg_temp.rejects($q$INSERT INTO checklist_assignments(user_id,item_id,employee_id,assigned_date) SELECT auth.uid(),id,md5('employee1')::uuid,'2026-12-07' FROM checklist_items LIMIT 1$q$,'cross-tenant assignment employee rejected');
SELECT pg_temp.rejects($q$INSERT INTO checklist_items(user_id,category,title,parent_item_id) SELECT auth.uid(),'Closing','bad',item_id FROM evidence$q$,'cross-tenant parent rejected');
SELECT pg_temp.rejects($q$INSERT INTO checklist_logs(user_id,item_id,completed_date) SELECT auth.uid(),item_id,'2026-12-07' FROM evidence$q$,'cross-tenant log rejected');
SELECT pg_temp.rejects($q$INSERT INTO shifts(user_id,employee_id,week,day_index) VALUES(auth.uid(),md5('employee1')::uuid,'2026-12-07',0)$q$,'cross-tenant shift rejected');
RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.rejects($q$SELECT auto_assign_checklist('Opening','2026-12-07')$q$,'anonymous assignment forbidden');
SELECT pg_temp.rejects($q$SELECT get_staff_portal_data('invalid','2026-12-07','2026-12-07')$q$,'invalid portal token');
SELECT pg_temp.ok(NOT (get_staff_portal_data('staff-1','2026-12-07','2026-12-07') ? 'team_shifts'),'portal omits team_shifts key');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('staff-1','2026-12-07','2026-12-07')->'my_shifts')=2,'portal own published shifts only');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('staff-4','2026-12-07','2026-12-07')->'my_shifts')=2,'draft shifts excluded');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('staff-1','2026-12-14','2026-12-08')->'my_shifts')=0
AND jsonb_array_length(get_staff_portal_data('staff-1','2026-12-14','2026-12-08')->'checklist_items')=0,'portal week and assigned date scoped');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('outsider','2026-12-07','2026-12-07')->'checklist_items')=0,'other tenant sees no assigned tasks');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item('invalid',item_id,'2026-12-07','photo',NULL) FROM evidence$q$,'completion invalid token');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item('outsider',item_id,'2026-12-07','photo',NULL) FROM evidence$q$,'completion cross-tenant denied');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item(token,item_id,'2026-12-07','  ',NULL) FROM evidence$q$,'blank photo denied');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item(token,item_id,'2026-12-07',NULL,NULL) FROM evidence$q$,'null photo denied');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item(token,item_id,'2026-12-07','https://fake/photo.jpg',NULL) FROM evidence$q$,'unverified photo denied');
SELECT pg_temp.rejects($q$SELECT create_staff_checklist_photo_upload('outsider',item_id,'2026-12-07') FROM evidence$q$,'upload ticket requires assignment');
UPDATE evidence SET path=create_staff_checklist_photo_upload(token,item_id,'2026-12-07')->>'path';
SELECT pg_temp.rejects($q$SELECT * FROM checklist_photo_uploads$q$,'private upload tickets hidden');
SELECT pg_temp.rejects($q$INSERT INTO storage.objects(bucket_id,name) VALUES('checklist-photos','arbitrary.jpg')$q$,'unticketed upload denied');
INSERT INTO storage.objects(bucket_id,name) SELECT 'checklist-photos',path FROM evidence;
SELECT pg_temp.rejects($q$INSERT INTO storage.objects(bucket_id,name) SELECT 'checklist-photos',path FROM evidence$q$,'ticket cannot overwrite existing object');
UPDATE evidence SET log_id=(complete_staff_checklist_item(token,item_id,'2026-12-07','https://example.supabase.co/storage/v1/object/public/checklist-photos/'||path,'Finished safely')->>'id')::uuid;
SELECT pg_temp.ok((SELECT (complete_staff_checklist_item(token,item_id,'2026-12-07',path,'changed')->>'id')::uuid=log_id FROM evidence),'completion retry is idempotent');
SELECT pg_temp.ok((SELECT jsonb_array_length(get_staff_portal_data(token,'2026-12-07','2026-12-07')->'checklist_logs')=1 FROM evidence),'assignee sees own completion');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('outsider','2026-12-07','2026-12-07')->'checklist_logs')=0,'logs hidden from other tenant');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);
SELECT pg_temp.ok((SELECT notes='Finished safely' FROM checklist_logs WHERE id=(SELECT log_id FROM evidence)),'retry preserves original notes');
-- Staffing reduction keeps completed split child and its sibling, never adds parent.
DELETE FROM shifts WHERE employee_id=md5('employee4')::uuid;
SELECT auto_assign_checklist('Closing','2026-12-07',true);
SELECT pg_temp.ok(EXISTS(SELECT 1 FROM checklist_assignments a JOIN evidence e ON e.item_id=a.item_id AND e.employee_id=a.employee_id)
AND EXISTS(SELECT 1 FROM checklist_logs l JOIN evidence e ON e.log_id=l.id),'force preserves completed assignee and log');
SELECT pg_temp.ok((SELECT count(*)=2 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE parent_item_id IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE split_at_staff IS NOT NULL),'completed child freezes split mode below threshold');
SELECT pg_temp.ok(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(get_staff_portal_data('staff-1','2026-12-07','2026-12-07')->'checklist_items') x
WHERE NOT (x ? 'description' AND x ? 'standard') OR NOT EXISTS(SELECT 1 FROM checklist_assignments a WHERE a.item_id=(x->>'id')::uuid AND employee_id=md5('employee1')::uuid)),'portal details and assignment ownership');
SELECT pg_temp.rejects($q$INSERT INTO checklist_assignments(user_id,item_id,employee_id,assigned_date) SELECT user_id,item_id,employee_id,assigned_date FROM checklist_assignments LIMIT 1$q$,'assignment date uniqueness');
SELECT pg_temp.rejects($q$UPDATE checklist_items SET parent_item_id=id WHERE parent_item_id IS NULL$q$,'self parent rejected');
-- A separate day tests completed parent staying unsplit after staffing grows.
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
SELECT auth.uid(),md5('employee'||n)::uuid,'2026-12-07',2,'14:00','17:00','published' FROM generate_series(1,3) n;
SELECT auto_assign_checklist('Closing','2026-12-09');
INSERT INTO checklist_logs(user_id,item_id,completed_date,completed_by)
SELECT auth.uid(),id,'2026-12-09','Manager' FROM checklist_items WHERE split_at_staff=4;
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
VALUES(auth.uid(),md5('employee4')::uuid,'2026-12-07',2,'14:00','17:00','published');
SELECT auto_assign_checklist('Closing','2026-12-09',true);
SELECT pg_temp.ok(EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE a.assigned_date='2026-12-09' AND i.split_at_staff=4)
AND NOT EXISTS(SELECT 1 FROM checklist_assignments a JOIN checklist_items i ON i.id=a.item_id WHERE a.assigned_date='2026-12-09' AND i.parent_item_id IS NOT NULL),'completed parent freezes unsplit mode at four staff');
SELECT auto_assign_checklist('Opening','2026-12-10');
SELECT pg_temp.ok(NOT EXISTS(SELECT 1 FROM checklist_assignments WHERE assigned_date='2026-12-10'),'no eligible staff yields no assignments');
RESET ROLE;
-- Expiry and write-once storage semantics execute under anon RLS, not superuser.
UPDATE checklist_photo_uploads SET expires_at=now()-interval '1 minute';
SET ROLE anon;
SELECT pg_temp.ok(NOT (SELECT can_upload_checklist_photo(path) FROM evidence),'expired upload capability denied');
WITH changed AS (UPDATE storage.objects SET name='overwritten.jpg' RETURNING *)
SELECT pg_temp.ok((SELECT count(*)=0 FROM changed),'anonymous storage update denied');
WITH removed AS (DELETE FROM storage.objects RETURNING *)
SELECT pg_temp.ok((SELECT count(*)=0 FROM removed),'anonymous storage delete denied');
SELECT pg_temp.rejects($q$SELECT complete_staff_checklist_item(CASE WHEN token='staff-1' THEN 'staff-2' ELSE 'staff-1' END,item_id,'2026-12-07',path,NULL) FROM evidence$q$,'same-tenant unassigned employee cannot complete');
SELECT pg_temp.ok((SELECT jsonb_array_length(get_staff_portal_data(CASE WHEN token='staff-1' THEN 'staff-2' ELSE 'staff-1' END,'2026-12-07','2026-12-07')->'checklist_logs')=0 FROM evidence),'same-tenant peer cannot read completion');
RESET ROLE;
SELECT pg_temp.ok(to_regprocedure('public.toggle_staff_checklist_item(text,uuid,date)') IS NULL,'old toggle RPC removed');
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid='checklist_assignments'::regclass)
AND EXISTS(SELECT 1 FROM pg_policies WHERE tablename='checklist_assignments'),'assignment RLS enabled and policy attached');
SELECT pg_temp.ok((SELECT public AND file_size_limit=5242880 AND allowed_mime_types=ARRAY['image/jpeg'] FROM storage.buckets WHERE id='checklist-photos'),'public bucket enforces 5MiB JPEG configuration');
SELECT pg_temp.ok((SELECT count(*)=2 FROM pg_policies WHERE schemaname='storage' AND policyname LIKE 'checklist_photos_%'),'storage read and insert policies exist');
ROLLBACK;
\echo ALL STRUCTURED CHECKLIST ASSERTIONS PASSED
