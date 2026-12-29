# Shiftly

Multi-location staff scheduling and sidework-checklist SaaS for small restaurants — in daily use at a Maryland restaurant.

**Live:** https://shiftly-hmq.pages.dev

## What it does
- Owner / manager / employee roles with per-store data isolation
- Shift scheduling and published schedules employees can view from a personal link
- Sidework checklists with photo + note submission
- Invite flow: single-use 6-digit codes, email binding, 7-day expiry, revocable

## Tech stack
- **Frontend:** React 18, TypeScript, Vite (static SPA)
- **Backend:** Supabase — PostgreSQL with Row-Level Security, 32 stored procedures (RPC)
- **Hosting:** Cloudflare Pages
- **Scale so far:** ~8,900 lines of source, 20+ database migrations

## Security model
Tenant isolation is enforced in the database, not the UI: PostgreSQL Row-Level Security policies plus a `current_store_owner()` check scope every query to the caller's store membership. Joining another store creates a new manager membership — your own store's data is never migrated or exposed.

## Testing
241 automated assertions guard the schema and app:
- 155 SQL-level assertions (RLS policies, stored procedures, invite lifecycle)
- 65 unit tests
- 21 browser tests

## Status
Actively used in production by a real restaurant team. Built and maintained solo.
