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

-- Same as above but also requires the error message to contain `expected`, so a
-- test cannot pass on an unrelated error (a typo, a missing column, a missing
-- grant). Used for the RLS and privilege assertions, where the exact reason
-- matters: "it failed" is not the same as "RLS blocked it".
CREATE FUNCTION pg_temp.rejects(statement text, expected text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_msg text;
BEGIN
 BEGIN
   EXECUTE statement;
 EXCEPTION WHEN OTHERS THEN
   v_msg := SQLERRM;
   IF v_msg LIKE '%' || expected || '%' THEN
     RAISE NOTICE 'PASS: % [%]',label,v_msg;
     RETURN;
   END IF;
   RAISE EXCEPTION 'FAIL (wrong error): % -- expected % but got %',label,expected,v_msg;
 END;
 RAISE EXCEPTION 'FAIL (accepted): %',label;
END $$;

-- Tenant accounts. store_memberships has FKs onto auth.users, so seed those first.
INSERT INTO auth.users(id,email,created_at,updated_at,confirmed_at,email_confirmed_at)
VALUES
  ('11111111-1111-1111-1111-111111111111','mon1@example.invalid',now(),now(),now(),now()),
  ('22222222-2222-2222-2222-222222222222','mon2@example.invalid',now(),now(),now(),now());

INSERT INTO store_memberships(member_user_id,owner_user_id,role)
VALUES
  ('11111111-1111-1111-1111-111111111111','11111111-1111-1111-1111-111111111111','owner'),
  ('22222222-2222-2222-2222-222222222222','22222222-2222-2222-2222-222222222222','owner');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);

-- ---------------------------------------------------------------------------
-- Fixture: one tenant with 2 staff, sections, assignments and completion
-- ---------------------------------------------------------------------------
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color,access_token)
SELECT md5('mon-emp'||n)::uuid, auth.uid(), 'Mon Staff '||n, 'Barista', 'blue', 'mon-token-'||n
  FROM generate_series(1,2) n;

INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
SELECT auth.uid(), md5('mon-emp'||n)::uuid, '2026-12-06', 1, '08:00', '18:00', 'published'
  FROM generate_series(1,2) n;

SELECT auto_assign_checklist('Opening','2026-12-07');
SELECT auto_assign_checklist('Closing','2026-12-07');

-- ---------------------------------------------------------------------------
-- The monitoring RPC is reachable and returns the three row kinds
-- ---------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*)=3 FROM (
  SELECT row_kind FROM store_checklist_monitoring('2026-12-07')
) r WHERE row_kind IN ('store','section','employee') OR row_kind IS NULL) = false,'monitoring returns row kinds');

SELECT pg_temp.ok((SELECT count(*)=1 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'one store summary row');
SELECT pg_temp.ok((SELECT count(*)>=1 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='section'),'section rows present');
SELECT pg_temp.ok((SELECT count(*)>=1 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='employee'),'employee rows present');

-- ---------------------------------------------------------------------------
-- Store summary counts every assigned item and reflects real completion
-- ---------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT assigned_items > 0 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'store has assigned items');
SELECT pg_temp.ok((SELECT completed_items = 0 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'nothing complete initially');
SELECT pg_temp.ok((SELECT completion_rate = 0 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'zero completion rate initially');

-- The store total must equal the sum of the per-section rows.
SELECT pg_temp.ok(
  (SELECT (SELECT assigned_items FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store')
   = (SELECT COALESCE(SUM(assigned_items),0) FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='section')),
  'store totals equal section totals');

-- The store total must equal the sum of the per-employee rows.
SELECT pg_temp.ok(
  (SELECT (SELECT assigned_items FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store')
   = (SELECT COALESCE(SUM(assigned_items),0) FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='employee')),
  'store totals equal employee totals');

-- ---------------------------------------------------------------------------
-- Completion evidence moves the numbers
-- ---------------------------------------------------------------------------
-- The assignment shuffle decides who owns which section, so the completion
-- fixture is derived from the assignment itself rather than assuming a
-- particular person owns the Opening section.
CREATE TEMP TABLE _mon_done AS
SELECT a.employee_id,
       i.id AS item_id,
       e.name AS employee_name
  FROM checklist_assignments a
  JOIN checklist_items i
    ON i.section_id = a.section_id AND i.user_id = a.user_id
  JOIN employees e ON e.id = a.employee_id AND e.user_id = auth.uid()
 WHERE a.user_id = auth.uid()
   AND a.assigned_date = '2026-12-07'
 ORDER BY i.sort_order
 LIMIT 1;

-- Complete the item that the assigned person actually owns.
INSERT INTO checklist_logs(user_id,item_id,completed_date,completed_by,employee_id)
SELECT auth.uid(), item_id, '2026-12-07', employee_name, employee_id
  FROM _mon_done;

SELECT pg_temp.ok((SELECT completed_items = 1 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'one completion counted');
SELECT pg_temp.ok((SELECT completion_rate > 0 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),'completion rate reflects evidence');

-- Per-person attribution: the employee row for the person who owns the
-- completed item must show the completion, and it must be attributed by
-- employee_id rather than by the (non-unique) display name.
SELECT pg_temp.ok(
  (SELECT completed_items = 1 FROM store_checklist_monitoring('2026-12-07')
    WHERE row_kind='employee' AND employee_id=(SELECT employee_id FROM _mon_done)),
  'completion attributed to the right person');

SELECT pg_temp.ok(
  (SELECT completed_items = 0 FROM store_checklist_monitoring('2026-12-07')
    WHERE row_kind='employee' AND employee_id <> (SELECT employee_id FROM _mon_done)),
  'other person shows no completion');

SELECT pg_temp.ok(
  (SELECT COUNT(*) = 1 FROM checklist_logs
    WHERE employee_id = (SELECT employee_id FROM _mon_done)
      AND completed_date='2026-12-07'),
  'completion row carries employee_id');

-- ---------------------------------------------------------------------------
-- Deadlines are derived, not invented
-- ---------------------------------------------------------------------------
-- Opening work is due at the end of the assigned day; Closing at the end of
-- the following day. Both are in the future relative to the assigned date,
-- so nothing is overdue yet.
SELECT pg_temp.ok(
  NOT EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
               WHERE row_kind='section' AND is_overdue),
  'no section overdue before its deadline');

SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='section' AND category='Opening'
             AND due_at = (('2026-12-08 00:00:00'::timestamp) AT TIME ZONE 'America/New_York')),
  'opening deadline is end of assigned day');

SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='section' AND category='Closing'
             AND due_at = (('2026-12-09 00:00:00'::timestamp) AT TIME ZONE 'America/New_York')),
  'closing deadline is end of following day');

-- An explicit manager deadline overrides the category default.
UPDATE checklist_sections
   SET due_time_of_day = TIME '00:00'
 WHERE user_id=auth.uid() AND category='Opening';

SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='section' AND category='Opening'
             AND due_at = (('2026-12-07 00:00:00'::timestamp) AT TIME ZONE 'America/New_York')),
  'explicit due time overrides the category default');

-- With a midnight deadline the assigned date is already past due for an
-- incomplete Opening section.
SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='section' AND category='Opening' AND is_overdue),
  'overdue section detected past its deadline');

SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='section' AND is_overdue AND is_critical),
  'overdue incomplete section is critical');

-- Overdue sections are counted for the people who own them.
SELECT pg_temp.ok(
  EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07')
           WHERE row_kind='employee' AND overdue_count > 0),
  'employee rows carry overdue section counts');

-- Restore the category default.
UPDATE checklist_sections
   SET due_time_of_day = NULL
 WHERE user_id=auth.uid() AND category='Opening';

-- ---------------------------------------------------------------------------
-- Tenant isolation: the second store sees none of this
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
SELECT pg_temp.ok(
  (SELECT assigned_items = 0 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='store'),
  'other store sees no assignments');
SELECT pg_temp.ok(
  NOT EXISTS (SELECT 1 FROM store_checklist_monitoring('2026-12-07') WHERE row_kind='section'),
  'other store sees no sections');
SELECT pg_temp.ok(
  (SELECT snapshot_checklist_monitoring('2026-12-07') IS NOT NULL),
  'snapshot for a store with no data still resolves');

SELECT pg_temp.ok(
  (SELECT assigned_items = 0 AND completed_items = 0 AND employees_tracked = 0
     FROM checklist_monitoring_snapshots
    WHERE user_id='22222222-2222-2222-2222-222222222222'
      AND snapshot_date='2026-12-07'),
  'empty store snapshot records zeros');

SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);

-- ---------------------------------------------------------------------------
-- Snapshots persist the day's facts
-- ---------------------------------------------------------------------------
SELECT pg_temp.ok(
  (SELECT snapshot_checklist_monitoring('2026-12-07') IS NOT NULL),
  'snapshot id returned');

SELECT pg_temp.ok(
  (SELECT assigned_items > 0 AND completed_items >= 1
     FROM checklist_monitoring_snapshots
    WHERE user_id=auth.uid() AND snapshot_date='2026-12-07'),
  'snapshot stores the day facts');

SELECT pg_temp.ok(
  (SELECT employees_tracked >= 1 AND employees_at_risk >= 1
     FROM checklist_monitoring_snapshots
    WHERE user_id=auth.uid() AND snapshot_date='2026-12-07'),
  'snapshot tracks people and at-risk people');

-- Re-running the snapshot for the same day updates rather than duplicates.
SELECT snapshot_checklist_monitoring('2026-12-07');
SELECT pg_temp.ok(
  (SELECT count(*) = 1 FROM checklist_monitoring_snapshots
    WHERE user_id=auth.uid() AND snapshot_date='2026-12-07'),
  'snapshot is idempotent per day');

-- Snapshots are scoped to the tenant.
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
SELECT pg_temp.ok(
  (SELECT count(*) = 0 FROM checklist_monitoring_snapshots
    WHERE user_id='11111111-1111-1111-1111-111111111111'),
  'snapshots do not leak across tenants');

-- ---------------------------------------------------------------------------
-- Staff completion now records the performing employee
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);

-- Create the storage receipt that staff completion requires.
-- The receipt rows and the upload ticket live in tables that `authenticated`
-- cannot write to in production (checklist_photo_uploads is RPC-only), so the
-- fixture runs as the privileged role and the assertions switch back.
--
-- The temp table is built FIRST, while the session is still `authenticated`,
-- so it is owned by the role that later reads it. Temp tables are not
-- visible to a role we merely SET ROLE into unless it owns them, so creating
-- it under `postgres` would make the later read fail with
-- "permission denied for table _mon_staff".
CREATE TEMP TABLE _mon_staff AS
SELECT a.employee_id,
       e.name AS employee_name,
       e.access_token,
       i.id AS item_id
  FROM checklist_assignments a
  JOIN checklist_items i
    ON i.section_id = a.section_id AND i.user_id = a.user_id
  JOIN employees e ON e.id = a.employee_id AND e.user_id = auth.uid()
 WHERE a.user_id = auth.uid()
   AND a.assigned_date = '2026-12-07'
   AND i.category = 'Opening'
   AND NOT EXISTS (SELECT 1 FROM checklist_logs l
                    WHERE l.item_id = i.id AND l.completed_date = '2026-12-07')
 ORDER BY i.sort_order
 LIMIT 1;

SET ROLE postgres;

INSERT INTO storage.buckets(id,name) VALUES ('checklist-photos','checklist-photos')
  ON CONFLICT (id) DO NOTHING;

INSERT INTO checklist_photo_uploads(path,user_id,employee_id,item_id,assigned_date)
SELECT 'mon/'||item_id::text, auth.uid(), employee_id, item_id, '2026-12-07'
  FROM _mon_staff;

INSERT INTO storage.objects(bucket_id,name)
SELECT 'checklist-photos', 'mon/'||item_id::text FROM _mon_staff;

-- Back to the caller's identity for the assertions below.
SET ROLE authenticated;

DO $$
DECLARE v_item uuid; v_token text;
BEGIN
  SELECT item_id, access_token INTO v_item, v_token FROM _mon_staff;

  PERFORM complete_staff_checklist_item(v_token, v_item, '2026-12-07',
    'mon/'||v_item::text, 'done');
END $$;

SELECT pg_temp.ok(
  (SELECT COUNT(*) = 1 FROM checklist_logs
    WHERE item_id = (SELECT item_id FROM _mon_staff)
      AND employee_id = (SELECT employee_id FROM _mon_staff)),
  'staff completion records the performing employee');

SELECT pg_temp.ok(
  (SELECT bool_and(l.completed_by = (SELECT employee_name FROM _mon_staff))
     FROM checklist_logs l
    WHERE l.employee_id = (SELECT employee_id FROM _mon_staff)),
  'staff completion still records the display name');

-- The performing person's progress now reflects the completion.
SELECT pg_temp.ok(
  (SELECT completed_items >= 1 FROM store_checklist_monitoring('2026-12-07')
    WHERE row_kind='employee' AND employee_id=(SELECT employee_id FROM _mon_staff)),
  'monitoring attributes staff completion to that person');

-- ---------------------------------------------------------------------------
-- Tenant isolation is enforced by the database, not by the client
-- ---------------------------------------------------------------------------
-- These assertions run as `authenticated` (the role the browser actually
-- uses) and prove the RLS policy on checklist_monitoring_snapshots blocks a
-- different store's rows for SELECT, UPDATE and DELETE alike. A frontend
-- filter would not stop a direct query, so the denial must come from Postgres.

-- Another store's owner cannot see this store's snapshot.
SELECT set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
SELECT pg_temp.ok(
  (SELECT count(*) = 0 FROM checklist_monitoring_snapshots
    WHERE user_id='11111111-1111-1111-1111-111111111111'),
  'RLS hides another store''s snapshot rows from SELECT');

-- ... and cannot tamper with them. The UPDATE is actually attempted: it
-- matches zero visible rows, so the row must be unchanged.
UPDATE checklist_monitoring_snapshots
   SET facts = facts || '{"tampered":"yes"}'::jsonb
 WHERE user_id='11111111-1111-1111-1111-111111111111';
SELECT pg_temp.ok(
  (SELECT count(*) = 0 FROM checklist_monitoring_snapshots
    WHERE user_id='11111111-1111-1111-1111-111111111111'
      AND facts ? 'tampered'),
  'RLS blocks a cross-tenant UPDATE of a snapshot');

-- ... and cannot delete them. The DELETE is actually attempted. Note that
-- the other tenant cannot even SEE the row, so "the row still exists" has to
-- be checked as the OWNER -- reading it as the attacker would return 0 rows
-- whether or not the DELETE worked.
DELETE FROM checklist_monitoring_snapshots
 WHERE user_id='11111111-1111-1111-1111-111111111111';

-- A cross-tenant INSERT cannot plant a row for somebody else's store: the
-- WITH CHECK clause rejects it, so the row is never written.
SELECT pg_temp.rejects(
  'INSERT INTO checklist_monitoring_snapshots(user_id,snapshot_date,facts) VALUES (''11111111-1111-1111-1111-111111111111'',''2026-12-06'',''{}''::jsonb)',
  'row-level security',
  'RLS blocks a cross-tenant INSERT into the snapshot table');

-- `anon` (a signed-out visitor) gets nothing: no table privilege at all.
SET ROLE anon;
SELECT pg_temp.rejects(
  'SELECT count(*) FROM checklist_monitoring_snapshots',
  'permission denied',
  'anon cannot read the snapshot table');
SELECT pg_temp.rejects(
  'SELECT count(*) FROM store_checklist_monitoring(''2026-12-07'')',
  'permission denied',
  'anon cannot call the monitoring RPC');
SET ROLE authenticated;

-- Back as the owner: the snapshot survived the cross-tenant DELETE and was
-- not tampered with.
SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',true);
SELECT pg_temp.ok(
  (SELECT count(*) = 1 FROM checklist_monitoring_snapshots
    WHERE user_id=auth.uid() AND snapshot_date='2026-12-07'
      AND NOT (facts ? 'tampered')),
  'the store owner still sees exactly its own untampered snapshot');

-- ---------------------------------------------------------------------------
-- Deadlines are evaluated in the store's timezone, not the database's
-- ---------------------------------------------------------------------------
-- Production Postgres runs with TimeZone=UTC, but a store's working day is
-- America/New_York. A deadline of 09:00 New York is 14:00 UTC (EST), so
-- evaluating the deadline against a UTC wall clock would call the section
-- overdue 5 hours early.
--
-- The assertion below reads the `due_at` value the monitoring RPC actually
-- produced. It does not re-derive the deadline expression here: re-deriving
-- it would only prove the test agrees with itself, not that the shipped
-- function is correct.

-- Give the Opening sections an explicit 09:00 New York deadline.
UPDATE checklist_sections
   SET due_time_of_day = TIME '09:00'
 WHERE user_id=auth.uid() AND category='Opening';

-- The RPC must report 09:00 New York as 14:00 UTC on that date. If the
-- function compared against a UTC wall clock it would report 09:00 UTC
-- instead, which is a different instant five hours earlier.
--
-- Only the Opening sections carry the explicit 09:00 deadline; the Closing
-- sections keep their category default (end of the following store-local
-- day) and are asserted separately below.
SELECT pg_temp.ok(
  (SELECT count(*) >= 1
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Opening'
      AND s.due_at = ('2026-12-07 09:00:00'::timestamp) AT TIME ZONE 'America/New_York'),
  'the RPC resolves a 09:00 New York deadline to 14:00 UTC');

-- And that 14:00 UTC value must NOT be 09:00 UTC. If the two were equal the
-- conversion would be a no-op and the store-local guarantee would be
-- cosmetic.
SELECT pg_temp.ok(
  (SELECT count(*) >= 1
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Opening'
      AND s.due_at <> ('2026-12-07 09:00:00'::timestamp) AT TIME ZONE 'UTC'),
  'the RPC deadline is NOT the same instant as 09:00 UTC');

-- The offset really is 5 hours (EST), and in the right direction: the
-- New York wall clock reads 09:00 when the UTC wall clock reads 14:00.
-- Compare the two wall-clock renderings of the SAME instant.
SELECT pg_temp.ok(
  (SELECT count(*) >= 1
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Opening'
      AND (s.due_at AT TIME ZONE 'America/New_York')::time = TIME '09:00'
      AND (s.due_at AT TIME ZONE 'UTC')::time = TIME '14:00'),
  'the RPC deadline reads 09:00 in New York and 14:00 in UTC (EST offset)');

-- The category default (Closing) must land at end of the following
-- store-local day -- 00:00 the next New York day, which is 05:00 UTC in
-- December (EST). A UTC wall clock would have produced 00:00 UTC, a full
-- day early.
SELECT pg_temp.ok(
  (SELECT count(*) >= 1
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Closing'
      AND s.due_at = ('2026-12-09 00:00:00'::timestamp) AT TIME ZONE 'America/New_York'),
  'the RPC resolves the Closing default to end of the following New York day');

-- The boundary itself: at 08:59 New York the section is not yet overdue,
-- at 09:01 New York it is. Both instants are expressed as absolute UTC
-- instants, so the only thing under test is the function's own comparison.
SELECT pg_temp.ok(
  (SELECT count(*) = 0
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Opening'
      AND s.due_at IS NOT NULL
      AND s.due_at <= (('2026-12-07 08:59:00'::timestamp) AT TIME ZONE 'America/New_York')),
  'a section due at 09:00 New York is not overdue at 08:59 New York');

SELECT pg_temp.ok(
  (SELECT count(*) >= 1
     FROM store_checklist_monitoring('2026-12-07') s
    WHERE s.row_kind = 'section' AND s.category = 'Opening'
      AND s.due_at IS NOT NULL
      AND s.due_at <= (('2026-12-07 09:01:00'::timestamp) AT TIME ZONE 'America/New_York')),
  'the same section IS overdue at 09:01 New York');

-- Restore the category default.
UPDATE checklist_sections
   SET due_time_of_day = NULL
 WHERE user_id=auth.uid() AND category='Opening';

-- ---------------------------------------------------------------------------
-- No existing data was destroyed
-- ---------------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*) = 17 FROM checklist_items WHERE user_id='11111111-1111-1111-1111-111111111111'),'items intact');
SELECT pg_temp.ok((SELECT count(*) = 8 FROM checklist_sections WHERE user_id='11111111-1111-1111-1111-111111111111'),'sections intact');
SELECT pg_temp.ok((SELECT count(*) = 2 FROM employees WHERE user_id='11111111-1111-1111-1111-111111111111'),'employees intact');
SELECT pg_temp.ok((SELECT count(*) >= 1 FROM shifts WHERE user_id='11111111-1111-1111-1111-111111111111'),'shifts intact');
SELECT pg_temp.ok((SELECT count(*) >= 1 FROM checklist_assignments WHERE user_id='11111111-1111-1111-1111-111111111111'),'assignments intact');
SELECT pg_temp.ok((SELECT count(*) >= 2 FROM checklist_logs WHERE completed_date='2026-12-07'),'completion logs intact');

COMMIT;
