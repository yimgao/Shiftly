/*
# Create signups table

1. New Tables
- `signups`
  - `id` (uuid, primary key, default gen_random_uuid())
  - `business_name` (text, not null) - name of the visitor's business
  - `email` (text, not null) - contact email
  - `team_size` (text, not null) - size of their hourly team
  - `industry` (text, not null) - industry they operate in
  - `created_at` (timestamptz, default now())
2. Security
- Enable RLS on `signups`.
- Grant INSERT to `anon` + `authenticated` (public marketing form, single-tenant, no sign-in).
- Allow anon + authenticated INSERT only. No read/update/delete exposed to the public API.
*/

CREATE TABLE IF NOT EXISTS signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL,
  email text NOT NULL,
  team_size text NOT NULL,
  industry text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE signups ENABLE ROW LEVEL SECURITY;

GRANT INSERT ON signups TO anon, authenticated;

DROP POLICY IF EXISTS "anon_insert_signups" ON signups;
CREATE POLICY "anon_insert_signups" ON signups
FOR INSERT
TO anon, authenticated
WITH CHECK (true);
