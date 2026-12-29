#!/usr/bin/env python3
"""Shared helpers for the local Postgres test runners.

Every runner in supabase/tests/ applies the real migrations to a disposable
PostgreSQL container. Two of them cannot run everywhere:

`20261223140000_pilot_lead_notifications.sql` and
`20261223160000_signups_insert_grant_fix.sql` need the Supabase-hosted `pg_net`
extension, which the plain `postgres:16` image does not ship. Applying them
there fails with:

    Could not open extension control file ".../extension/pg_net.control"

Those two migrations are unrelated to the store / checklist / privilege
assertions, so the runners below skip them. They are covered by their own
suite, `supabase/tests/run_notify_lead.py`, which uses the
`supabase/postgres:15.8.1.060` image that ships `pg_net` and `supabase_vault`.

Keeping the skip list in one place stops the runners from drifting apart when
a third migration needs the same treatment.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

# Migrations that require extensions the plain postgres:16 image does not ship.
# Each entry names the extension it needs and the suite that covers it instead.
HOSTED_EXTENSION_MIGRATIONS = {
    "20261223140000_pilot_lead_notifications.sql": "pg_net",
    "20261223160000_signups_insert_grant_fix.sql": "pg_net",
}


def migration_paths(skip_hosted_extension: bool = True):
    """Return the migration files to apply, in timestamp order.

    When `skip_hosted_extension` is true, migrations that need an extension
    only Supabase provides are dropped, and the reason is printed so a test
    run never looks silently incomplete.
    """
    paths = sorted((ROOT / "supabase/migrations").glob("*.sql"))
    if not skip_hosted_extension:
        return paths

    kept = []
    for path in paths:
        extension = HOSTED_EXTENSION_MIGRATIONS.get(path.name)
        if extension:
            print(f"Skipped: {path.name} (needs the hosted {extension} extension; "
                  f"covered by supabase/tests/run_notify_lead.py)")
            continue
        kept.append(path)
    return kept
