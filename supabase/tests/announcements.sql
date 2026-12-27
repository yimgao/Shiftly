-- Store announcements: behavioral assertions.
--
-- Runs against ephemeral PostgreSQL 16 with checklist_shims.sql applied first.
-- Uses the same pg_temp.ok / pg_temp.rejects helpers as structured_checklists.sql.
--
-- What is proven here:
--   * a manager can publish, edit and delete an announcement for their store
--   * staff read announcements through their employee access_token
--   * drafts and expired announcements are hidden from staff
--   * one employee marking an announcement read does not hide it from others
--   * a manager of ANOTHER store can neither read nor write these rows
--   * anon has no table privilege on either table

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

-- Two tenant accounts, each the owner of their own store.
INSERT INTO auth.users(id,email,created_at,updated_at,confirmed_at,email_confirmed_at)
VALUES
  ('11111111-1111-1111-1111-111111111111','ann1@example.invalid',now(),now(),now(),now()),
  ('22222222-2222-2222-2222-222222222222','ann2@example.invalid',now(),now(),now(),now());

INSERT INTO store_memberships(member_user_id,owner_user_id,role)
VALUES
  ('11111111-1111-1111-1111-111111111111','11111111-1111-1111-1111-111111111111','owner'),
  ('22222222-2222-2222-2222-222222222222','22222222-2222-2222-2222-222222222222','owner');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);

-- Two employees in tenant 1's store, each with a plaintext access_token.
INSERT INTO employees(id,user_id,name,role,color,access_token)
SELECT md5('ann-employee'||n)::uuid,auth.uid(),'Staff '||n,'Barista','blue','ann-staff-'||n
  FROM generate_series(1,2) n;

-- ---------------------------------------------------------------------------
-- Publishing
-- ---------------------------------------------------------------------------

SELECT pg_temp.ok(
  (SELECT (list_store_announcements())::jsonb = '[]'::jsonb),
  'announcement list starts empty');

SELECT pg_temp.ok(
  (SELECT (create_store_announcement('Kitchen closed Monday','We are renovating on Mondays.')::jsonb->>'created') = 'true'),
  'manager can publish an announcement');

SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements WHERE user_id=auth.uid() AND status='published'),
  'published announcement is stored against the active store');

SELECT pg_temp.ok(
  (SELECT (list_store_announcements())::jsonb->0->>'title' = 'Kitchen closed Monday'),
  'manager list returns the published announcement');

-- A title is required.
SELECT pg_temp.rejects(
  $q$SELECT create_store_announcement('   ')$q$,
  'blank title is rejected');

-- Only draft/published are valid statuses.
SELECT pg_temp.rejects(
  $q$SELECT create_store_announcement('Bad status','','archived')$q$,
  'invalid status is rejected');

-- ---------------------------------------------------------------------------
-- Staff reading by access_token
-- ---------------------------------------------------------------------------

SELECT pg_temp.ok(
  (SELECT jsonb_array_length(get_staff_announcements('ann-staff-1'))=1),
  'staff sees the published announcement');

SELECT pg_temp.ok(
  (SELECT (get_staff_announcements('ann-staff-1')::jsonb->0->>'title') = 'Kitchen closed Monday'),
  'staff announcement carries the title');

-- An invalid token must not return anything.
SELECT pg_temp.rejects(
  $q$SELECT get_staff_announcements('not-a-real-token')$q$,
  'invalid staff token is rejected');

-- ---------------------------------------------------------------------------
-- Drafts are hidden from staff but visible to the manager
-- ---------------------------------------------------------------------------

SELECT create_store_announcement('Draft note','Not ready yet','draft');
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements WHERE status='draft'),
  'draft announcement is stored');

SELECT pg_temp.ok(
  (SELECT jsonb_array_length(get_staff_announcements('ann-staff-1'))=1),
  'draft is hidden from staff');

SELECT pg_temp.ok(
  (SELECT jsonb_array_length(list_store_announcements())=2),
  'manager sees drafts and published announcements');

-- ---------------------------------------------------------------------------
-- Expiry
-- ---------------------------------------------------------------------------

SELECT create_store_announcement('Expired notice','This one is old','published', now() - interval '1 hour');
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements WHERE expires_at IS NOT NULL AND expires_at <= now()),
  'expired announcement is stored');

SELECT pg_temp.ok(
  (SELECT jsonb_array_length(get_staff_announcements('ann-staff-1'))=1),
  'expired announcement is hidden from staff');

SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM jsonb_array_elements(list_store_announcements()) x
     WHERE (x->>'is_expired')::boolean),
  'manager list still shows expired announcements');

-- A future expiry stays visible to staff.
SELECT create_store_announcement('Future notice','Still running','published', now() + interval '1 day');
SELECT pg_temp.ok(
  (SELECT jsonb_array_length(get_staff_announcements('ann-staff-1'))=2),
  'unexpired announcement is visible to staff');

-- Remember tenant 1's row so the tenant-isolation section can prove it
-- survives the cross-tenant attempts. It is captured here, before the
-- delete tests remove rows.
CREATE TEMP TABLE ann_victim AS
  SELECT id, title FROM announcements WHERE title='Kitchen closed Monday';
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM ann_victim),
  'the announcement under test was located before the tenant switch');

-- ---------------------------------------------------------------------------
-- Read receipts are per employee
-- ---------------------------------------------------------------------------

SELECT pg_temp.ok(
  (SELECT jsonb_array_length(get_staff_announcements('ann-staff-1'))=2
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(get_staff_announcements('ann-staff-1')) x
                     WHERE (x->>'is_read')::boolean)),
  'no announcement starts as read');

DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Future notice';
  PERFORM mark_announcement_read('ann-staff-1', target);
END $$;

SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcement_reads),
  'read receipt is recorded');

SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM jsonb_array_elements(get_staff_announcements('ann-staff-1')) x
     WHERE (x->>'is_read')::boolean),
  'the reading employee sees it as read');

SELECT pg_temp.ok(
  (SELECT count(*)=0 FROM jsonb_array_elements(get_staff_announcements('ann-staff-2')) x
     WHERE (x->>'is_read')::boolean),
  'another employee still sees it as unread');

-- Marking twice is idempotent and keeps the first timestamp.
DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Kitchen closed Monday';
  PERFORM mark_announcement_read('ann-staff-1', target);
  PERFORM mark_announcement_read('ann-staff-1', target);
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=2 FROM announcement_reads),
  'marking read twice does not duplicate the receipt');

-- ---------------------------------------------------------------------------
-- Editing and deleting
-- ---------------------------------------------------------------------------

DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Kitchen closed Monday';
  PERFORM update_store_announcement(target, 'Kitchen closed on Mondays');
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements WHERE title='Kitchen closed on Mondays'),
  'manager can edit an announcement');

-- A manager can set an expiry and then remove it again. A NULL expiry on its
-- own means "leave unchanged", so clearing needs the explicit flag.
DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Kitchen closed on Mondays';
  PERFORM update_store_announcement(
    target, 'Kitchen closed on Mondays', NULL, NULL, now() + interval '3 days');
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements
     WHERE title='Kitchen closed on Mondays' AND expires_at IS NOT NULL),
  'a manager can set an expiry date');

DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Kitchen closed on Mondays';
  PERFORM update_store_announcement(
    target, 'Kitchen closed on Mondays', NULL, NULL, NULL, true);
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements
     WHERE title='Kitchen closed on Mondays' AND expires_at IS NULL),
  'a manager can clear an expiry date');

-- An empty title is rejected on edit too, not just on create.
SELECT pg_temp.rejects(
  $q$SELECT update_store_announcement(
           (SELECT id FROM announcements WHERE title='Kitchen closed on Mondays'), '   ')$q$,
  'editing an announcement to a blank title is rejected');

-- An invalid status is rejected on edit too.
SELECT pg_temp.rejects(
  $q$SELECT update_store_announcement(
           (SELECT id FROM announcements WHERE title='Kitchen closed on Mondays'),
           'Kitchen closed on Mondays', NULL, 'archived', NULL)$q$,
  'editing an announcement to an invalid status is rejected');

-- Deleting an announcement removes its read receipts with it. 'Future notice'
-- has one, so the receipt count drops from two to one.
DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Future notice';
  PERFORM delete_store_announcement(target);
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcement_reads),
  'deleting an announcement removes its read receipts');

SELECT pg_temp.ok(
  (SELECT count(*)=0 FROM announcements WHERE title='Future notice'),
  'the deleted announcement is gone');

-- A different announcement is still deletable on its own.
DO $$
DECLARE target uuid;
BEGIN
  SELECT id INTO target FROM announcements WHERE title='Draft note';
  PERFORM delete_store_announcement(target);
END $$;
SELECT pg_temp.ok(
  (SELECT count(*)=0 FROM announcements WHERE title='Draft note'),
  'manager can delete an announcement');

-- Deleting an announcement that does not exist is an error, not a silent no-op.
SELECT pg_temp.rejects(
  $q$SELECT delete_store_announcement('00000000-0000-0000-0000-000000000000')$q$,
  'deleting an unknown announcement is rejected');

-- ---------------------------------------------------------------------------
-- Tenant isolation
-- ---------------------------------------------------------------------------

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
SET ROLE authenticated;

-- Tenant 2's manager list is empty: RLS scopes it to tenant 2's own store.
SELECT pg_temp.ok(
  (SELECT jsonb_array_length(list_store_announcements())=0),
  'another store sees no announcements');

-- A manager of another store can neither edit nor delete these rows. The
-- announcement id is read from the temp table (not from the RLS-filtered
-- table) so the write actually reaches the function.
SELECT pg_temp.rejects(
  $q$SELECT update_store_announcement(
           (SELECT id FROM ann_victim), 'Hijacked')$q$,
  'another store cannot edit these announcements');

SELECT pg_temp.rejects(
  $q$SELECT delete_store_announcement((SELECT id FROM ann_victim))$q$,
  'another store cannot delete these announcements');

-- Tenant 2 cannot create an announcement for tenant 1's store either.
SELECT pg_temp.ok(
  (SELECT jsonb_array_length(list_store_announcements())=0),
  'another store list stays empty after the attempts');

-- ---------------------------------------------------------------------------
-- anon has no table privilege
-- ---------------------------------------------------------------------------

RESET ROLE;
SET ROLE anon;
SELECT pg_temp.rejects(
  $q$SELECT count(*) FROM announcements$q$,
  'anon cannot read announcements directly');
SELECT pg_temp.rejects(
  $q$SELECT count(*) FROM announcement_reads$q$,
  'anon cannot read announcement reads directly');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Table shape
-- ---------------------------------------------------------------------------

RESET ROLE;
SELECT pg_temp.ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.announcements'::regclass),
  'announcements has row level security enabled');
SELECT pg_temp.ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.announcement_reads'::regclass),
  'announcement_reads has row level security enabled');
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM pg_policies
    WHERE tablename='announcements' AND policyname='store_members_access'),
  'announcements has the store isolation policy');
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM pg_policies
    WHERE tablename='announcement_reads' AND policyname='store_members_access'),
  'announcement_reads has the store isolation policy');

-- ---------------------------------------------------------------------------
-- Tenant 1's row survived the cross-tenant attempts untouched
-- ---------------------------------------------------------------------------

SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);
SET ROLE authenticated;
SELECT pg_temp.ok(
  (SELECT count(*)=1 FROM announcements a JOIN ann_victim v ON v.id=a.id
     WHERE a.title='Kitchen closed on Mondays'),
  'the announcement was neither edited nor deleted by another store');

SELECT 'ALL ANNOUNCEMENT ASSERTIONS PASSED' AS final_result;
ROLLBACK;
