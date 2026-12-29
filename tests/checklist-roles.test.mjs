import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/**
 * The SQL role matcher lives in the database. This test pins the client-side
 * contract that must stay in step with it: the section role travels from the
 * manager form into the persisted section, and the migration ships the
 * matching helper plus the role-aware auto-assignment.
 */

const migration = await readFile(
  new URL('../supabase/migrations/20261227140000_checklist_section_role.sql', import.meta.url),
  'utf8',
);

test('migration adds a nullable role column to checklist_sections', () => {
  assert.match(migration, /ALTER TABLE public\.checklist_sections\s+ADD COLUMN IF NOT EXISTS role text;/);
  assert.doesNotMatch(migration, /ADD COLUMN IF NOT EXISTS role text NOT NULL/);
});

test('migration defines the role matching helper as case insensitive', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.checklist_role_matches\(p_section_role text, p_staff_role text\)/);
  assert.match(migration, /lower\(btrim\(p_staff_role\)\)/);
});

test('migration preserves the existing auto_assign_checklist signature', () => {
  assert.match(
    migration,
    /CREATE OR REPLACE FUNCTION public\.auto_assign_checklist\(p_category text, p_date date, p_force boolean DEFAULT false\)/,
  );
});

test('role-aware auto assignment keeps the opening and closing windows', () => {
  assert.match(migration, /p_category='Opening' THEN s\.start_time::time < time '14:00'/);
  assert.match(migration, /ELSE s\.end_time::time >= time '17:00'/);
});

test('role-aware auto assignment prefers staff whose role matches the section', () => {
  assert.match(migration, /public\.checklist_role_matches\(/);
});

test('role-aware auto assignment falls back when no staff holds the role', () => {
  // A fallback pass reassigns whatever sections are still unassigned.
  assert.match(migration, /fallback/i);
  assert.match(migration, /grp_sections IS NOT NULL THEN/);
});

test('the checklist section type carries the role', async () => {
  const source = await readFile(new URL('../src/lib/dashboard.ts', import.meta.url), 'utf8');
  assert.match(source, /export type ChecklistSection = \{[\s\S]*?role: string \| null;/);
});

test('the manager form persists the selected role', async () => {
  const source = await readFile(new URL('../src/components/dashboard/Checklists.tsx', import.meta.url), 'utf8');
  assert.match(source, /role: section\.role \?\? ''/);
  assert.match(source, /role: role \|\| null/);
});

test('the role dropdown is offered in the section form', async () => {
  const source = await readFile(new URL('../src/components/dashboard/Checklists.tsx', import.meta.url), 'utf8');
  assert.match(source, /htmlFor="section-role"/);
  assert.match(source, /<option value="">Any role<\/option>/);
});

test('sections are read and written with their role', async () => {
  const supabase = await readFile(new URL('../src/lib/dashboard-supabase.ts', import.meta.url), 'utf8');
  assert.match(supabase, /role: section\.role,/);
  const sync = await readFile(new URL('../src/lib/dashboard-sync.ts', import.meta.url), 'utf8');
  assert.match(sync, /role: section\.role,/);
});
