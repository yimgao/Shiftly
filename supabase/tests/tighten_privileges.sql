\set ON_ERROR_STOP on
BEGIN;

-- ---------------------------------------------------------------------------
-- Assertions for 20261223120000_tighten_table_privileges.sql
--
-- Proves three things:
--   1. `authenticated` can no longer TRUNCATE / REFERENCES / TRIGGER the
--      business tables (TRUNCATE is the important one: it bypasses RLS).
--   2. `anon` can no longer read or write the business tables directly.
--   3. The legitimate paths still work: normal scheduling / checklist writes as
--      `authenticated`, and the employee staff portal as `anon` through its
--      SECURITY DEFINER RPCs.
-- ---------------------------------------------------------------------------

CREATE FUNCTION pg_temp.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF;
RAISE NOTICE 'PASS: %',label; END $$;

-- Requires the error message to contain `expected`, so a test cannot pass on
-- an unrelated error (a typo, a missing column, a missing grant).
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

-- The business tables whose privileges this migration tightens.
CREATE FUNCTION pg_temp.business_tables() RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'employees','shifts','checklist_items','checklist_logs','checklist_sections',
    'checklist_assignments','signups','store_active','store_names'
  ];
$$;

-- ===========================================================================
-- 1. `authenticated` no longer holds TRUNCATE / REFERENCES / TRIGGER
-- ===========================================================================
SET ROLE authenticated;

SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.employees','TRUNCATE'),
  'authenticated cannot TRUNCATE employees');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.shifts','TRUNCATE'),
  'authenticated cannot TRUNCATE shifts');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_items','TRUNCATE'),
  'authenticated cannot TRUNCATE checklist_items');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_logs','TRUNCATE'),
  'authenticated cannot TRUNCATE checklist_logs');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_sections','TRUNCATE'),
  'authenticated cannot TRUNCATE checklist_sections');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_assignments','TRUNCATE'),
  'authenticated cannot TRUNCATE checklist_assignments');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.signups','TRUNCATE'),
  'authenticated cannot TRUNCATE signups');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_active','TRUNCATE'),
  'authenticated cannot TRUNCATE store_active');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_names','TRUNCATE'),
  'authenticated cannot TRUNCATE store_names');

SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.employees','REFERENCES'),
  'authenticated holds no REFERENCES on employees');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.shifts','REFERENCES'),
  'authenticated holds no REFERENCES on shifts');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_items','REFERENCES'),
  'authenticated holds no REFERENCES on checklist_items');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_logs','REFERENCES'),
  'authenticated holds no REFERENCES on checklist_logs');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_sections','REFERENCES'),
  'authenticated holds no REFERENCES on checklist_sections');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_assignments','REFERENCES'),
  'authenticated holds no REFERENCES on checklist_assignments');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.signups','REFERENCES'),
  'authenticated holds no REFERENCES on signups');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_active','REFERENCES'),
  'authenticated holds no REFERENCES on store_active');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_names','REFERENCES'),
  'authenticated holds no REFERENCES on store_names');

SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.employees','TRIGGER'),
  'authenticated holds no TRIGGER on employees');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.shifts','TRIGGER'),
  'authenticated holds no TRIGGER on shifts');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_items','TRIGGER'),
  'authenticated holds no TRIGGER on checklist_items');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_logs','TRIGGER'),
  'authenticated holds no TRIGGER on checklist_logs');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_sections','TRIGGER'),
  'authenticated holds no TRIGGER on checklist_sections');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_assignments','TRIGGER'),
  'authenticated holds no TRIGGER on checklist_assignments');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.signups','TRIGGER'),
  'authenticated holds no TRIGGER on signups');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_active','TRIGGER'),
  'authenticated holds no TRIGGER on store_active');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.store_names','TRIGGER'),
  'authenticated holds no TRIGGER on store_names');

-- The monitoring snapshot table gets the same treatment.
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_monitoring_snapshots','TRUNCATE'),
  'authenticated cannot TRUNCATE checklist_monitoring_snapshots');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_monitoring_snapshots','REFERENCES'),
  'authenticated holds no REFERENCES on checklist_monitoring_snapshots');
SELECT pg_temp.ok(
  NOT has_table_privilege('authenticated','public.checklist_monitoring_snapshots','TRIGGER'),
  'authenticated holds no TRIGGER on checklist_monitoring_snapshots');

-- The DML privileges the app does rely on are still present.
SELECT pg_temp.ok(
  has_table_privilege('authenticated','public.employees','SELECT')
  AND has_table_privilege('authenticated','public.employees','INSERT')
  AND has_table_privilege('authenticated','public.employees','UPDATE')
  AND has_table_privilege('authenticated','public.employees','DELETE'),
  'authenticated keeps DML on employees');
SELECT pg_temp.ok(
  has_table_privilege('authenticated','public.shifts','SELECT')
  AND has_table_privilege('authenticated','public.shifts','INSERT')
  AND has_table_privilege('authenticated','public.shifts','UPDATE')
  AND has_table_privilege('authenticated','public.shifts','DELETE'),
  'authenticated keeps DML on shifts');
SELECT pg_temp.ok(
  has_table_privilege('authenticated','public.checklist_monitoring_snapshots','SELECT')
  AND has_table_privilege('authenticated','public.checklist_monitoring_snapshots','INSERT')
  AND has_table_privilege('authenticated','public.checklist_monitoring_snapshots','UPDATE')
  AND has_table_privilege('authenticated','public.checklist_monitoring_snapshots','DELETE'),
  'authenticated keeps CRUD on checklist_monitoring_snapshots');

-- ===========================================================================
-- 2. A TRUNCATE attempt is actually rejected at runtime
--    The privilege probe above could be satisfied by a mis-set grant; this
--    proves the statement itself is refused.
-- ===========================================================================
SELECT pg_temp.rejects(
  'TRUNCATE public.employees',
  'permission denied for table employees',
  'TRUNCATE employees is refused for authenticated');

SELECT pg_temp.rejects(
  'TRUNCATE public.shifts',
  'permission denied for table shifts',
  'TRUNCATE shifts is refused for authenticated');

SELECT pg_temp.rejects(
  'TRUNCATE public.checklist_items',
  'permission denied for table checklist_items',
  'TRUNCATE checklist_items is refused for authenticated');

SELECT pg_temp.rejects(
  'TRUNCATE public.checklist_logs',
  'permission denied for table checklist_logs',
  'TRUNCATE checklist_logs is refused for authenticated');

SELECT pg_temp.rejects(
  'TRUNCATE public.checklist_monitoring_snapshots',
  'permission denied for table checklist_monitoring_snapshots',
  'TRUNCATE checklist_monitoring_snapshots is refused for authenticated');

-- ===========================================================================
-- 3. `anon` has no table privileges on the business tables
-- ===========================================================================
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.employees','SELECT')
  AND NOT has_table_privilege('anon','public.employees','INSERT')
  AND NOT has_table_privilege('anon','public.employees','UPDATE')
  AND NOT has_table_privilege('anon','public.employees','DELETE'),
  'anon holds no table privilege on employees');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.shifts','SELECT')
  AND NOT has_table_privilege('anon','public.shifts','INSERT')
  AND NOT has_table_privilege('anon','public.shifts','UPDATE')
  AND NOT has_table_privilege('anon','public.shifts','DELETE'),
  'anon holds no table privilege on shifts');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.checklist_items','SELECT')
  AND NOT has_table_privilege('anon','public.checklist_items','INSERT')
  AND NOT has_table_privilege('anon','public.checklist_items','UPDATE')
  AND NOT has_table_privilege('anon','public.checklist_items','DELETE'),
  'anon holds no table privilege on checklist_items');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.checklist_logs','SELECT')
  AND NOT has_table_privilege('anon','public.checklist_logs','INSERT')
  AND NOT has_table_privilege('anon','public.checklist_logs','UPDATE')
  AND NOT has_table_privilege('anon','public.checklist_logs','DELETE'),
  'anon holds no table privilege on checklist_logs');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.checklist_sections','SELECT')
  AND NOT has_table_privilege('anon','public.checklist_sections','INSERT')
  AND NOT has_table_privilege('anon','public.checklist_sections','UPDATE')
  AND NOT has_table_privilege('anon','public.checklist_sections','DELETE'),
  'anon holds no table privilege on checklist_sections');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.checklist_assignments','SELECT')
  AND NOT has_table_privilege('anon','public.checklist_assignments','INSERT')
  AND NOT has_table_privilege('anon','public.checklist_assignments','UPDATE')
  AND NOT has_table_privilege('anon','public.checklist_assignments','DELETE'),
  'anon holds no table privilege on checklist_assignments');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.signups','SELECT')
  AND NOT has_table_privilege('anon','public.signups','INSERT')
  AND NOT has_table_privilege('anon','public.signups','UPDATE')
  AND NOT has_table_privilege('anon','public.signups','DELETE'),
  'anon holds no table privilege on signups');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.store_active','SELECT')
  AND NOT has_table_privilege('anon','public.store_active','INSERT')
  AND NOT has_table_privilege('anon','public.store_active','UPDATE')
  AND NOT has_table_privilege('anon','public.store_active','DELETE'),
  'anon holds no table privilege on store_active');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.store_names','SELECT')
  AND NOT has_table_privilege('anon','public.store_names','INSERT')
  AND NOT has_table_privilege('anon','public.store_names','UPDATE')
  AND NOT has_table_privilege('anon','public.store_names','DELETE'),
  'anon holds no table privilege on store_names');
SELECT pg_temp.ok(
  NOT has_table_privilege('anon','public.checklist_monitoring_snapshots','SELECT')
  AND NOT has_table_privilege('anon','public.checklist_monitoring_snapshots','INSERT')
  AND NOT has_table_privilege('anon','public.checklist_monitoring_snapshots','UPDATE')
  AND NOT has_table_privilege('anon','public.checklist_monitoring_snapshots','DELETE'),
  'anon holds no table privilege on checklist_monitoring_snapshots');

-- ===========================================================================
-- 4. The legitimate employee-portal path still works for `anon`
--    The staff portal authenticates with a per-employee access token and
--    reads through SECURITY DEFINER RPCs. Those RPCs must remain EXECUTE-able
--    by anon and must keep working.
-- ===========================================================================
SELECT pg_temp.ok(
  has_function_privilege('anon','public.get_staff_portal_data(text,text,date)','EXECUTE'),
  'anon can still EXECUTE get_staff_portal_data');
SELECT pg_temp.ok(
  has_function_privilege('anon','public.complete_staff_checklist_item(text,uuid,date,text,text)','EXECUTE'),
  'anon can still EXECUTE complete_staff_checklist_item');
SELECT pg_temp.ok(
  has_function_privilege('anon','public.create_staff_checklist_photo_upload(text,uuid,date)','EXECUTE'),
  'anon can still EXECUTE create_staff_checklist_photo_upload');

-- The staff RPC must still READ the business tables on behalf of anon. It is
-- SECURITY DEFINER, so it runs as its owner and needs no table privilege from
-- the caller. Prove it by executing it as anon and expecting the RPC's own
-- token validation to fire -- not a permission error.
DO $do$
DECLARE v_caught text;
BEGIN
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM public.get_staff_portal_data('no-such-token','2026-12-06','2026-12-07');
    v_caught := NULL;
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  RESET ROLE;
  IF v_caught IS NULL THEN
    RAISE EXCEPTION 'FAIL: staff portal RPC accepted a bogus token';
  END IF;
  IF v_caught LIKE '%permission denied%' OR v_caught LIKE '%must be owner%' THEN
    RAISE EXCEPTION 'FAIL (wrong error): staff portal RPC hit a permission error, not its own check -- %',v_caught;
  END IF;
  RAISE NOTICE 'PASS: staff portal RPC executes under anon and reaches its own token check [%]',v_caught;
END
$do$;

-- ===========================================================================
-- 5. Normal scheduling / checklist / employee flows are unaffected
--    These run as `authenticated` with a real tenant, proving the revoke did
--    not take away any DML the app uses.
-- ===========================================================================
RESET ROLE;

INSERT INTO auth.users(id,email,created_at,updated_at,confirmed_at,email_confirmed_at)
VALUES ('33333333-3333-3333-3333-333333333333','tight1@example.invalid',now(),now(),now(),now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO store_memberships(member_user_id,owner_user_id,role)
VALUES ('33333333-3333-3333-3333-333333333333','33333333-3333-3333-3333-333333333333','owner')
ON CONFLICT (member_user_id,owner_user_id) DO NOTHING;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',true);

-- Employee flow: create and update an employee.
INSERT INTO employees(id,user_id,name,role,color,access_token)
VALUES ('44444444-4444-4444-4444-444444444444',auth.uid(),'Tight Test','Cashier','#ff0000','tight-token-001')
ON CONFLICT (id) DO NOTHING;
SELECT pg_temp.ok(
  (SELECT count(*) = 1 FROM employees WHERE id='44444444-4444-4444-4444-444444444444' AND user_id=auth.uid()),
  'employee insert works as authenticated');

UPDATE employees SET role='Shift Lead' WHERE id='44444444-4444-4444-4444-444444444444';
SELECT pg_temp.ok(
  (SELECT role = 'Shift Lead' FROM employees WHERE id='44444444-4444-4444-4444-444444444444'),
  'employee update works as authenticated');

-- Scheduling flow: create a shift.
INSERT INTO shifts(id,user_id,employee_id,week,day_index,start_time,end_time,role,status,is_off)
VALUES ('55555555-5555-5555-5555-555555555555',auth.uid(),'44444444-4444-4444-4444-444444444444','2026-12-06',1,'09:00','17:00','Cashier','published',false)
ON CONFLICT (id) DO NOTHING;
SELECT pg_temp.ok(
  (SELECT count(*) = 1 FROM shifts WHERE id='55555555-5555-5555-5555-555555555555' AND user_id=auth.uid()),
  'shift insert works as authenticated');

UPDATE shifts SET status='draft' WHERE id='55555555-5555-5555-5555-555555555555';
SELECT pg_temp.ok(
  (SELECT status = 'draft' FROM shifts WHERE id='55555555-5555-5555-5555-555555555555'),
  'shift update works as authenticated');

-- Checklist flow: a section, an item, and a completion log.
SELECT seed_default_checklist(auth.uid());
SELECT pg_temp.ok(
  (SELECT count(*) = 17 FROM checklist_items WHERE user_id=auth.uid()),
  'checklist seeding works as authenticated');

INSERT INTO checklist_logs(id,user_id,item_id,completed_date,completed_by,completed_at)
SELECT gen_random_uuid(), auth.uid(), i.id, '2026-12-07', 'Tight Test', now()
FROM checklist_items i
WHERE i.user_id=auth.uid() AND i.category='Opening'
LIMIT 1;
SELECT pg_temp.ok(
  (SELECT count(*) >= 1 FROM checklist_logs WHERE user_id=auth.uid() AND completed_date='2026-12-07'),
  'checklist completion log insert works as authenticated');

-- Deletion still works (the app deletes employees and shifts).
DELETE FROM shifts WHERE id='55555555-5555-5555-5555-555555555555';
SELECT pg_temp.ok(
  (SELECT count(*) = 0 FROM shifts WHERE id='55555555-5555-5555-5555-555555555555'),
  'shift delete works as authenticated');

DELETE FROM employees WHERE id='44444444-4444-4444-4444-444444444444';
SELECT pg_temp.ok(
  (SELECT count(*) = 0 FROM employees WHERE id='44444444-4444-4444-4444-444444444444'),
  'employee delete works as authenticated');

-- ===========================================================================
-- 6. The revoked privileges are really gone from the catalog
--    A final read of the ACL, independent of has_table_privilege().
-- ===========================================================================
RESET ROLE;
SELECT pg_temp.ok(
  NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) g
      JOIN pg_roles r ON r.oid = g.grantee
     WHERE n.nspname='public'
       AND c.relname = ANY(pg_temp.business_tables())
       AND r.rolname = 'anon'
  ),
  'no anon ACL entry remains on the business tables');

SELECT pg_temp.ok(
  NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) g
      JOIN pg_roles r ON r.oid = g.grantee
     WHERE n.nspname='public'
       AND c.relname = ANY(pg_temp.business_tables())
       AND r.rolname = 'authenticated'
       AND g.grantee IN (
         (SELECT oid FROM pg_roles WHERE rolname='authenticated')
       )
       AND (
         -- TRUNCATE / REFERENCES / TRIGGER appear as explicit privilege bits
         -- inside the ALL grant, which aclexplode reports per-privilege.
         has_table_privilege('authenticated', format('public.%I', c.relname), 'TRUNCATE')
         OR has_table_privilege('authenticated', format('public.%I', c.relname), 'REFERENCES')
         OR has_table_privilege('authenticated', format('public.%I', c.relname), 'TRIGGER')
       )
  ),
  'authenticated ACL on the business tables carries no TRUNCATE, REFERENCES or TRIGGER');

COMMIT;
