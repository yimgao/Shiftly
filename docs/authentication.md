# Email authentication deployment and verification

Redirects are derived from `window.location.origin`; no production hostname is assumed.
In Supabase **Authentication → URL Configuration**, set the intended Site URL and
allow each deployed origin's `/login` and `/reset-password` callback URLs. Also
allow the `/login?next=...` form used for store invitations (use Supabase's documented
redirect wildcard pattern appropriate to that exact trusted origin). Include local
and preview origins only where needed. Do not allow arbitrary third-party origins.
Ensure the hosting platform serves the SPA entry for these direct routes.

Use confirmation/reset email templates that retain Supabase's supplied redirect
URL. Test a real delivered email after deployment: project settings, SMTP delivery,
rate limits, and allowlists cannot be verified by mocked frontend tests.

- Signup and confirmation resend return to `/login`, retaining a validated local
  `next` path, e.g. `/join?token=...`. External/protocol-relative paths are rejected.
- Password reset returns to `/reset-password`. Only an observed Supabase
  `PASSWORD_RECOVERY` event permits updating the password; a normal session or
  visiting the route alone cannot open the form. Recovery redirects all other
  routes to the reset form until the success screen is acknowledged.
- Recovery permission is intentionally in memory, not a localStorage switch.
  Reloading a consumed recovery link requires requesting a fresh email. Missing,
  expired and invalid links show a new-link action instead of a dashboard redirect.
- Password reset and resend acknowledgements do not disclose account eligibility.
- No signup-time checklist is seeded; dashboard/store scope owns initialization.

## Executable checks (no credentials or network auth needed)

```sh
node --test tests/auth-session.test.mjs
npm run lint
npm run typecheck
npm run build
node tests/auth-browser.mjs
```

Open `http://127.0.0.1:5198` in a browser. The page runs eight integration tests
against the real React auth provider, login/recovery pages and recovery route gate,
with an explicitly mocked Supabase transport. It displays PASS/FAIL results and
exposes `window.authResults` for browser automation. Refresh reruns the suite; stop
the fixture server with Ctrl-C. It does not load `.env` or contact Supabase.

The Node suite covers session rejection/error, stale lookup ordering, recovery
and signout events, unsubscribe, callback URLs, safe invitation redirects and
non-enumerating error messages. Browser tests cover actual form events, duplicate
submissions, signup/invite preservation, verified-email demo cleanup, resend,
recovery-only updates, mismatch validation, success navigation, and signout errors.

For deployment acceptance, additionally use a dedicated test account to verify
confirmation email → invite, reset email → password change → subsequent password
login, expired/used links, and a normal-session direct visit to `/reset-password`.
