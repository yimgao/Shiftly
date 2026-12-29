/*
notify-lead — Edge Function tests.

Runs the real `supabase/functions/notify-lead/index.ts` inside Deno with a
mocked `fetch` (for Resend) and a mocked Supabase client, so no real email is
sent and no hosted project is touched.

Covered:
  * a request with a wrong / missing secret is rejected with 401 and sends
    no email,
  * by default only ONE email is sent (the owner notification), because
    NOTIFY_LEAD_SEND_CONFIRMATION defaults to "false",
  * when the confirmation switch is on, exactly two emails are sent,
  * the owner email has the business name in the subject, contains the
    email / team size / industry / submitted time in the body, and sets
    Reply-To to the *lead's* address so a reply reaches the lead,
  * the lead's confirmation email sets Reply-To to the owner's address, and
    the two emails use different Reply-To values,
  * the lead auto-reply states that the request was received, that we
    contact within 1 business day, and what the free website includes,
  * `notified_at` is marked after the owner email succeeds, regardless of
    the confirmation switch,
  * a confirmation failure still leaves the row marked (the owner email is
    not re-sent), and never re-notifies the owner,
  * a honeypot submission sends nothing,
  * an already-notified row sends nothing,
  * an owner-notification failure leaves the row unnotified so it stays
    retryable,
  * the destination addresses are never taken from the request body.

Usage: deno test --allow-env --allow-net supabase/functions/notify-lead/index.test.ts
*/
import { assert, assertEquals, assertNotEquals, assertStringIncludes } from 'jsr:@std/assert@1';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

interface SentEmail {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  html: string;
  text: string;
}

interface MockState {
  sent: SentEmail[];
  resendStatus: number;
  resendFailureOn: number | null; // 1-based index of the email call that fails
  resendCalls: number; // every attempted call, successful or not
  markError: string | null;
  existingNotifiedAt: string | null;
  markedIds: string[];
}

const mock: MockState = {
  sent: [],
  resendStatus: 200,
  resendFailureOn: null,
  resendCalls: 0,
  markError: null,
  existingNotifiedAt: null,
  markedIds: [],
};

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  if (url === RESEND_ENDPOINT) {
    // Count every attempt, so a failing call still advances the index.
    mock.resendCalls += 1;
    const callIndex = mock.resendCalls;
    const payload = JSON.parse(String(init?.body ?? '{}')) as SentEmail;
    if (mock.resendFailureOn === callIndex) {
      // The failing call uses resendStatus as its HTTP status.
      return new Response(JSON.stringify({ message: 'simulated Resend failure' }), {
        status: mock.resendStatus,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    mock.sent.push(payload);
    // A successful call always answers 200, regardless of resendStatus,
    // which only describes the failing call.
    return new Response(JSON.stringify({ id: `resend-test-${callIndex}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // The RPC check must come first: its URL also contains `/rest/v1/`.
  if (url.includes('/rest/v1/rpc/mark_signup_notified')) {
    if (mock.markError) {
      return new Response(JSON.stringify({ message: mock.markError }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { p_id?: string };
    mock.markedIds.push(body.p_id ?? '');
    return new Response(JSON.stringify(mock.existingNotifiedAt ?? '2026-12-23T10:00:00Z'), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (url.includes('/rest/v1/')) {
    return new Response(
      JSON.stringify(mock.existingNotifiedAt ? { notified_at: mock.existingNotifiedAt } : null),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  return realFetch(input as Request, init);
}) as typeof fetch;

// ---------------------------------------------------------------------------
// Environment + module under test
// ---------------------------------------------------------------------------

const SECRET = 'test-webhook-secret';
const OWNER_INBOX = 'owner@shiftly.test';
const OWNER_REPLY = 'boss@shiftly.test';

Deno.env.set('NOTIFY_LEAD_WEBHOOK_SECRET', SECRET);
Deno.env.set('RESEND_API_KEY', 'test-resend-key');
Deno.env.set('NOTIFY_LEAD_TO_EMAIL', OWNER_INBOX);
Deno.env.set('NOTIFY_LEAD_REPLY_TO_EMAIL', OWNER_REPLY);
Deno.env.set('NOTIFY_LEAD_FROM_EMAIL', OWNER_REPLY);
Deno.env.set('SUPABASE_URL', 'https://project.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
// The confirmation switch must default to off, exactly like production.
Deno.env.delete('NOTIFY_LEAD_SEND_CONFIRMATION');

const { handler } = await import('./index.ts');

const LEAD = {
  id: '3f6c1d2e-1111-2222-3333-444455556666',
  business_name: 'Blue Bottle Coffee',
  email: 'owner@bluebottle.test',
  team_size: '6-15 people',
  industry: 'Restaurant / Food',
  created_at: '2026-12-23T09:30:00.000Z',
};

function reset(): void {
  mock.sent = [];
  mock.resendStatus = 200;
  mock.resendFailureOn = null;
  mock.resendCalls = 0;
  mock.markError = null;
  mock.existingNotifiedAt = null;
  mock.markedIds = [];
  Deno.env.delete('NOTIFY_LEAD_SEND_CONFIRMATION');
}

function enableConfirmation(): void {
  Deno.env.set('NOTIFY_LEAD_SEND_CONFIRMATION', 'true');
}

function webhook(
  body: unknown,
  secret: string | null = SECRET,
): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (secret !== null) headers.set('x-notify-lead-secret', secret);
  return new Request('https://project.supabase.co/functions/v1/notify-lead', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

const PAYLOAD = {
  type: 'INSERT',
  table: 'signups',
  schema: 'public',
  record: LEAD,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

Deno.test('rejects a request with a wrong secret and sends nothing', async () => {
  reset();
  const res = await handler(webhook(PAYLOAD, 'not-the-secret'));
  assertEquals(res.status, 401);
  assertEquals(mock.sent.length, 0);
});

Deno.test('rejects a request with no secret at all', async () => {
  reset();
  const res = await handler(webhook(PAYLOAD, null));
  assertEquals(res.status, 401);
  assertEquals(mock.sent.length, 0);
});

Deno.test('rejects a malformed payload', async () => {
  reset();
  const res = await handler(webhook({ type: 'INSERT', table: 'signups' }));
  assertEquals(res.status, 400);
  assertEquals(mock.sent.length, 0);
});

Deno.test('rejects a lead email that is not a valid address', async () => {
  reset();
  const res = await handler(
    webhook({ ...PAYLOAD, record: { ...LEAD, email: 'not-an-email' } }),
  );
  assertEquals(res.status, 400);
  assertEquals(mock.sent.length, 0);
});

Deno.test('by default only the owner notification is sent (confirmation switch off)', async () => {
  reset();
  const res = await handler(webhook(PAYLOAD));
  assertEquals(res.status, 200);
  assertEquals(mock.sent.length, 1);

  const owner = mock.sent[0];
  assertEquals(owner.to, [OWNER_INBOX]);
  // The row is still marked: the owner email is what `notified_at` tracks.
  assertEquals(mock.markedIds, [LEAD.id]);
});

Deno.test('the confirmation switch defaults to false even when unset', async () => {
  reset();
  Deno.env.delete('NOTIFY_LEAD_SEND_CONFIRMATION');
  await handler(webhook(PAYLOAD));
  assertEquals(mock.sent.length, 1);
});

Deno.test('with the confirmation switch on, exactly two emails are sent', async () => {
  reset();
  enableConfirmation();
  const res = await handler(webhook(PAYLOAD));
  assertEquals(res.status, 200);
  assertEquals(mock.sent.length, 2);

  const owner = mock.sent[0];
  const reply = mock.sent[1];

  assertEquals(owner.to, [OWNER_INBOX]);
  assertEquals(reply.to, [LEAD.email]);
  assertEquals(mock.markedIds, [LEAD.id]);
});

Deno.test('owner email: subject contains the business name', async () => {
  reset();
  await handler(webhook(PAYLOAD));
  const owner = mock.sent[0];
  assertStringIncludes(owner.subject, 'Blue Bottle Coffee');
});

Deno.test('owner email: body contains email, team size, industry and time', async () => {
  reset();
  await handler(webhook(PAYLOAD));
  const owner = mock.sent[0];

  assertStringIncludes(owner.text, 'owner@bluebottle.test');
  assertStringIncludes(owner.text, '6-15 people');
  assertStringIncludes(owner.text, 'Restaurant / Food');
  assertStringIncludes(owner.text, '2026-12-23 09:30 UTC');
  assertStringIncludes(owner.html, 'owner@bluebottle.test');
  assertStringIncludes(owner.html, '6-15 people');
  assertStringIncludes(owner.html, 'Restaurant / Food');
  assertStringIncludes(owner.html, '2026-12-23 09:30 UTC');
});

Deno.test('owner email: Reply-To is the lead address, so replying reaches the lead', async () => {
  reset();
  await handler(webhook(PAYLOAD));
  assertEquals(mock.sent.length, 1);
  // Hitting "reply" on the notification must reach the prospective customer.
  assertEquals(mock.sent[0].reply_to, LEAD.email);
  // ...and it must NOT be the owner's own address.
  assertNotEquals(mock.sent[0].reply_to, OWNER_REPLY);
});

Deno.test('confirmation email: Reply-To is the owner address, so the lead replies reach the owner', async () => {
  reset();
  enableConfirmation();
  await handler(webhook(PAYLOAD));
  assertEquals(mock.sent.length, 2);
  assertEquals(mock.sent[1].to, [LEAD.email]);
  assertEquals(mock.sent[1].reply_to, OWNER_REPLY);
});

Deno.test('the two emails use different Reply-To addresses', async () => {
  reset();
  enableConfirmation();
  await handler(webhook(PAYLOAD));
  assertEquals(mock.sent[0].reply_to, LEAD.email);
  assertEquals(mock.sent[1].reply_to, OWNER_REPLY);
  assertNotEquals(mock.sent[0].reply_to, mock.sent[1].reply_to);
});

Deno.test('lead auto-reply: confirms receipt, 1 business day, and what the free site includes', async () => {
  reset();
  enableConfirmation();
  await handler(webhook(PAYLOAD));
  const reply = mock.sent[1];

  // Received
  assertStringIncludes(reply.text.toLowerCase(), 'we received your pilot request');
  // 1 business day
  assertStringIncludes(reply.text.toLowerCase(), 'within 1 business day');
  // What the free website includes
  assertStringIncludes(reply.text.toLowerCase(), 'free store website');
  assertStringIncludes(reply.text.toLowerCase(), 'ready-to-use store website');

  assertStringIncludes(reply.html.toLowerCase(), 'we received your pilot request');
  assertStringIncludes(reply.html.toLowerCase(), 'within 1 business day');
  assertStringIncludes(reply.html.toLowerCase(), 'free store website');
});

Deno.test('honeypot submission sends nothing and marks nothing', async () => {
  reset();
  const res = await handler(
    webhook({ ...PAYLOAD, record: { ...LEAD, honeypot: 'http://spam.example' } }),
  );
  assertEquals(res.status, 200);
  assertEquals(mock.sent.length, 0);
  assertEquals(mock.markedIds.length, 0);
});

Deno.test('an already-notified row sends nothing', async () => {
  reset();
  mock.existingNotifiedAt = '2026-12-23T09:31:00.000Z';
  const res = await handler(webhook(PAYLOAD));
  assertEquals(res.status, 200);
  assertEquals(mock.sent.length, 0);
});

Deno.test('an owner-notification failure leaves the row unnotified so it stays retryable', async () => {
  reset();
  mock.resendStatus = 500;
  mock.resendFailureOn = 1;
  const res = await handler(webhook(PAYLOAD));
  assertEquals(res.status, 502);
  assertEquals(mock.markedIds.length, 0);
});

Deno.test('a confirmation failure still leaves the row marked notified', async () => {
  reset();
  enableConfirmation();
  // The owner email (call 1) succeeds; the confirmation email (call 2) fails.
  mock.resendStatus = 500;
  mock.resendFailureOn = 2;
  const res = await handler(webhook(PAYLOAD));
  // The owner already knows, so the request itself is not an error.
  assertEquals(res.status, 200);
  // The row IS marked: the owner notification succeeded.
  assertEquals(mock.markedIds, [LEAD.id]);
});

Deno.test('a confirmation failure never re-sends the owner notification on retry', async () => {
  reset();
  enableConfirmation();
  mock.resendStatus = 500;
  mock.resendFailureOn = 2;
  await handler(webhook(PAYLOAD));

  // The first attempt sent exactly one email (the owner notification) and
  // marked the row. A retry must therefore send nothing at all.
  assertEquals(mock.sent.length, 1);

  reset();
  enableConfirmation();
  mock.existingNotifiedAt = '2026-12-23T09:31:00.000Z'; // the row is already marked
  const res = await handler(webhook(PAYLOAD));
  assertEquals(res.status, 200);
  assertEquals(mock.sent.length, 0);
  assertEquals(mock.markedIds.length, 0);
});

Deno.test('a confirmation failure does not clear notified_at', async () => {
  reset();
  enableConfirmation();
  mock.resendStatus = 500;
  mock.resendFailureOn = 2;
  await handler(webhook(PAYLOAD));

  // mark_signup_notified is the only write to notified_at, and it is called
  // before the confirmation phase. No second call can unset it.
  assertEquals(mock.markedIds.length, 1);
});

Deno.test('the destination address is never taken from the request body', async () => {
  reset();
  enableConfirmation();
  // A hostile payload tries to redirect the owner email elsewhere.
  await handler(
    webhook({
      ...PAYLOAD,
      to: 'attacker@evil.test',
      email: 'attacker@evil.test',
      notify_to: 'attacker@evil.test',
      record: { ...LEAD, email: LEAD.email },
    }),
  );
  assertEquals(mock.sent[0].to, [OWNER_INBOX]);
  assertEquals(mock.sent[1].to, [LEAD.email]);
});

Deno.test('submitted values are HTML-escaped in the email body', async () => {
  reset();
  const nasty = '<script>alert(1)</script>';
  await handler(webhook({ ...PAYLOAD, record: { ...LEAD, business_name: nasty } }));
  const owner = mock.sent[0];
  assert(!owner.html.includes(nasty), 'raw script tag leaked into the HTML body');
  assertStringIncludes(owner.html, '&lt;script&gt;');
});
