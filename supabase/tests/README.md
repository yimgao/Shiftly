# Structured checklist SQL regression

Run from the repository root:

```sh
python3 supabase/tests/run_structured_checklists.py
```

Requires Docker. Starts a disposable PostgreSQL 16 container (no published ports), applies local Supabase auth/storage shims, **all real migrations unmodified**, then runs assertion SQL using `authenticated` / `anon` for security checks. Counts PASS markers against assertion calls and removes its container, including on failure. No project secrets or hosted database required.

The storage shim tests real PostgreSQL RLS and bucket configuration. It does **not** run the Supabase Storage HTTP server: JPEG MIME/5 MiB payload rejection is configured in the real bucket, but actual HTTP file upload limits need a Supabase integration smoke test.

## Frontend RPC contracts

- `auto_assign_checklist({p_category: 'Opening' | 'Closing', p_date: 'YYYY-MM-DD', p_force: false})` → `{assignments: [...]}`. Authenticated manager only. Refresh preserves persisted rows. Force reshuffles unfinished tasks; completed rows/assignees remain. A completed parent prevents splitting that family; a completed child keeps the family split even when staffing falls. Use this transactional RPC rather than client-side delete/insert shuffling.
- `get_staff_portal_data({p_token, p_week: 'YYYY-MM-DD', p_date: 'YYYY-MM-DD'})` → `{employee, my_shifts, checklist_items, checklist_logs}`. No `team_shifts`. Items include `description`, `standard`, `parent_item_id`, `split_at_staff`; logs include `photo_url`, `notes`. Only assigned items/logs on that date are visible.
- `create_staff_checklist_photo_upload({p_token, p_item_id, p_date})` → `{bucket: 'checklist-photos', path: '<random UUID>.jpg'}`. Ticket expires in 15 minutes and requires an existing assignment. Call the normal anonymous client's `storage.from(bucket).upload(path, file, {contentType: 'image/jpeg', upsert: false})`, then `getPublicUrl(path)`. **No custom header/client; never put an employee token in an object path.** The random path is an unguessable INSERT-only capability; do not share it before upload. No client UPDATE/DELETE policy is granted.
- `complete_staff_checklist_item({p_token, p_item_id, p_date, p_photo_url: publicUrl, p_notes: string | null})` → log fields plus `{completed: true}`. Also accepts the ticket's bare object path. Requires a nonblank photo, real uploaded object, matching ticket and current assignment. Retrying preserves the original log/photo/notes. The old toggle RPC is dropped.
- `seed_default_checklist({p_user_id})`: only `auth.uid() === p_user_id`; no-op for accounts already containing checklist items. Fresh accounts get structured defaults and a Closing parent with `split_at_staff: 4`, plus A1/A2 children. Existing managers' customized checklists are not overwritten.

## Deployment notes

Composite ownership foreign keys reject cross-tenant employee/item/parent references, including pre-existing corrupt rows when this migration is applied. If such rows already exist, clean them deliberately before deployment; this migration does not silently delete data. Bucket is public-read by requirement: possession of a public photo URL permits viewing it. Upload tickets themselves are private and contain no URL-exposed employee token.
