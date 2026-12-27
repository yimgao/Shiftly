#!/usr/bin/env python3
"""Run unmodified migrations + announcement behavioral SQL against ephemeral PostgreSQL 16.
No hosted project, credentials, Python packages, or exposed TCP ports required.
"""
from pathlib import Path
import re
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
NAME = "shiftly-announcement-test-" + uuid.uuid4().hex[:10]

# The pilot-lead notification migrations need pg_net, which the plain
# postgres:16 image does not ship. They are not this suite's concern and are
# tested by run_notify_lead.py against a project image that has the extension.
EXCLUDED = {"20261223140000_pilot_lead_notifications.sql",
            "20261223160000_signups_insert_grant_fix.sql"}

def run(args, **kwargs):
    return subprocess.run(args, check=True, text=True, capture_output=True, **kwargs)

try:
    run(["docker", "run", "--rm", "-d", "--name", NAME,
         "-e", "POSTGRES_PASSWORD=local-disposable-test", "postgres:16"])
    for attempt in range(60):
        probe = subprocess.run(["docker", "exec", NAME, "pg_isready", "-U", "postgres"], capture_output=True)
        if probe.returncode == 0:
            break
        time.sleep(0.5)
    else:
        raise RuntimeError("PostgreSQL did not become ready")
    paths = [ROOT / "supabase/tests/checklist_shims.sql"]
    paths += [p for p in sorted((ROOT / "supabase/migrations").glob("*.sql"))
              if p.name not in EXCLUDED]
    paths += [ROOT / "supabase/tests/announcements.sql"]
    for path in paths:
        sql = path.read_text()
        result = run(["docker", "exec", "-i", NAME, "psql", "-X", "-q", "-U", "postgres", "-v", "ON_ERROR_STOP=1"], input=sql)
        print("Applied:", path.relative_to(ROOT))
        if path.name == "announcements.sql":
            markers = [line for line in result.stderr.splitlines() if "PASS:" in line]
            # Every assertion emits exactly one PASS line (pg_temp.ok /
            # pg_temp.rejects). Count them from the source so a silently
            # skipped assertion cannot be reported as success.
            expected = len(re.findall(r"SELECT pg_temp\.(?:ok|rejects)\(", sql))
            print("\n".join(markers))
            assert len(markers) == expected, (len(markers), expected)
            assert "ALL ANNOUNCEMENT ASSERTIONS PASSED" in result.stdout
            print(f"PASS: {len(markers)}/{expected} behavioral assertions; PostgreSQL 16; exit 0")
except subprocess.CalledProcessError as error:
    print(error.stdout or "")
    print(error.stderr or "")
    raise
finally:
    subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
