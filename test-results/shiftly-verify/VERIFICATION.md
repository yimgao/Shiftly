# Verification — structured checklists, staff proof, manager mobile layout

Date: 2026-12-03

## Automated checks (all passing)

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | pass |
| Typecheck | `npm run typecheck` | pass |
| Production build | `npm run build` | pass |
| Local PostgreSQL 16 policy + behavior tests | `python3 supabase/tests/run_structured_checklists.py` | 51/51 assertions |
| Desktop + mobile layout regression | `PYTHONPATH=/tmp/shiftly-verify-deps python3 test-results/shiftly-verify/verify_layout.py` | 12/12 assertions |
| Demo persistence + split-display boundaries | `PYTHONPATH=/tmp/shiftly-verify-deps python3 test-results/shiftly-verify/verify_boundaries.py` | 4/4 assertions |
| Saved proof / notes / lightbox recheck | `PYTHONPATH=/tmp/shiftly-verify-deps python3 test-results/shiftly-verify/recheck.py` | pass, mobile `scrollWidth` 390 |

`verify_layout.py` and `verify_boundaries.py` need an isolated Chrome on port 9335 and the
demo Vite server on 5173 (`npm run dev -- --port 5173`).

### Layout assertions

- Desktop 1440px: no horizontal overflow, sidebar docked at 0–256px, content starts at 256px, mobile menu trigger hidden.
- Desktop: add/edit-task dialog (with splitting enabled) and photo lightbox fully inside the viewport.
- Mobile 390px: no horizontal overflow, sidebar off-canvas, menu trigger visible.
- Mobile: drawer opens at 0–256px and closes again; page stays at 390px.
- Mobile: add/edit-task dialog and photo lightbox fully inside the viewport (left 16px, right 374px), content scrolls inside the dialog instead of being clipped.

### Boundary assertions

- Demo first load writes `shiftly-dashboard-v1` immediately; ids stay stable across an untouched reload.
- Completed child keeps the family split when eligible staff drops below `splitAtStaff`.
- Completed parent keeps the unsplit form when eligible staff reaches `splitAtStaff`.

## Not yet verified

- A real Supabase Storage HTTP upload (`create_staff_checklist_photo_upload` ticket → `storage.objects` insert → public URL) against a hosted project. Only local PostgreSQL policy simulation and the Demo Mode data-URL flow are covered.
- Applying `supabase/migrations/20261203030000_structured_checklists.sql` to the hosted database. Pushing this commit does **not** apply the migration; it must be deployed separately (e.g. `supabase db push` or the dashboard SQL editor).
