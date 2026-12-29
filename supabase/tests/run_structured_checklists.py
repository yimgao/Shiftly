#!/usr/bin/env python3
"""Run unmodified migrations + behavioral SQL against ephemeral PostgreSQL 16.
No hosted project, credentials, Python packages, or exposed TCP ports required.
"""
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migration_plan import migration_paths

ROOT = Path(__file__).resolve().parents[2]
NAME = "shiftly-checklist-test-" + uuid.uuid4().hex[:10]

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
    paths += migration_paths()
    paths += [ROOT / "supabase/tests/structured_checklists.sql"]
    for path in paths:
        sql = path.read_text()
        result = run(["docker", "exec", "-i", NAME, "psql", "-X", "-q", "-U", "postgres", "-v", "ON_ERROR_STOP=1"], input=sql)
        print("Applied:", path.relative_to(ROOT))
        if path.name == "structured_checklists.sql":
            markers = [line for line in result.stderr.splitlines() if "PASS:" in line]
            expected = len(re.findall(r"SELECT pg_temp\.(?:ok|rejects)\(", sql))
            print("\n".join(markers))
            assert len(markers) == expected, (len(markers), expected)
            assert "ALL STRUCTURED CHECKLIST ASSERTIONS PASSED" in result.stdout
            print(f"PASS: {len(markers)}/{expected} behavioral assertions; PostgreSQL 16; exit 0")
except subprocess.CalledProcessError as error:
    print(error.stdout or "")
    print(error.stderr or "")
    raise
finally:
    subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
