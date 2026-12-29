#!/usr/bin/env python3
"""Run the privilege-tightening assertions in a disposable PostgreSQL 16 container.

This suite is the proof that 20261223120000_tighten_table_privileges.sql does
what it claims:

  * `authenticated` can no longer TRUNCATE / REFERENCES / TRIGGER the business
    tables (TRUNCATE bypasses RLS, so it is the dangerous one),
  * `anon` can no longer read or write the business tables directly,
  * the employee staff portal still works for `anon`, because it reads through
    SECURITY DEFINER RPCs rather than through table privileges,
  * normal scheduling / checklist / employee writes still work.

It applies the local Supabase auth/storage shims and **all real migrations
unmodified**, then runs supabase/tests/tighten_privileges.sql as the
`authenticated` and `anon` roles. No project secrets or hosted database
required.
"""
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migration_plan import migration_paths

ROOT = Path(__file__).resolve().parents[2]
NAME = "shiftly-tighten-privs-test"


def run(cmd, input=None, check=False):
    return subprocess.run(cmd, input=input, text=True, capture_output=True, check=check)


def sql(text, name=NAME):
    return run(
        ["docker", "exec", "-i", name, "psql", "-X", "-q", "-U", "postgres",
         "-v", "ON_ERROR_STOP=1"],
        input=text,
    )


def main():
    run(["docker", "rm", "-f", NAME], check=False)
    started = run(
        ["docker", "run", "-d", "--name", NAME, "-e", "POSTGRES_PASSWORD=postgres",
         "postgres:16"]
    )
    if started.returncode != 0:
        print("FAILED to start the test container")
        print(started.stderr)
        return 1

    try:
        for _ in range(60):
            probe = sql("SELECT 1")
            if probe.returncode == 0:
                break
            import time
            time.sleep(1)
        else:
            print("FAILED to wait for PostgreSQL to accept connections")
            return 1

        sql((ROOT / "supabase/tests/checklist_shims.sql").read_text())
        sql(
            "CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY,email text,"
            "email_confirmed_at timestamptz,confirmed_at timestamptz,"
            "raw_user_meta_data jsonb DEFAULT '{}'::jsonb);"
        )
        for path in migration_paths():
            result = sql(path.read_text())
            if result.returncode != 0:
                print(f"MIGRATION FAILED: {path.name}")
                print(result.stdout[-2000:])
                print(result.stderr[-2000:])
                return 1

        text = (ROOT / "supabase/tests/tighten_privileges.sql").read_text()
        result = sql(text)
        # psql sends NOTICE to stderr, so the PASS markers live there.
        markers = [s for s in result.stderr.splitlines() if "PASS:" in s]
        if result.returncode != 0:
            print("SUITE FAILED")
            print(result.stdout[-4000:])
            print(result.stderr[-4000:])
            return 1
        if not markers:
            print("SUITE FAILED: no assertions ran")
            print(result.stdout[-4000:])
            print(result.stderr[-4000:])
            return 1
        print(f"PASS: {len(markers)} privilege assertions; PostgreSQL 16; exit 0")
        return 0
    finally:
        run(["docker", "rm", "-f", NAME], check=False)


if __name__ == "__main__":
    sys.exit(main())
