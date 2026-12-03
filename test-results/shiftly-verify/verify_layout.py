"""Desktop + mobile layout regression check for the manager dashboard.

Covers the two defects fixed in this pass:
  1. The fixed 256px sidebar forced horizontal page overflow on phones.
  2. The add/edit-task and photo-preview dialogs were clipped on the right.

Start an isolated Chrome on port 9335 and the demo Vite server on 5173 first:
  PYTHONPATH=/tmp/shiftly-verify-deps python3 verify_layout.py

Uses only test browser localStorage; no app files or live services are modified.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path.home() / '.hermes/skills/software-development/webapp-testing/scripts'))
from cdp_driver import Driver

ROOT = Path(__file__).parent
FIXTURE = json.loads((ROOT / 'proof-fixture.json').read_text())
results = []


def check(name, ok, detail=None):
    results.append({'name': name, 'pass': bool(ok), 'detail': detail})
    state = 'PASS' if ok else 'FAIL'
    print(f'{state}: {name}' + (f' — {detail}' if detail is not None else ''))
    assert ok, f'{name}: {detail}'


def reset(driver, width, height, mobile):
    driver.send('Emulation.setDeviceMetricsOverride', width=width, height=height,
                deviceScaleFactor=1, mobile=mobile)
    time.sleep(0.2)
    driver.eval("localStorage.setItem('shiftly-demo-mode','1');localStorage.setItem('shiftly-dashboard-v1',"
                + json.dumps(json.dumps(FIXTURE)) + ')')
    driver.send('Page.navigate', url='http://localhost:5173/app/checklists')
    time.sleep(1)
    driver.wait_for_root()


def overflow(driver):
    return driver.eval('({client:document.documentElement.clientWidth,'
                       'scroll:document.documentElement.scrollWidth,'
                       'visual:visualViewport.width,inner:innerWidth})')


def dialog_box(driver):
    return driver.eval('''(() => {
      const d = document.querySelector('dialog');
      const r = d.getBoundingClientRect();
      return { open: d.open, left: Math.round(r.left), right: Math.round(r.right),
               width: Math.round(r.width), scrollWidth: d.scrollWidth,
               clientWidth: d.clientWidth, viewport: innerWidth };
    })()''')


def close_dialog(driver):
    driver.click('[aria-label="Close dialog"]')
    time.sleep(0.2)


D = Driver('http://localhost:5173', port=9335).connect()
try:
    # ---------------------------------------------------------------- desktop
    reset(D, 1440, 900, False)
    m = overflow(D)
    check('Desktop 1440: no horizontal overflow', m['scroll'] <= 1440, m)
    layout = D.eval('''(() => {
      const a = document.querySelector('aside').getBoundingClientRect();
      const main = document.querySelector('main').getBoundingClientRect();
      const btn = document.querySelector('button[aria-label="Open navigation menu"]');
      return { sidebarLeft: Math.round(a.left), sidebarWidth: Math.round(a.width),
               mainLeft: Math.round(main.left),
               menuHidden: !btn || getComputedStyle(btn).display === 'none' };
    })()''')
    check('Desktop: sidebar docked, content offset by 256px',
          layout['sidebarLeft'] == 0 and layout['sidebarWidth'] == 256 and layout['mainLeft'] == 256, layout)
    check('Desktop: mobile menu button hidden', layout['menuHidden'], layout)
    D.screenshot(str(ROOT / 'desktop-manager-checklists.png'))

    # Add-task modal with splitting enabled (tallest form state).
    D.eval("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Add Task'))?.click()")
    time.sleep(0.4)
    D.eval('''(() => { const cb = document.querySelector('dialog input[type="checkbox"]');
              if (cb && !cb.checked) cb.click(); })()''')
    time.sleep(0.3)
    box = dialog_box(D)
    check('Desktop: add-task split modal inside viewport',
          box['open'] and box['left'] >= 0 and box['right'] <= 1440 and box['scrollWidth'] <= box['clientWidth'], box)
    D.screenshot(str(ROOT / 'desktop-add-split-modal.png'))
    close_dialog(D)

    # Photo preview lightbox.
    D.click('button[aria-label^="View completion photo"]')
    time.sleep(0.3)
    box = dialog_box(D)
    check('Desktop: photo lightbox inside viewport and image loaded',
          box['open'] and box['left'] >= 0 and box['right'] <= 1440 and D.eval("document.querySelector('dialog img').naturalWidth") == 800, box)
    D.screenshot(str(ROOT / 'desktop-manager-lightbox.png'))
    close_dialog(D)

    # ----------------------------------------------------------------- mobile
    reset(D, 390, 844, True)
    m = overflow(D)
    check('Mobile 390: no horizontal overflow', m['scroll'] <= 390, m)
    layout = D.eval('''(() => {
      const a = document.querySelector('aside').getBoundingClientRect();
      const btn = document.querySelector('button[aria-label="Open navigation menu"]');
      return { sidebarRight: Math.round(a.right),
               menuVisible: !!btn && getComputedStyle(btn).display !== 'none' };
    })()''')
    check('Mobile: off-canvas sidebar and visible menu trigger',
          layout['sidebarRight'] <= 0 and layout['menuVisible'], layout)
    D.screenshot(str(ROOT / 'mobile-manager-fixed.png'))

    # Open the navigation drawer.
    D.click('button[aria-label="Open navigation menu"]')
    time.sleep(0.4)
    drawer = D.eval('''(() => {
      const a = document.querySelector('aside').getBoundingClientRect();
      return { left: Math.round(a.left), width: Math.round(a.width),
               scroll: document.documentElement.scrollWidth };
    })()''')
    check('Mobile: drawer opens fully inside viewport', drawer['left'] == 0 and drawer['width'] == 256 and drawer['scroll'] <= 390, drawer)
    D.screenshot(str(ROOT / 'mobile-manager-nav-open.png'))
    D.click('button[aria-label="Close navigation menu"]')
    time.sleep(0.4)
    check('Mobile: drawer closes again', D.eval("document.querySelector('aside').getBoundingClientRect().right") <= 0)

    # Add-task split modal.
    D.eval("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Add Task'))?.click()")
    time.sleep(0.4)
    D.eval('''(() => { const cb = document.querySelector('dialog input[type="checkbox"]');
              if (cb && !cb.checked) cb.click(); })()''')
    time.sleep(0.3)
    box = dialog_box(D)
    check('Mobile: add-task split modal not clipped',
          box['open'] and box['left'] >= 0 and box['right'] <= 390 and box['scrollWidth'] <= box['clientWidth'], box)
    D.screenshot(str(ROOT / 'mobile-add-split-modal.png'))
    close_dialog(D)

    # Photo preview lightbox.
    D.click('button[aria-label^="View completion photo"]')
    time.sleep(0.3)
    box = dialog_box(D)
    check('Mobile: photo lightbox not clipped',
          box['open'] and box['left'] >= 0 and box['right'] <= 390 and box['scrollWidth'] <= box['clientWidth'], box)
    D.screenshot(str(ROOT / 'mobile-manager-lightbox.png'))
    close_dialog(D)

    check('Mobile: page still fits after dialogs', overflow(D)['scroll'] <= 390, overflow(D))
finally:
    try:
        D.close()
    except Exception:
        pass

passed = sum(1 for r in results if r['pass'])
summary = ROOT / 'layout-assertions.json'
summary.write_text(json.dumps({'passed': passed, 'total': len(results), 'results': results}, indent=2))
print(f'PASS: {passed}/{len(results)} layout assertions')
