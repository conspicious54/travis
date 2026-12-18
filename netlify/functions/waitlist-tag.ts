import type { Handler, HandlerEvent } from '@netlify/functions';

/* ───── /.netlify/functions/waitlist-tag ──────────────────────────
   POST { email, first_name? }
   → Adds the ActiveCampaign tag "Waitlist :: Spot Offered" to the
     contact (creating the contact if ActiveCampaign doesn't have it
     yet). That tag starts the "PPF Waitlist: Spot Opened" email
     automation.

   Called by /router and /dq when a visitor answers "Yes, I have
   $500" and is sent to the $497 waitlist page.

   Always returns HTTP 200 so a write hiccup never blocks the
   redirect. Errors land in the function log.

   Env: ACTIVECAMPAIGN_URL (https://ACCOUNT.api-us1.com) and
   ACTIVECAMPAIGN_KEY. Without them the function does nothing.
   WAITLIST_TAG_ID overrides the tag id (default 61).
──────────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
};

const reply = (body: Record<string, unknown>) => ({
  statusCode: 200,
  headers: CORS,
  body: JSON.stringify(body),
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return reply({ ok: false, reason: 'method' });

  const base = (process.env.ACTIVECAMPAIGN_URL || '').replace(/\/+$/, '');
  const key = process.env.ACTIVECAMPAIGN_KEY || '';
  const tagId = process.env.WAITLIST_TAG_ID || '61';
  if (!base || !key) {
    console.warn('[waitlist-tag] ActiveCampaign env vars not set; skipping');
    return reply({ ok: false, reason: 'not_configured' });
  }

  let body: { email?: string; first_name?: string } = {};
  try { body = JSON.parse(event.body || '{}'); } catch { /* ignore */ }
  const email = String(body.email || '').trim().toLowerCase();
  const firstName = String(body.first_name || '').trim().slice(0, 80);
  if (!EMAIL_RE.test(email) || email.length > 200) return reply({ ok: false, reason: 'bad_email' });

  const ac = (path: string, payload: unknown) =>
    fetch(`${base}/api/3/${path}`, {
      method: 'POST',
      headers: { 'Api-Token': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

  try {
    // Create or update the contact; only send a first name when we have one,
    // so an existing name is never blanked.
    const contact: Record<string, string> = { email };
    if (firstName) contact.firstName = firstName;
    const sync = await ac('contact/sync', { contact });
    const synced = await sync.json().catch(() => ({}));
    const contactId = synced?.contact?.id;
    if (!sync.ok || !contactId) {
      console.error('[waitlist-tag] contact sync failed', sync.status);
      return reply({ ok: false, reason: 'sync_failed' });
    }

    const tag = await ac('contactTags', { contactTag: { contact: contactId, tag: tagId } });
    if (!tag.ok) {
      console.error('[waitlist-tag] tag add failed', tag.status);
      return reply({ ok: false, reason: 'tag_failed' });
    }
    console.log(`[waitlist-tag] tagged contact ${contactId}`);
    return reply({ ok: true });
  } catch (err) {
    console.error('[waitlist-tag] error', err);
    return reply({ ok: false, reason: 'error' });
  }
};
