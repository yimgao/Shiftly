#!/usr/bin/env python3
"""Run the pilot lead notification assertions in a disposable Supabase Postgres container.

This suite is the proof that 20261223140000_pilot_lead_notifications.sql does
what it claims:

  * `signups` gains `notified_at` and `honeypot`,
  * an INSERT into `signups` dispatches exactly one signed webhook to the
    configured Edge Function endpoint,
  * the webhook payload carries the full new row plus the shared secret,
  * a honeypot submission is stored but never dispatched,
  * a row already marked notified is never re-dispatched,
  * `mark_signup_notified` is idempotent,
  * `anon` / `authenticated` can neither read `signups` nor forge
    `notified_at`,
  * a missing vault secret blocks dispatch instead of silently leaking,
  * `retry_unnotified_signups` re-dispatches exactly the failed rows.

It runs against the **real** `supabase/postgres` image, so `pg_net` and
`supabase_vault` are the genuine extensions rather than shims. pg_net's HTTP
worker is disabled inside the container (no outbound network is needed), but
the queued request rows are readable, which is exactly what the assertions
inspect.

No project secrets and no hosted database are required.
"""
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migration_plan import migration_paths

ROOT = Path(__file__).resolve().parents[2]
NAME = "shiftly-notify-lead-test"
IMAGE = "supabase/postgres:15.8.1.060"


def run(cmd, input=None):
    return subprocess.run(cmd, input=input, text=True, capture_output=True)


def sql(text, db="postgres"):
    return run(
        ["docker", "exec", "-i", NAME, "psql", "-X", "-q", "-U", "postgres",
         "-d", db, "-v", "ON_ERROR_STOP=1"],
        input=text,
    )


def main():
    run(["docker", "rm", "-f", NAME])
    started = run(
        ["docker", "run", "-d", "--name", NAME,
         "-e", "POSTGRES_PASSWORD=postgres",
         "-e", "POSTGRES_DB=postgres",
         IMAGE]
    )
    if started.returncode != 0:
        print("FAILED to start the test container")
        print(started.stderr)
        return 1

    try:
        # The supabase/postgres entrypoint runs an init phase (creating roles,
        # schemas and extensions) and then restarts the server. A connection
        # can succeed *during* that init phase, so probing for "can I connect"
        # alone is not enough -- we also have to wait for the init phase to
        # finish, otherwise the server shuts down underneath us.
        ready = False
        for _ in range(120):
            probe = sql("SELECT 1")
            if probe.returncode == 0:
                ready = True
                break
            time.sleep(1)
        if not ready:
            print("FAILED to wait for PostgreSQL to accept connections")
            return 1

        # Wait for the entrypoint's init phase to finish. It writes this marker
        # right before the final restart.
        for _ in range(120):
            marker = sql("SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin'")
            if marker.returncode == 0:
                break
            time.sleep(1)

        # Then confirm the server is stable: it must still be up a moment
        # later, and must have finished its own bootstrap. The image ships
        # `supabase_vault`; `pg_net` is installed by the project migration
        # and is therefore not expected at this point.
        time.sleep(3)
        stable = sql(
            "SELECT count(*) FROM pg_extension WHERE extname = 'supabase_vault'"
        )
        if stable.returncode != 0 or " 1" not in stable.stdout:
            print("FAILED to confirm the container finished its init phase")
            print(stable.stdout[-2000:])
            print(stable.stderr[-2000:])
            return 1

        # pg_net's background worker must not try to make real HTTP calls.
        sql("ALTER SYSTEM SET pg_net.batch_start_delay = '1 hour'; SELECT pg_reload_conf();")
        # supabase_vault needs its owning role to exist before it can be used.
        sql("CREATE SCHEMA IF NOT EXISTS extensions;")

        # The supabase/postgres image ships a real `storage` schema whose
        # `buckets` table lacks the two columns the project migration writes.
        # Add them instead of replacing the table, so the foreign key from
        # `storage.objects` stays intact.
        shim = sql(
            "ALTER TABLE storage.buckets "
            "  ADD COLUMN IF NOT EXISTS public boolean DEFAULT false, "
            "  ADD COLUMN IF NOT EXISTS file_size_limit bigint, "
            "  ADD COLUMN IF NOT EXISTS allowed_mime_types text[];"
        )
        if shim.returncode != 0:
            print("FAILED to extend storage.buckets")
            print(shim.stderr[-2000:])
            return 1

        # This runner uses the supabase/postgres image, which ships pg_net and
        # supabase_vault, so every migration is applied -- including the ones
        # the plain postgres:16 runners have to skip.
        for path in migration_paths(skip_hosted_extension=False):
            result = sql(path.read_text())
            if result.returncode != 0:
                print(f"MIGRATION FAILED: {path.name}")
                print(result.stdout[-4000:])
                print(result.stderr[-4000:])
                return 1

        text = (ROOT / "supabase/tests/notify_lead.sql").read_text()
        result = sql(text)
        markers = [s for s in result.stderr.splitlines() if "PASS:" in s]
        if result.returncode != 0:
            print("SUITE FAILED")
            print(result.stdout[-8000:])
            print(result.stderr[-8000:])
            return 1
        if not markers:
            print("SUITE FAILED: no assertions ran")
            print(result.stdout[-8000:])
            print(result.stderr[-8000:])
            return 1
        print(f"PASS: {len(markers)} notify-lead assertions; {IMAGE}; exit 0")
        for m in markers:
            print("  " + m.strip())
        return 0
    finally:
        run(["docker", "rm", "-f", NAME])


if __name__ == "__main__":
    sys.exit(main())
