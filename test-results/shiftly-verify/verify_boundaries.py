"""Integration-boundary checks for Demo Mode and split-task display.

Boundary 1: the first Demo load must persist default data immediately, so a
reload (or the staff portal) sees the same ids. Previously loadLocalData()
returned fresh random data without writing it.

Boundary 2: after headcount changes, the manager view must keep the split mode
that completed work (or surviving assignments) locked in, matching the
assignChecklist / auto_assign_checklist rules:
  - a completed parent stays unsplit, even when staff grows past the threshold
  - a completed child keeps its family split, even when staff drops below it

Start an isolated Chrome on port 9335 and the demo Vite server on 5173 first:
  PYTHONPATH=/tmp/shiftly-verify-deps python3 verify_boundaries.py
"""
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path.home() / '.hermes/skills/software-development/webapp-testing/scripts'))
from cdp_driver import Driver

ROOT = Path(__file__).parent
results = []


def check(name, ok, detail=None):
    results.append({'name': name, 'pass': bool(ok), 'detail': detail})
    print(('PASS' if ok else 'FAIL') + f': {name}' + (f' — {detail}' if detail is not None else ''))
    assert ok, f'{name}: {detail}'


def week_and_day(today):
    monday = today - timedelta(days=today.weekday())
    return monday.isoformat(), today.weekday()


D = Driver('http://localhost:5173', port=9335).connect()
try:
    # ------------------------------------------------------- Boundary 1
    D.send('Emulation.setDeviceMetricsOverride', width=1440, height=900, deviceScaleFactor=1, mobile=False)
    D.eval("localStorage.clear(); localStorage.setItem('shiftly-demo-mode','1')")
    D.send('Page.navigate', url='http://localhost:5173/app/schedule')
    time.sleep(1)
    D.wait_for_root()

    first = D.eval('''(() => {
      const raw = localStorage.getItem('shiftly-dashboard-v1');
      if (!raw) return { persisted: false };
      const d = JSON.parse(raw);
      return { persisted: true, employees: d.employees.length, shifts: d.shifts.length,
               itemId: d.checklists[0].items[0].id, shiftId: d.shifts[0].id };
    })()''')
    check('Demo first load writes default data to localStorage', first['persisted'], first)

    D.send('Page.reload')
    time.sleep(1)
    D.wait_for_root()
    second = D.eval('''(() => {
      const d = JSON.parse(localStorage.getItem('shiftly-dashboard-v1'));
      return { itemId: d.checklists[0].items[0].id, shiftId: d.shifts[0].id };
    })()''')
    check('Demo ids stay stable across an untouched reload',
          first.get('itemId') == second['itemId'] and first.get('shiftId') == second['shiftId'],
          {'before': first, 'after': second})

    # ------------------------------------------------------- Boundary 2
    today = date.today()
    today_key = today.isoformat()
    week, day_index = week_and_day(today)

    def apply_fixture(split_completed, staff_count):
        D.eval('''(() => {
          localStorage.clear();
          localStorage.setItem('shiftly-demo-mode','1');
          return true;
        })()''')
        D.send('Page.navigate', url='http://localhost:5173/app/schedule')
        time.sleep(1)
        D.wait_for_root()
        seed = '''(() => {
          const data = JSON.parse(localStorage.getItem('shiftly-dashboard-v1'));
          const staff = data.employees;
          const shift = (emp, prefix, start, end) => ({
            id: prefix + emp.id, employeeId: emp.id, day: %d,
            start: start, end: end, role: emp.role, week: '%s', status: 'published'
          });
          data.shifts = [
            ...staff.slice(0, %d).map(e => shift(e, 'open-', '07:00', '13:00')),
            ...staff.map(e => shift(e, 'close-', '14:30', '19:00'))
          ];
          const opening = data.checklists.find(c => c.title === 'Opening');
          const closing = data.checklists.find(c => c.title === 'Closing');
          const [parent] = opening.items.filter(i => i.splitAtStaff);
          const children = opening.items.filter(i => i.parentItemId === parent.id);
          const closingParent = closing.items.filter(i => i.splitAtStaff)[0];
          const nonSplit = opening.items.filter(i => !i.parentItemId && !i.splitAtStaff);
          const target = '%s';
          if (target === 'child') {
            children[0].completedOn = ['%s'];
            children[0].completedBy = { ['%s']: staff[0].name };
            children[0].completedAt = { ['%s']: new Date().toISOString() };
            data.checklistAssignments = [...nonSplit, ...children].map((item, i) => ({
              id: 'a' + i, itemId: item.id, employeeId: staff[i %% staff.length].id, assignedDate: '%s'
            }));
          } else {
            closingParent.completedOn = ['%s'];
            closingParent.completedBy = { ['%s']: staff[0].name };
            closingParent.completedAt = { ['%s']: new Date().toISOString() };
          }
          localStorage.setItem('shiftly-dashboard-v1', JSON.stringify(data));
          return true;
        })()''' % (day_index, week, staff_count, split_completed, today_key, today_key, today_key,
                    today_key, today_key, today_key, today_key)
        D.eval(seed)
        D.send('Page.navigate', url='http://localhost:5173/app/checklists')
        time.sleep(1)
        D.wait_for_root()
        return D.eval('document.body.innerText')

    # Completed child + only 2 staff (threshold 4): split stays visible.
    text = apply_fixture('child', 2)
    check('Completed child keeps split mode below threshold',
          'Opening\n1/6 complete' in text and '2 eligible staff' in text
          and 'Split into 2 subtasks for this team' in text, text[:600])

    # Completed parent + 4 staff (threshold 4): Closing parent stays unsplit.
    text = apply_fixture('parent', 4)
    check('Completed parent keeps unsplit mode at/above threshold',
          'Closing\n1/4 complete' in text and '4 eligible staff' in text
          and text.count('Split into 2 subtasks for this team') == 1, text[-900:])
finally:
    try:
        D.close()
    except Exception:
        pass

passed = sum(1 for r in results if r['pass'])
summary = ROOT / 'boundary-assertions.json'
summary.write_text(json.dumps({'passed': passed, 'total': len(results), 'results': results}, indent=2))
print(f'PASS: {passed}/{len(results)} boundary assertions')
