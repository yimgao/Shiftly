/*
# Shiftly manager dashboard + employee portal

1. New Tables
- `employees`
  - `id` (uuid, primary key, default gen_random_uuid())
  - `user_id` (uuid, not null) - owning manager (auth.users)
  - `name` (text, not null)
  - `role` (text, not null)
  - `color` (text, not null) - tailwind avatar class
  - `access_token` (text, unique, not null) - secret token used by the employee portal
  - `auth_user_id` (uuid, nullable) - reserved for future staff login accounts
  - `created_at` (timestamptz, default now())
- `shifts`
  - `id` (uuid, primary key, default gen_random_uuid())
  - `user_id` (uuid, not null)
  - `employee_id` (uuid, fk -> employees.id on delete cascade)
  - `week` (text, not null) - ISO date of the Monday starting that week
  - `day_index` (int, not null) - 0 = Monday .. 6 = Sunday
  - `start_time` (text)
  - `end_time` (text)
  - `role` (text)
  - `status` (text, default 'draft') - 'draft' | 'published'
  - `created_at` (timestamptz, default now())
- `checklist_items`
  - `id` (uuid, primary key, default gen_random_uuid())
  - `user_id` (uuid, not null)
  - `category` (text, not null) - 'Opening' | 'Closing'
  - `title` (text, not null)
  - `sort_order` (int, default 0)
  - `created_at` (timestamptz, default now())
- `checklist_logs`
  - `id` (uuid, primary key, default gen_random_uuid())
  - `user_id` (uuid, not null)
  - `item_id` (uuid, fk -> checklist_items.id on delete cascade)
  - `completed_date` (date, not null)
  - `completed_by` (text) - employee name, or 'Manager'
  - `completed_at` (timestamptz, default now())
  - unique(item_id, completed_date)

2. Security
- Enable RLS on every table.
- Managers own their data: every policy compares `auth.uid() = user_id`.
- The employee portal is reached with a secret `access_token`, so its access is
  granted through `SECURITY DEFINER` RPCs that validate the token and return
  only published data for that one store.

3. Portal RPCs
- `get_staff_portal_data(p_token, p_week, p_date)`
- `toggle_staff_checklist_item(p_token, p_item_id, p_date)`
*/

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  role text NOT NULL,
  color text NOT NULL,
  access_token text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
  auth_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  week text NOT NULL,
  day_index int NOT NULL,
  start_time text,
  end_time text,
  role text,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checklist_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  item_id uuid NOT NULL REFERENCES checklist_items(id) ON DELETE CASCADE,
  completed_date date NOT NULL,
  completed_by text,
  completed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, completed_date)
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS employees_user_id_idx ON employees(user_id);
CREATE INDEX IF NOT EXISTS shifts_user_id_idx ON shifts(user_id);
CREATE INDEX IF NOT EXISTS shifts_week_idx ON shifts(user_id, week);
CREATE INDEX IF NOT EXISTS shifts_employee_idx ON shifts(employee_id);
CREATE INDEX IF NOT EXISTS checklist_items_user_id_idx ON checklist_items(user_id);
CREATE INDEX IF NOT EXISTS checklist_logs_user_id_idx ON checklist_logs(user_id);
CREATE INDEX IF NOT EXISTS checklist_logs_item_date_idx ON checklist_logs(item_id, completed_date);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_logs ENABLE ROW LEVEL SECURITY;

-- employees
DROP POLICY IF EXISTS "employees_own_select" ON employees;
CREATE POLICY "employees_own_select" ON employees
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "employees_own_insert" ON employees;
CREATE POLICY "employees_own_insert" ON employees
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "employees_own_update" ON employees;
CREATE POLICY "employees_own_update" ON employees
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "employees_own_delete" ON employees;
CREATE POLICY "employees_own_delete" ON employees
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

-- shifts
DROP POLICY IF EXISTS "shifts_own_select" ON shifts;
CREATE POLICY "shifts_own_select" ON shifts
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "shifts_own_insert" ON shifts;
CREATE POLICY "shifts_own_insert" ON shifts
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "shifts_own_update" ON shifts;
CREATE POLICY "shifts_own_update" ON shifts
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "shifts_own_delete" ON shifts;
CREATE POLICY "shifts_own_delete" ON shifts
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

-- checklist_items
DROP POLICY IF EXISTS "checklist_items_own_select" ON checklist_items;
CREATE POLICY "checklist_items_own_select" ON checklist_items
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_items_own_insert" ON checklist_items;
CREATE POLICY "checklist_items_own_insert" ON checklist_items
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_items_own_update" ON checklist_items;
CREATE POLICY "checklist_items_own_update" ON checklist_items
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_items_own_delete" ON checklist_items;
CREATE POLICY "checklist_items_own_delete" ON checklist_items
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

-- checklist_logs
DROP POLICY IF EXISTS "checklist_logs_own_select" ON checklist_logs;
CREATE POLICY "checklist_logs_own_select" ON checklist_logs
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_logs_own_insert" ON checklist_logs;
CREATE POLICY "checklist_logs_own_insert" ON checklist_logs
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_logs_own_update" ON checklist_logs;
CREATE POLICY "checklist_logs_own_update" ON checklist_logs
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "checklist_logs_own_delete" ON checklist_logs;
CREATE POLICY "checklist_logs_own_delete" ON checklist_logs
FOR DELETE TO authenticated
USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Employee portal RPCs (SECURITY DEFINER: the caller is an anonymous staff
-- member holding a secret access token, not an authenticated user).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION get_staff_portal_data(
  p_token text,
  p_week text,
  p_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_employee employees%ROWTYPE;
  v_user_id uuid;
BEGIN
  SELECT * INTO v_employee
  FROM employees
  WHERE access_token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_access_token';
  END IF;

  v_user_id := v_employee.user_id;

  RETURN jsonb_build_object(
    'employee', jsonb_build_object(
      'id', v_employee.id,
      'name', v_employee.name,
      'role', v_employee.role,
      'color', v_employee.color
    ),
    'my_shifts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'day_index', s.day_index,
          'start_time', s.start_time,
          'end_time', s.end_time,
          'role', s.role
        ) ORDER BY s.day_index, s.start_time
      )
      FROM shifts s
      WHERE s.user_id = v_user_id
        AND s.employee_id = v_employee.id
        AND s.week = p_week
        AND s.status = 'published'
    ), '[]'::jsonb),
    'team_shifts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'employee_id', s.employee_id,
          'employee_name', e.name,
          'employee_role', e.role,
          'employee_color', e.color,
          'day_index', s.day_index,
          'start_time', s.start_time,
          'end_time', s.end_time,
          'role', s.role
        ) ORDER BY s.day_index, e.name
      )
      FROM shifts s
      JOIN employees e ON e.id = s.employee_id
      WHERE s.user_id = v_user_id
        AND s.week = p_week
        AND s.status = 'published'
    ), '[]'::jsonb),
    'checklist_items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ci.id,
          'category', ci.category,
          'title', ci.title,
          'sort_order', ci.sort_order
        ) ORDER BY ci.category, ci.sort_order, ci.created_at
      )
      FROM checklist_items ci
      WHERE ci.user_id = v_user_id
    ), '[]'::jsonb),
    'checklist_logs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'item_id', cl.item_id,
          'completed_date', cl.completed_date,
          'completed_by', cl.completed_by,
          'completed_at', cl.completed_at
        ) ORDER BY cl.completed_at
      )
      FROM checklist_logs cl
      WHERE cl.user_id = v_user_id
        AND cl.completed_date = p_date
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION toggle_staff_checklist_item(
  p_token text,
  p_item_id uuid,
  p_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_employee employees%ROWTYPE;
  v_item checklist_items%ROWTYPE;
  v_log checklist_logs%ROWTYPE;
BEGIN
  SELECT * INTO v_employee
  FROM employees
  WHERE access_token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_access_token';
  END IF;

  SELECT * INTO v_item
  FROM checklist_items
  WHERE id = p_item_id;

  IF NOT FOUND OR v_item.user_id <> v_employee.user_id THEN
    RAISE EXCEPTION 'invalid_item';
  END IF;

  SELECT * INTO v_log
  FROM checklist_logs
  WHERE item_id = p_item_id
    AND completed_date = p_date;

  IF FOUND THEN
    DELETE FROM checklist_logs WHERE id = v_log.id;
    RETURN jsonb_build_object('completed', false, 'item_id', p_item_id, 'completed_date', p_date);
  END IF;

  INSERT INTO checklist_logs (user_id, item_id, completed_date, completed_by)
  VALUES (v_employee.user_id, p_item_id, p_date, v_employee.name)
  ON CONFLICT (item_id, completed_date)
  DO UPDATE SET completed_by = EXCLUDED.completed_by, completed_at = now();

  RETURN jsonb_build_object(
    'completed', true,
    'item_id', p_item_id,
    'completed_date', p_date,
    'completed_by', v_employee.name,
    'completed_at', now()
  );
END;
$$;

-- The RPCs are callable by anonymous staff (they carry the secret token) and by
-- the signed-in manager.
REVOKE ALL ON FUNCTION get_staff_portal_data(text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_staff_portal_data(text, text, date) TO anon, authenticated;

REVOKE ALL ON FUNCTION toggle_staff_checklist_item(text, uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION toggle_staff_checklist_item(text, uuid, date) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Seed helper: give a brand-new account its default Opening/Closing checklist.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION seed_default_checklist(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM checklist_items WHERE user_id = p_user_id) THEN
    INSERT INTO checklist_items (user_id, category, title, sort_order)
    VALUES
      (p_user_id, 'Opening', 'Unlock doors & disarm alarm', 1),
      (p_user_id, 'Opening', 'Turn on espresso machine & preheat ovens', 2),
      (p_user_id, 'Opening', 'Count opening till / verify float', 3),
      (p_user_id, 'Opening', 'Stock pastry case and cups', 4),
      (p_user_id, 'Opening', 'Check restrooms & seating area', 5),
      (p_user_id, 'Closing', 'Count and reconcile all registers', 1),
      (p_user_id, 'Closing', 'Clean machines and prep stations', 2),
      (p_user_id, 'Closing', 'Take out trash & recycling', 3),
      (p_user_id, 'Closing', 'Set alarm & lock doors', 4);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION seed_default_checklist(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION seed_default_checklist(uuid) TO authenticated;
