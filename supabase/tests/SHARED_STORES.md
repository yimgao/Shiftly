# Shared-store backend tests

Run `python3 supabase/tests/run_shared_stores.py` from the repository root.
Docker must be running. The runner starts a disposable PostgreSQL 16 container,
applies the existing auth/storage shims plus a minimal `auth.users`, applies
**all migrations unmodified**, executes `shared_stores.sql`, counts assertion
markers, checks the final success marker, and removes the container in `finally`.
No hosted project, credentials, or exposed TCP ports are used.

The tests switch to `authenticated` / `anon` for actual RLS checks; superuser is
used only for fixture setup, expiry manipulation, and catalog inspection.

## API contract

- `get_my_store()` → JSON `{owner_user_id, role}`. Creates an owner membership if
  none exists, otherwise returns the one persisted membership.
- `create_store_invitation(p_email text)` → `{token, email, expires_at}`.
- `accept_store_invitation(p_token text)` → `{owner_user_id, role: 'manager'}`.
- `list_store_members()` → `[{user_id, email, role}]` for current store.
- `remove_store_member(p_user_id uuid)` → void; owner can remove managers only.
- `list_store_invitations()` → `[{id,email,expires_at,accepted_at,revoked_at}]`.
- `revoke_store_invitation(p_invitation_id uuid)` → void.

Only owners create/list/revoke invitations. Tokens are 32 cryptographically
random bytes encoded as hex; only SHA-256 digests are retained. Invitations
expire in seven days and are email-bound, verified against `auth.users.email`
and `email_confirmed_at`, and single use. A repeat invitation to the same email
revokes older pending invitations. Tokens are returned only at creation.

The legacy `user_id` tenant key is never migrated or rekeyed. Six business tables
now authorize the effective owner. Both manager SECURITY DEFINER RPCs (seed and
auto-assignment) use that same effective owner. Staff bearer-token RPCs and the
existing Storage public-read / ticket-insert policies are unchanged.

## Join sequencing and limitations

Accept an invitation **before running dashboard default seeding**. Calling
`get_my_store` first is safe for an empty account. Existing owned business data,
other managers, pending outbound invitations, or an existing manager membership
cause `store_already_assigned`; no data is moved or deleted. Removal immediately
ends shared access; the removed user can provision their own store again.

Join serializes the empty-store check using brief business-table write locks;
this favors safety over maximum concurrent join/write throughput. Tests cover
functional role-based access, not concurrent-load behavior. The runner is plain
PostgreSQL with minimal Supabase shims, not hosted GoTrue/PostgREST or actual
Storage HTTP uploads. Email delivery is not implemented: share `/join?token=...`.
The existing public photo bucket remains public deliberately (existing behavior).
The older structured-checklist test file targets the pre-section schema and is
not run by this current-schema harness.
