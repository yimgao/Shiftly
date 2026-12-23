\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF; RAISE NOTICE 'PASS: %',label; END $$;
CREATE FUNCTION pg_temp.rejects(statement text,expected text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN
  IF position(expected in SQLERRM)=0 THEN RAISE EXCEPTION 'FAIL: %, unexpected error %',label,SQLERRM; END IF;
  RAISE NOTICE 'PASS: %',label; RETURN;
 END;
 RAISE EXCEPTION 'FAIL accepted: %',label;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at)
SELECT md5(n::text)::uuid,'user'||n||'@example.com',CASE WHEN n=4 THEN NULL ELSE now() END FROM generate_series(1,7) n;
CREATE TEMP TABLE evidence(label text PRIMARY KEY,data jsonb);
GRANT ALL ON evidence TO authenticated;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT pg_temp.ok(get_my_store()=jsonb_build_object('owner_user_id',auth.uid(),'role','owner'),'new owner provision');
SELECT pg_temp.ok(get_my_store()=get_my_store(),'idempotent store selection');
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color,access_token) VALUES(md5('staff1')::uuid,auth.uid(),'Staff One','Barista','blue','staff-secret-1');
-- Shiftly weeks start on Sunday and shifts.day_index counts 0=Sunday..6=Saturday.
-- 2026-12-07 is a Monday, so it lives in the week that opens on 2026-12-06.
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status) VALUES
(auth.uid(),md5('staff1')::uuid,'2026-12-06',1,'08:00','18:00','published'),
(auth.uid(),md5('staff1')::uuid,'2026-12-06',2,'08:00','18:00','draft');
INSERT INTO evidence VALUES('invite',create_store_invitation(' User2@EXAMPLE.com '));
INSERT INTO evidence SELECT 'invite_id',x FROM jsonb_array_elements(list_store_invitations()) x WHERE x->>'email'='user2@example.com';
SELECT pg_temp.ok((SELECT length(data->>'token')=64 AND data->>'email'='user2@example.com' FROM evidence WHERE label='invite'),'strong token and email normalization');
SELECT pg_temp.ok(NOT (list_store_invitations()->0 ? 'token') AND NOT (list_store_invitations()->0 ? 'token_hash'),'invitation list redacts secrets');
-- The invitation table is RPC-only by design: migration 20261203050000 revokes
-- table privileges from `authenticated` so the token hash can never be read
-- directly, not even "to see zero rows". The correct assertion is therefore
-- that the whole statement is refused, not that it returns an empty set.
SELECT pg_temp.rejects('SELECT count(*) FROM store_invitations','permission denied','invitation table unreadable by direct reads');
SELECT pg_temp.rejects('INSERT INTO store_memberships VALUES(auth.uid(),auth.uid(),''owner'',now())','permission denied','membership direct writes forbidden');
INSERT INTO evidence VALUES('unverified',create_store_invitation('user4@example.com'));
INSERT INTO evidence VALUES('expired',create_store_invitation('user5@example.com'));
INSERT INTO evidence VALUES('revoked',create_store_invitation('user6@example.com'));
INSERT INTO evidence VALUES('occupied',create_store_invitation('user3@example.com'));
INSERT INTO evidence VALUES('replaced',create_store_invitation('user7@example.com'));
INSERT INTO evidence VALUES('replacement',create_store_invitation('user7@example.com'));
SELECT revoke_store_invitation((SELECT (x->>'id')::uuid FROM jsonb_array_elements(list_store_invitations()) x WHERE x->>'email'='user6@example.com'));
-- Test setup only: ageing an invitation requires writing the invitation table
-- directly, which `authenticated` is deliberately not allowed to do
-- (migration 20261203050000 makes the table RPC-only). Run the setup as the
-- privileged role and switch straight back, so every assertion below still
-- runs as `authenticated`.
SET ROLE postgres;
UPDATE store_invitations SET expires_at=now()-interval '1 second' WHERE email='user5@example.com';
-- The digest check also needs to read the invitation table, so it runs as the
-- privileged role too. It asserts a server-side integrity property (the row
-- holds a SHA256 digest, never the token itself), not a user-facing read.
SELECT pg_temp.ok((SELECT octet_length(token_hash)=32 AND encode(token_hash,'hex')<>e.data->>'token' FROM store_invitations i JOIN evidence e ON e.label='invite' WHERE i.email='user2@example.com'),'database stores only SHA256 digest');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',md5('3')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM employees),'unrelated tenant cannot read owner employees');
SELECT get_my_store();
SELECT seed_default_checklist(auth.uid());
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='invite'$q$,'invitation_email_mismatch','email binding');
-- An account that already owns a store may still accept an invitation:
-- the join adds a manager membership and leaves the owner's own store alone.
SELECT pg_temp.ok((SELECT accept_store_invitation(data->>'token')->>'role'='manager' FROM evidence WHERE label='occupied'),'own store does not block joining another store');
SELECT pg_temp.ok((SELECT count(*)=2 FROM store_memberships WHERE member_user_id=md5('3')::uuid),'own store and joined store both kept');
SELECT pg_temp.rejects($q$SELECT revoke_store_invitation((data->>'id')::uuid) FROM evidence WHERE label='invite_id'$q$,'invitation_not_found','other owner cannot revoke');
SELECT pg_temp.rejects($q$SELECT seed_default_checklist(md5('1')::uuid)$q$,'not_authorized','other tenant seed guard');
SELECT set_config('request.jwt.claim.sub',md5('4')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='unverified'$q$,'email_not_confirmed','unverified email forbidden');
SELECT set_config('request.jwt.claim.sub',md5('5')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='expired'$q$,'invalid_or_expired_invitation','expiry enforced');
SELECT set_config('request.jwt.claim.sub',md5('6')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='revoked'$q$,'invalid_or_expired_invitation','revocation enforced');
SELECT set_config('request.jwt.claim.sub',md5('7')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='replaced'$q$,'invalid_or_expired_invitation','reinvitation invalidates previous token');
SELECT pg_temp.ok((SELECT accept_store_invitation(data->>'token')->>'role'='manager' FROM evidence WHERE label='replacement'),'join works before any store provisioning');
SELECT set_config('request.jwt.claim.sub',md5('3')::uuid::text,true);
INSERT INTO evidence VALUES('second-store',create_store_invitation('user7@example.com'));
SELECT set_config('request.jwt.claim.sub',md5('7')::uuid::text,true);
-- A manager may hold memberships in several stores at once.
SELECT pg_temp.ok((SELECT accept_store_invitation(data->>'token')->>'role'='manager' FROM evidence WHERE label='second-store'),'manager may join a second store');
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT remove_store_member(md5('7')::uuid);
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT get_my_store();
SELECT pg_temp.rejects($q$SELECT accept_store_invitation('bad')$q$,'invalid_or_expired_invitation','malformed token rejected');
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(repeat('0',64))$q$,'invalid_or_expired_invitation','unknown token rejected');
SELECT pg_temp.ok((SELECT (r->>'owner_user_id')::uuid=md5('1')::uuid AND (r->>'role')='manager' FROM (SELECT accept_store_invitation(data->>'token') AS r FROM evidence WHERE label='invite') s),'empty auto-provisioned store joins invited owner');
-- Joining does not yank the user out of their own store: the effective store stays
-- the account's own owner store, and the joined store appears in the switcher.
SELECT pg_temp.ok((get_my_store()->>'owner_user_id')::uuid=md5('2')::uuid AND (get_my_store()->>'role')='owner','effective store stays on own store after joining');
SELECT pg_temp.ok((SELECT count(*)=2 FROM store_memberships WHERE member_user_id=md5('2')::uuid),'joined store appears alongside own store');
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(data->>'token') FROM evidence WHERE label='invite'$q$,'invalid_or_expired_invitation','single use enforced');
-- The joiner now holds both stores. Manager-scoped assertions below run in the
-- joined store, reached by the explicit store switch the UI performs.
SELECT set_active_store(md5('1')::uuid);
SELECT pg_temp.ok((active_store_owner()=md5('1')::uuid) AND (active_store_role()='manager'),'switching into the joined store is explicit');
-- The owner plus both accepted joiners (user2 and user3) are members of the shared store.
SELECT pg_temp.ok(jsonb_array_length(list_store_members())=3,'members scoped to shared store');
SELECT pg_temp.rejects($q$SELECT create_store_invitation('user5@example.com')$q$,'owner_required','manager cannot invite');
SELECT pg_temp.rejects($q$SELECT remove_store_member(md5('1')::uuid)$q$,'owner_required','manager cannot remove owner');
SELECT pg_temp.rejects($q$SELECT list_store_invitations()$q$,'owner_required','manager cannot list invitations');
SELECT pg_temp.rejects($q$SELECT revoke_store_invitation(gen_random_uuid())$q$,'owner_required','manager cannot revoke invitations');
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees),'manager sees owner staff');
SELECT pg_temp.ok((SELECT bool_and(user_id=md5('1')::uuid) FROM checklist_sections),'manager does not see other store sections');
SELECT seed_default_checklist(md5('1')::uuid);
SELECT pg_temp.ok((SELECT count(*)=17 FROM checklist_items),'manager seed targets existing owner and is idempotent');
SELECT pg_temp.rejects($q$SELECT seed_default_checklist(auth.uid())$q$,'not_authorized','manager cannot seed separate personal tenant');
INSERT INTO employees(id,user_id,name,role,color) VALUES(md5('newstaff')::uuid,md5('1')::uuid,'New','Barista','green');
UPDATE employees SET name='Updated' WHERE id=md5('newstaff')::uuid;
SELECT pg_temp.ok((SELECT name='Updated' FROM employees WHERE id=md5('newstaff')::uuid),'manager shared create and update');
DELETE FROM employees WHERE id=md5('newstaff')::uuid;
SELECT pg_temp.ok(NOT EXISTS(SELECT 1 FROM employees WHERE id=md5('newstaff')::uuid),'manager shared delete');
SELECT pg_temp.rejects($q$INSERT INTO employees(user_id,name,role,color) VALUES(md5('3')::uuid,'Bad','Barista','red')$q$,'row-level security','cross tenant insert denied');
SELECT pg_temp.rejects($q$UPDATE employees SET user_id=md5('3')::uuid WHERE id=md5('staff1')::uuid$q$,'row-level security','cannot move shared rows across stores');
SELECT pg_temp.rejects($q$INSERT INTO employees(user_id,name,role,color) VALUES(auth.uid(),'Bad','Barista','red')$q$,'row-level security','manager cannot create ambiguous personal data');
SELECT pg_temp.ok(jsonb_array_length(auto_assign_checklist('Opening','2026-12-07')->'assignments')=2,'manager autoassign uses owner published shifts');
SELECT pg_temp.ok((SELECT count(*)=2 AND bool_and(user_id=md5('1')::uuid) FROM checklist_assignments),'assignments shared and tenant keyed');
INSERT INTO evidence SELECT 'task',jsonb_build_object('id',i.id) FROM checklist_items i JOIN checklist_assignments a ON a.section_id=i.section_id LIMIT 1;
-- Exercise write policy checks on every shared business table.
INSERT INTO checklist_sections(id,user_id,category,name) VALUES(md5('extra-section')::uuid,md5('1')::uuid,'Opening','Extra');
INSERT INTO checklist_items(id,user_id,category,section_id,title) VALUES(md5('extra-task')::uuid,md5('1')::uuid,'Opening',md5('extra-section')::uuid,'Extra task');
INSERT INTO checklist_assignments(user_id,section_id,employee_id,assigned_date) VALUES(md5('1')::uuid,md5('extra-section')::uuid,md5('staff1')::uuid,'2026-12-08');
INSERT INTO checklist_logs(user_id,item_id,completed_date) VALUES(md5('1')::uuid,md5('extra-task')::uuid,'2026-12-08');
UPDATE checklist_sections SET name='Changed' WHERE id=md5('extra-section')::uuid;
UPDATE checklist_items SET title='Changed' WHERE id=md5('extra-task')::uuid;
UPDATE checklist_assignments SET assigned_date='2026-12-09' WHERE section_id=md5('extra-section')::uuid;
UPDATE checklist_logs SET notes='Changed' WHERE item_id=md5('extra-task')::uuid;
UPDATE shifts SET end_time='19:00' WHERE employee_id=md5('staff1')::uuid;
SELECT pg_temp.ok((SELECT name='Changed' FROM checklist_sections WHERE id=md5('extra-section')::uuid) AND (SELECT title='Changed' FROM checklist_items WHERE id=md5('extra-task')::uuid) AND (SELECT notes='Changed' FROM checklist_logs WHERE item_id=md5('extra-task')::uuid) AND (SELECT assigned_date='2026-12-09' FROM checklist_assignments WHERE section_id=md5('extra-section')::uuid) AND (SELECT bool_and(end_time='19:00') FROM shifts),'manager shared writes across all checklist and schedule tables');
DELETE FROM checklist_logs WHERE item_id=md5('extra-task')::uuid;
DELETE FROM checklist_assignments WHERE section_id=md5('extra-section')::uuid;
DELETE FROM checklist_items WHERE id=md5('extra-task')::uuid;
DELETE FROM checklist_sections WHERE id=md5('extra-section')::uuid;
SELECT pg_temp.ok(NOT EXISTS(SELECT 1 FROM checklist_sections WHERE id=md5('extra-section')::uuid) AND NOT EXISTS(SELECT 1 FROM checklist_items WHERE id=md5('extra-task')::uuid) AND NOT EXISTS(SELECT 1 FROM checklist_logs WHERE item_id=md5('extra-task')::uuid) AND NOT EXISTS(SELECT 1 FROM checklist_assignments WHERE section_id=md5('extra-section')::uuid),'manager shared deletes across checklist tables');
SELECT pg_temp.rejects($q$INSERT INTO shifts(user_id,employee_id,week,day_index) VALUES(md5('3')::uuid,md5('staff1')::uuid,'2026-12-06',1)$q$,'row-level security','manager cannot insert foreign tenant schedule');
SELECT set_config('request.jwt.claim.sub',md5('3')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM shifts) AND (SELECT count(*)=0 FROM checklist_assignments) AND (SELECT count(*)=0 FROM checklist_logs) AND (SELECT bool_and(user_id=auth.uid()) FROM checklist_items) AND (SELECT bool_and(user_id=auth.uid()) FROM checklist_sections),'all six business tables isolate unrelated store');
WITH changed AS (UPDATE employees SET name='Intrusion' WHERE id=md5('staff1')::uuid RETURNING *) SELECT pg_temp.ok((SELECT count(*)=0 FROM changed),'cross tenant update changes zero rows');
WITH removed AS (DELETE FROM employees WHERE id=md5('staff1')::uuid RETURNING *) SELECT pg_temp.ok((SELECT count(*)=0 FROM removed),'cross tenant delete changes zero rows');
RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.rejects('SELECT get_my_store()','permission denied','anonymous store access denied');
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(repeat('0',64))$q$,'permission denied','anonymous invitation acceptance denied');
SELECT pg_temp.rejects($q$SELECT get_staff_portal_data('wrong','2026-12-07','2026-12-07')$q$,'invalid_access_token','invalid staff token still denied');
SELECT pg_temp.ok(NOT(get_staff_portal_data('staff-secret-1','2026-12-06','2026-12-07') ? 'team_shifts'),'staff privacy no team shifts');
SELECT pg_temp.ok(jsonb_array_length(get_staff_portal_data('staff-secret-1','2026-12-06','2026-12-07')->'my_shifts')=1,'staff sees only own published shifts');
SELECT pg_temp.rejects('SELECT * FROM checklist_photo_uploads','permission denied','staff upload tickets remain private');
SELECT pg_temp.rejects($q$INSERT INTO storage.objects(bucket_id,name) VALUES('checklist-photos','fake.jpg')$q$,'row-level security','storage still requires upload capability');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT remove_store_member(auth.uid())$q$,'cannot_remove_owner','owner cannot remove self');
SELECT remove_store_member(md5('2')::uuid);
-- The shared store holds the owner plus the joiner that was not removed
-- (user3 accepted an invitation earlier in this test), so two remain.
SELECT pg_temp.ok(jsonb_array_length(list_store_members())=2,'owner removes manager');
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM employees),'removed manager loses shared access immediately');
SELECT pg_temp.rejects($q$SELECT seed_default_checklist(md5('1')::uuid)$q$,'not_authorized','removed manager loses privileged RPC access');
SELECT pg_temp.ok(get_my_store()->>'role'='owner' AND get_my_store()->>'owner_user_id'=auth.uid()::text,'removed manager has deterministic new personal store');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*)=8 AND bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('employees'::regclass,'shifts'::regclass,'checklist_items'::regclass,'checklist_logs'::regclass,'checklist_sections'::regclass,'checklist_assignments'::regclass,'store_memberships'::regclass,'store_invitations'::regclass)),'all business and membership tables RLS enabled');
-- Every tenant-scoped business table must carry the isolation policy. The
-- check is list-driven so new tables fail loudly instead of drifting the
-- expected count.
SELECT pg_temp.ok(
  (SELECT count(*) = (SELECT count(*) FROM unnest(ARRAY[
      'employees','shifts','checklist_items','checklist_logs',
      'checklist_sections','checklist_assignments','checklist_monitoring_snapshots'
    ]) AS t(name))
     FROM pg_policies
    WHERE schemaname='public' AND policyname='store_members_access'
      AND tablename = ANY(ARRAY[
        'employees','shifts','checklist_items','checklist_logs',
        'checklist_sections','checklist_assignments','checklist_monitoring_snapshots'
      ])),
  'all business policies migrated');
SELECT pg_temp.ok((SELECT count(*)=0 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosecdef AND p.proname IN ('seed_default_checklist','auto_assign_checklist') AND (p.prosrc LIKE '%owner_id uuid:=auth.uid()%' OR p.prosrc LIKE '%auth.uid() IS DISTINCT FROM p_user_id%')),'no stale manager RPC tenant checks');
SELECT pg_temp.ok((SELECT count(*)=2 FROM pg_policies WHERE schemaname='storage' AND policyname IN ('checklist_photos_public_read','checklist_photos_ticket_insert')),'storage capability policies preserved');
ROLLBACK;
SELECT 'ALL SHARED STORE ASSERTIONS PASSED';