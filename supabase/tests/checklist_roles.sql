\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF;
RAISE NOTICE 'PASS: %',label; END $$;

INSERT INTO auth.users(id,email,created_at,updated_at,confirmed_at,email_confirmed_at)
VALUES ('33333333-3333-3333-3333-333333333333','roles@example.invalid',now(),now(),now(),now());

INSERT INTO store_memberships(member_user_id,owner_user_id,role)
VALUES ('33333333-3333-3333-3333-333333333333','33333333-3333-3333-3333-333333333333','owner');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',true);

-- ---------------------------------------------------------------------------
-- Role matching helper
-- ---------------------------------------------------------------------------
SELECT pg_temp.ok(public.checklist_role_matches('Server','Server'),'exact role matches');
SELECT pg_temp.ok(public.checklist_role_matches('server','SERVER'),'role match is case insensitive');
SELECT pg_temp.ok(public.checklist_role_matches('Server','Server '),'role match ignores surrounding space');
SELECT pg_temp.ok(public.checklist_role_matches('Server','Bartender/Server'),'compound staff role matches one part');
SELECT pg_temp.ok(public.checklist_role_matches('Bartender','Bartender/Server'),'compound staff role matches the other part');
SELECT pg_temp.ok(public.checklist_role_matches('Server','Bartender/Server'),'compound staff role matches section role');
SELECT pg_temp.ok(NOT public.checklist_role_matches('Server','Host'),'different roles do not match');
SELECT pg_temp.ok(NOT public.checklist_role_matches('Server','Buser'),'spelled differently is not the same role');
SELECT pg_temp.ok(NOT public.checklist_role_matches(NULL,'Server'),'null section role never matches');
SELECT pg_temp.ok(NOT public.checklist_role_matches('Server',NULL),'null staff role never matches');
SELECT pg_temp.ok(NOT public.checklist_role_matches('',''),'blank roles never match');

-- ---------------------------------------------------------------------------
-- Fixture: one store with three staff in three different roles
-- ---------------------------------------------------------------------------
INSERT INTO employees(id,user_id,name,role,color,access_token)
SELECT md5('role-emp-'||n)::uuid, auth.uid(), 'Role Staff '||n,
  (ARRAY['Server','Bartender','Host'])[n], 'blue', 'role-staff-'||n
FROM generate_series(1,3) n;

-- 2026-12-07 is a Monday, so it belongs to week 2026-12-06, day_index 1.
-- All three work a full day, so all three are eligible for both categories.
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
SELECT auth.uid(), md5('role-emp-'||n)::uuid, '2026-12-06', 1, '08:00', '18:00', 'published'
FROM generate_series(1,3) n;

-- Two sections carry a role, one carries none.
INSERT INTO checklist_sections(id,user_id,category,name,sort_order,parent_section_id,split_at_staff,role)
VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Opening', 'Opening Server', 1, NULL, NULL, 'Server'),
  ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid(), 'Opening', 'Opening Bartender', 2, NULL, NULL, 'Bartender'),
  ('aaaaaaaa-0000-0000-0000-000000000003', auth.uid(), 'Opening', 'Opening Any', 3, NULL, NULL, NULL);

-- ---------------------------------------------------------------------------
-- Role-aware assignment
-- ---------------------------------------------------------------------------
SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT e.role = 'Server'
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  JOIN employees e ON e.id=a.employee_id AND e.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.name='Opening Server'
),'role section goes to staff holding that role');

SELECT pg_temp.ok((
  SELECT e.role = 'Bartender'
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  JOIN employees e ON e.id=a.employee_id AND e.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.name='Opening Bartender'
),'second role section goes to its own role');

SELECT pg_temp.ok((
  SELECT count(*)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'every section is still assigned');

-- The role-less section must not steal a Server or a Bartender that a role
-- section needs; with three staff and three sections it may take anyone.
SELECT pg_temp.ok((
  SELECT count(DISTINCT employee_id)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'one distinct staff per section when staff and sections match');

-- ---------------------------------------------------------------------------
-- More role sections than matching staff: the surplus falls back, nobody is
-- left unassigned, and the matched staff is not given two sections while a
-- role-matched colleague waits.
-- ---------------------------------------------------------------------------
UPDATE checklist_sections SET role='Server' WHERE name='Opening Any';

SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT count(*)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'surplus role sections still get assigned');

SELECT pg_temp.ok((
  SELECT e.role = 'Server'
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  JOIN employees e ON e.id=a.employee_id AND e.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.name='Opening Server'
),'server section still prefers the server when surplus exists');

SELECT pg_temp.ok((
  SELECT e.role = 'Bartender'
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  JOIN employees e ON e.id=a.employee_id AND e.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.name='Opening Bartender'
),'bartender section still prefers the bartender when surplus exists');

-- ---------------------------------------------------------------------------
-- No staff holds the required role at all: the section falls back to the
-- time-window pool instead of staying empty.
-- ---------------------------------------------------------------------------
UPDATE checklist_sections SET role='Host' WHERE name='Opening Server';

SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT count(*)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'section with an unmatched role falls back to the eligible pool');

SELECT pg_temp.ok((
  SELECT count(DISTINCT employee_id)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'fallback keeps one distinct staff per section');

-- ---------------------------------------------------------------------------
-- Eligibility window still applies: a staff member outside the window can
-- never receive an assignment, even with a matching role.
-- ---------------------------------------------------------------------------
UPDATE checklist_sections SET role='Server' WHERE name='Opening Server';
UPDATE employees SET role='Server' WHERE id=md5('role-emp-3')::uuid;
-- Move the third staff member to a shift that starts after the Opening cutoff.
UPDATE shifts SET start_time='15:00' WHERE employee_id=md5('role-emp-3')::uuid;

SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT NOT EXISTS (
    SELECT 1 FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=auth.uid() AND a.employee_id=md5('role-emp-3')::uuid
  )
),'staff outside the opening window is excluded even with a matching role');

SELECT pg_temp.ok((
  SELECT count(*)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'all sections still assigned when the pool shrinks');

-- ---------------------------------------------------------------------------
-- The same staff member may hold several roles; a compound staff role must
-- still satisfy a section that asks for one of its parts.
-- ---------------------------------------------------------------------------
UPDATE shifts SET start_time='08:00' WHERE employee_id=md5('role-emp-3')::uuid;
UPDATE employees SET role='Bartender/Server' WHERE id=md5('role-emp-3')::uuid;
UPDATE checklist_sections SET role='Server' WHERE name='Opening Any';

SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT count(*)=3
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.category='Opening'
),'compound staff role still fills every section');

-- ---------------------------------------------------------------------------
-- Role matching survives a refresh: re-running auto-assign keeps the role
-- contract instead of drifting back to a global shuffle.
-- ---------------------------------------------------------------------------
SELECT auto_assign_checklist('Opening','2026-12-07',true);

SELECT pg_temp.ok((
  SELECT public.checklist_role_matches(s.role, e.role)
  FROM checklist_assignments a
  JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
  JOIN employees e ON e.id=a.employee_id AND e.user_id=a.user_id
  WHERE a.user_id=auth.uid() AND s.name='Opening Bartender'
),'refresh preserves role aware assignment');

SELECT 'ALL ROLE ASSERTIONS PASSED';

ROLLBACK;
