"""Recheck saved proof + mobile overflow with skill CDP driver.
Start isolated Chrome on port 9335 and the demo Vite server on 5173 first.
PYTHONPATH=/tmp/shiftly-verify-deps python3 recheck.py
Uses only test browser localStorage; no app files or live services modified.
"""
import json
import sys
import time
from pathlib import Path
sys.path.insert(0, str(Path.home() / '.hermes/skills/software-development/webapp-testing/scripts'))
from cdp_driver import Driver
root = Path(__file__).parent
D = Driver('http://localhost:5173', port=9335).connect()
try:
    assert D.wait_for_root()
    fixture = json.loads((root / 'proof-fixture.json').read_text())
    D.eval("localStorage.setItem('shiftly-demo-mode','1');localStorage.setItem('shiftly-dashboard-v1'," + json.dumps(json.dumps(fixture)) + ")")
    D.send('Page.navigate', url='http://localhost:5173/app/checklists')
    time.sleep(1)
    D.wait_for_root()
    assert D.eval("document.body.innerText.includes('Regression note: station checked.')")
    assert D.eval("document.querySelectorAll('button[aria-label^=\"View completion photo\"] img').length") == 1
    D.click('button[aria-label^="View completion photo"]')
    time.sleep(.2)
    assert D.eval("document.querySelector('dialog').open")
    assert D.eval("document.querySelector('dialog img').naturalWidth") == 800
    D.click('[aria-label="Close dialog"]')
    D.send('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
    time.sleep(.3)
    metrics = D.eval('({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,visual:visualViewport.width,inner:innerWidth})')
    print('Proof/notes/lightbox PASS; mobile metrics:', metrics)
    assert metrics['scroll'] <= 390, 'Known manager mobile overflow: content exceeds 390px viewport'
finally:
    try:
        D.close()
    except Exception:
        pass
