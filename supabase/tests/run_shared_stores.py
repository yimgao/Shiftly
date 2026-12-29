#!/usr/bin/env python3
"""All real migrations + shared-store assertions on disposable PostgreSQL 16."""
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid
sys.path.insert(0, str(Path(__file__).resolve().parent))
from migration_plan import migration_paths
ROOT = Path(__file__).resolve().parents[2]
NAME = 'shiftly-stores-' + uuid.uuid4().hex[:10]
def run(args, **kw):
    return subprocess.run(args, check=True, text=True, capture_output=True, **kw)
try:
    run(['docker','run','--rm','-d','--name',NAME,'-e','POSTGRES_PASSWORD=disposable-test','postgres:16'])
    for _ in range(60):
        if subprocess.run(['docker','exec',NAME,'pg_isready','-U','postgres'],capture_output=True).returncode == 0:
            break
        time.sleep(.5)
    else:
        raise RuntimeError('Postgres startup failed')
    def sql(text):
        return run(['docker','exec','-i',NAME,'psql','-X','-q','-U','postgres','-v','ON_ERROR_STOP=1'],input=text)
    sql((ROOT/'supabase/tests/checklist_shims.sql').read_text())
    sql('CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,confirmed_at timestamptz,raw_user_meta_data jsonb DEFAULT \'{}\'::jsonb);')
    # The lead-notification migrations need the Supabase-hosted pg_net
    # extension, which the plain postgres:16 image does not ship. They are
    # unrelated to the store assertions, so they are skipped here and are
    # covered by supabase/tests/run_notify_lead.py instead.
    for path in migration_paths():
        sql(path.read_text())
        print('Applied:',path.name)
    text=(ROOT/'supabase/tests/shared_stores.sql').read_text()
    result=sql(text)
    markers=[s for s in result.stderr.splitlines() if 'PASS:' in s]
    expected=len(re.findall(r'SELECT pg_temp\.(?:ok|rejects)\(',text))
    print('\n'.join(markers))
    assert len(markers)==expected,(len(markers),expected)
    assert 'ALL SHARED STORE ASSERTIONS PASSED' in result.stdout
    print(f'PASS: {len(markers)}/{expected} assertions; PostgreSQL 16; exit 0')
except subprocess.CalledProcessError as e:
    print(e.stdout or ''); print(e.stderr or ''); raise
finally:
    subprocess.run(['docker','rm','-f',NAME],capture_output=True)
