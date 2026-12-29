/*
notify-lead — pilot lead notification.

Called by the `signups` INSERT trigger (via pg_net) whenever a public pilot
request lands. Sends two emails through Resend:

  1. To the owner (the notification inbox) so a new lead is impossible to
     miss.
  2. An auto-reply to the lead, confirming receipt and setting expectations.

Security
  * The database → function hop is authenticated with a shared secret that
    lives in Supabase secrets and Supabase Vault. Neither value is ever
    written into this source file.
  * The request body is not trusted for the *destination* addresses; those
    come from secrets. Only the lead's own submitted fields are read from
    the body, and they are only ever used as content, never as a routing
    target.
  * The webhook shape is validated before anything is sent.

Idempotency
  * `signups.notified_at` is set only after the *owner* notification ("通知我")
    was accepted by the provider. That is the single source of truth for "the
    owner knows about this lead".
  * The lead's auto-reply is a separate, optional second phase controlled by
    `NOTIFY_LEAD_SEND_CONFIRMATION` (default off). It never affects
    `notified_at`: a confirmation failure must not re-notify the owner, and
    must not clear a flag that was already set.
  * Because the owner email is sent first and marks the row, a failed
    confirmation can never cause a duplicate "通知我" on retry.

Environment (Supabase secrets)
  RESEND_API_KEY              — Resend API key
  NOTIFY_LEAD_WEBHOOK_SECRET  — shared secret shared with the database trigger
  NOTIFY_LEAD_TO_EMAIL        — inbox that receives new-lead notifications
  NOTIFY_LEAD_REPLY_TO_EMAIL  — the owner's address; used as Reply-To for the
                                lead's confirmation email only
  NOTIFY_LEAD_FROM_EMAIL      — verified Resend sender (defaults to
                                NOTIFY_LEAD_REPLY_TO_EMAIL)
  NOTIFY_LEAD_SEND_CONFIRMATION — "true" to also email the lead. Default
                                "false": turn it on only once the sending
                                domain is verified in Resend.

Reply-To routing
  * The owner notification ("通知我") sets Reply-To to the *lead's* submitted
    address, so hitting "reply" reaches the prospective customer directly.
  * The lead's confirmation email sets Reply-To to NOTIFY_LEAD_REPLY_TO_EMAIL,
    so the lead's replies come back to the owner.
*/

import { createClient } from 'jsr:@supabase/supabase-js@2';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const SECRET_HEADER = 'x-notify-lead-secret';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': `authorization, x-client-info, apikey, content-type, ${SECRET_HEADER}`,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Minimal, dependency-free HTML escaping for values we echo back. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Plain-text line for the email body. */
function escapeText(value: string): string {
  return value.replace(/\r?\n/g, ' ').trim();
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

interface LeadRecord {
  id: string;
  business_name: string;
  email: string;
  team_size: string;
  industry: string;
  created_at: string;
}

/**
 * Reads the lead row out of the webhook body.
 *
 * Supabase Database Webhooks send `{type, table, schema, record}`, while the
 * pg_net trigger in this project sends the same shape by hand. Both are
 * accepted; anything else is rejected.
 */
function parseLead(payload: unknown): LeadRecord | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const body = payload as Record<string, unknown>;

  const record = (body.record ?? (body.data as Record<string, unknown> | undefined)?.record ??
    body.data) as Record<string, unknown> | undefined;
  if (!record || typeof record !== 'object') return null;

  const pick = (key: string): string => {
    const value = record[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  const id = pick('id');
  const businessName = pick('business_name');
  const email = pick('email');
  const teamSize = pick('team_size');
  const industry = pick('industry');
  const createdAt = pick('created_at');

  if (!id || !businessName || !email) return null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;

  return {
    id,
    business_name: businessName,
    email,
    team_size: teamSize || 'Not specified',
    industry: industry || 'Not specified',
    created_at: createdAt || new Date().toISOString(),
  };
}

/** Renders the owner-facing notification email. */
function ownerEmail(lead: LeadRecord): { subject: string; html: string; text: string } {
  const submitted = new Date(lead.created_at);
  const submittedLabel = Number.isNaN(submitted.getTime())
    ? escapeText(lead.created_at)
    : submitted.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  const subject = `New pilot lead: ${lead.business_name}`;

  const rows = [
    ['Business name', lead.business_name],
    ['Email', lead.email],
    ['Team size', lead.team_size],
    ['Industry', lead.industry],
    ['Submitted at', submittedLabel],
  ];

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#26241f;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d8;border-radius:14px;padding:28px;">
    <h1 style="margin:0 0 4px;font-size:20px;line-height:1.3;">New pilot lead</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#6b6558;">Someone requested pilot access.</p>
    <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
      ${rows
        .map(
          ([label, value]) => `<tr>
        <td style="padding:9px 12px 9px 0;border-bottom:1px solid #efece6;color:#6b6558;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:9px 0;border-bottom:1px solid #efece6;font-weight:600;">${escapeHtml(value)}</td>
      </tr>`,
        )
        .join('\n      ')}
    </table>
    <p style="margin:20px 0 0;font-size:13px;color:#6b6558;">Reply directly to this email to reach the lead.</p>
  </div>
</body></html>`;

  const text = [
    'New pilot lead',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `Reply to this email to reach the lead (${lead.email}).`,
  ].join('\n');

  return { subject, html, text };
}

/** Renders the auto-reply sent to the lead. */
function leadEmail(lead: LeadRecord): { subject: string; html: string; text: string } {
  const firstName = escapeText(lead.business_name).split(/\s+/)[0] || 'there';

  const subject = `We got your Shiftly pilot request — ${lead.business_name}`;

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#26241f;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d8;border-radius:14px;padding:28px;">
    <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">Thanks, ${escapeHtml(firstName)} — we got your request.</h1>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">We received your pilot request for <strong>${escapeHtml(lead.business_name)}</strong> and we're setting it up for you.</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;"><strong>We will contact you within 1 business day</strong> to set up your pilot store.</p>
    <p style="margin:0 0 10px;font-size:15px;line-height:1.6;">Your pilot includes a <strong>free store website</strong> as part of it:</p>
    <ul style="margin:0 0 18px;padding-left:20px;font-size:15px;line-height:1.7;">
      <li>A free, ready-to-use store website on your own domain</li>
      <li>Search-engine and AI-search setup so customers can find you</li>
      <li>Scheduling with photo-verified checklists for your team</li>
      <li>Nothing is published or changed without your approval</li>
    </ul>
    <p style="margin:0;font-size:14px;color:#6b6558;">If you have anything you'd like us to know before we reach out, just reply to this email.</p>
  </div>
</body></html>`;

  const text = [
    `Thanks, ${firstName} — we got your request.`,
    '',
    `We received your pilot request for ${lead.business_name} and we're setting it up for you.`,
    'We will contact you within 1 business day to set up your pilot store.',
    '',
    'Your pilot includes a free store website as part of it:',
    '- A free, ready-to-use store website on your own domain',
    '- Search-engine and AI-search setup so customers can find you',
    '- Scheduling with photo-verified checklists for your team',
    '- Nothing is published or changed without your approval',
    '',
    "If you have anything you'd like us to know before we reach out, just reply to this email.",
  ].join('\n');

  return { subject, html, text };
}

/** Sends one email through Resend. Returns the provider response. */
async function sendEmail(apiKey: string, payload: Record<string, unknown>) {
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Resend ${response.status}: ${text.slice(0, 500)}`);
  }
  return text ? (JSON.parse(text) as { id?: string }) : {};
}

export const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }

  const webhookSecret = Deno.env.get('NOTIFY_LEAD_WEBHOOK_SECRET');
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const notifyTo = Deno.env.get('NOTIFY_LEAD_TO_EMAIL');
  const replyTo = Deno.env.get('NOTIFY_LEAD_REPLY_TO_EMAIL');
  const fromEmail = Deno.env.get('NOTIFY_LEAD_FROM_EMAIL') || replyTo;

  // The confirmation switch is read up front because it decides which
  // secrets are actually needed.
  const sendConfirmation = (Deno.env.get('NOTIFY_LEAD_SEND_CONFIRMATION') ?? 'false')
    .trim()
    .toLowerCase() === 'true';

  const missing = [
    ['NOTIFY_LEAD_WEBHOOK_SECRET', webhookSecret],
    ['RESEND_API_KEY', resendApiKey],
    ['NOTIFY_LEAD_TO_EMAIL', notifyTo],
    ['NOTIFY_LEAD_FROM_EMAIL', fromEmail],
    // Only the lead's confirmation email needs the owner's address, so it
    // is required only when that phase will actually run.
    ...(sendConfirmation ? [['NOTIFY_LEAD_REPLY_TO_EMAIL', replyTo]] : []),
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    console.error('notify-lead: missing secrets:', missing.join(', '));
    return json({ error: 'function is not configured', missing }, 500);
  }

  // Authenticate the caller. The secret is compared in constant time so the
  // endpoint does not leak the secret through response timing.
  const provided = req.headers.get(SECRET_HEADER) ?? '';
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(webhookSecret as string);
  let secretOk = a.length === b.length;
  if (secretOk) {
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    secretOk = diff === 0;
  }
  if (!secretOk) {
    console.warn('notify-lead: rejected request with bad secret');
    return json({ error: 'unauthorized' }, 401);
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  const lead = parseLead(payload);
  if (!lead) {
    console.warn('notify-lead: rejected malformed webhook payload');
    return json({ error: 'invalid payload' }, 400);
  }

  // A honeypot submission is a bot: acknowledge but never email anyone.
  const rawRecord = (payload as Record<string, unknown>).record as Record<string, unknown> | undefined;
  if (typeof rawRecord?.honeypot === 'string' && rawRecord.honeypot.trim() !== '') {
    console.log('notify-lead: honeypot submission ignored', lead.id);
    return json({ ok: true, skipped: 'honeypot' });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') as string,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') as string,
  );

  // Skip if a previous attempt already succeeded.
  const { data: existing, error: readError } = await supabase
    .from('signups')
    .select('notified_at')
    .eq('id', lead.id)
    .maybeSingle();

  if (readError) {
    console.error('notify-lead: could not read signup row:', readError.message);
  } else if (existing?.notified_at) {
    console.log('notify-lead: already notified, skipping', lead.id);
    return json({ ok: true, skipped: 'already-notified' });
  }

  const owner = ownerEmail(lead);
  const reply = leadEmail(lead);

  // --- Phase 1: the owner notification ("通知我") -------------------------
  // This is the only email that decides `notified_at`. If it fails, the row
  // stays unnotified and stays retryable.
  let ownerResult: { id?: string };
  try {
    ownerResult = await sendEmail(resendApiKey as string, {
      from: fromEmail,
      to: [notifyTo],
      // Reply directly to the lead: hitting "reply" on the notification
      // must reach the prospective customer, not the notification inbox.
      reply_to: lead.email,
      subject: owner.subject,
      html: owner.html,
      text: owner.text,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('notify-lead: owner notification failed:', message);
    // notified_at stays NULL so the row remains retryable.
    return json({ error: 'owner notification failed', detail: message, id: lead.id }, 502);
  }

  // The owner knows about the lead from here on, independently of whether
  // the optional confirmation email goes out. Mark it now, before the
  // second phase, so a confirmation failure can never cause a duplicate
  // owner notification on a later retry.
  const { error: markError } = await supabase.rpc('mark_signup_notified', {
    p_id: lead.id,
  });
  if (markError) {
    console.error('notify-lead: mark_signup_notified failed:', markError.message);
    return json({ error: 'sent but could not mark notified', id: lead.id }, 500);
  }
  console.log('notify-lead: owner notified for lead', lead.id);

  // --- Phase 2: the lead's confirmation email (optional) -----------------
  // Off by default so that the pilot can run before the sending domain is
  // verified in Resend. When it is off, nothing is sent and `notified_at` is
  // unaffected. When it is on, a failure is reported but never un-marks the
  // row and never triggers a second owner notification.
  let leadEmailId: string | null = null;
  let confirmationError: string | null = null;

  if (!sendConfirmation) {
    console.log('notify-lead: confirmation email disabled, skipping phase 2');
  } else {
    try {
      const leadResult = await sendEmail(resendApiKey as string, {
        from: fromEmail,
        to: [lead.email],
        // The lead's replies come back to the owner.
        reply_to: replyTo,
        subject: reply.subject,
        html: reply.html,
        text: reply.text,
      });
      leadEmailId = (leadResult as { id?: string }).id ?? null;
      console.log('notify-lead: confirmation email sent for lead', lead.id);
    } catch (error) {
      confirmationError = error instanceof Error ? error.message : String(error);
      console.error('notify-lead: confirmation email failed:', confirmationError);
    }
  }

  return json({
    ok: confirmationError === null,
    id: lead.id,
    owner_email_id: (ownerResult as { id?: string }).id ?? null,
    confirmation_email_sent: leadEmailId !== null,
    confirmation_email_id: leadEmailId,
    confirmation_error: confirmationError,
  });
};

if (import.meta.main) {
  Deno.serve(handler);
}
