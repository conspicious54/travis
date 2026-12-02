import type { Handler, HandlerEvent } from '@netlify/functions';
import { randomBytes } from 'node:crypto';
import { connectBlobs, saveRecord, type IdeaRecord } from '../lib/ideagenerator-store';
import { QUESTION_KEYS, type QuestionKey } from '../../src/lib/ideagenerator';

/* ───── /.netlify/functions/ideagenerator-submit ─────────────────
   Receives the /ideagenerator product-idea questionnaire.

   1. Saves the submission to the Netlify Blobs store
      `ideagenerator-responses` (status "pending") so nothing is lost.
   2. Forwards the answers to IDEAGENERATOR_ZAPIER_WEBHOOK_URL when
      set (Zapier → Google Sheet / HubSpot / Slack).
   3. Starts ideagenerator-generate-background, which writes the
      three results tabs onto the record.
   Returns { id }; the page then shows /ideagenerator?r=<id>.

   Body (POST, application/json):
     { name, email, answers: { q1..q7 }, page_url?, utm_* ? }

   Env vars:
     IDEAGENERATOR_ZAPIER_WEBHOOK_URL   optional Zapier Catch Hook URL
     ANTHROPIC_API_KEY                  used by the background function
──────────────────────────────────────────────────────────────── */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
};

const MAX_ANSWER = 5000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

type Payload = {
  name?: string;
  email?: string;
  answers?: Partial<Record<QuestionKey, string>>;
  page_url?: string;
  website?: string; // honeypot
  [utm: string]: unknown;
};

const clean = (v: unknown, max = 500) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

export const handler: Handler = async (event: HandlerEvent) => {
  connectBlobs(event);
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });

  let body: Payload;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  // Bots fill the hidden field; pretend success and drop it.
  if (clean(body.website)) return json(200, { ok: true, id: '' });

  const name = clean(body.name, 200);
  const email = clean(body.email, 200).toLowerCase();
  if (!name) return json(400, { error: 'name_required' });
  if (!EMAIL_RE.test(email)) return json(400, { error: 'valid_email_required' });

  const answers = {} as Record<QuestionKey, string>;
  for (const k of QUESTION_KEYS) answers[k] = clean(body.answers?.[k], MAX_ANSWER);
  if (!QUESTION_KEYS.some((k) => answers[k])) return json(400, { error: 'answers_required' });

  const utm: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = clean(body[k]);
    if (v) utm[k] = v;
  }

  const record: IdeaRecord = {
    id: randomBytes(16).toString('hex'),
    submitted_at: new Date().toISOString(),
    name,
    email,
    answers,
    page_url: clean(body.page_url, 1000),
    utm,
    status: 'pending',
    results: null,
  };

  let stored = false;
  try {
    await saveRecord(record);
    stored = true;
  } catch (err) {
    console.warn('[ideagenerator-submit] blob store failed', err);
  }

  const zap = await forwardToZapier(record);

  if (!stored) {
    // Without a stored record there is nothing to generate or show.
    console.error('[ideagenerator-submit] UNSAVED SUBMISSION', JSON.stringify(record));
    return json(500, { error: 'save_failed', forwarded: zap.ok });
  }

  await startGeneration(event, record.id);
  return json(200, { ok: true, id: record.id, forwarded: zap.ok });
};

/** Kick off the background function. Netlify answers 202 at once. */
async function startGeneration(event: HandlerEvent, id: string) {
  const host = event.headers['x-forwarded-host'] || event.headers.host;
  const origin = host ? `https://${host}` : process.env.URL;
  try {
    const res = await fetch(`${origin}/.netlify/functions/ideagenerator-generate-background`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.status >= 300) console.warn(`[ideagenerator-submit] generate start ${res.status}`);
  } catch (err) {
    // The results page offers "Try again", which calls it directly.
    console.warn('[ideagenerator-submit] generate start failed', err);
  }
}

async function forwardToZapier(record: IdeaRecord): Promise<{ ok: boolean }> {
  const url = (process.env.IDEAGENERATOR_ZAPIER_WEBHOOK_URL || '').trim();
  if (!url) return { ok: false };
  const siteOrigin = process.env.URL || 'https://start.travismarziani.com';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: record.id,
        submitted_at: record.submitted_at,
        name: record.name,
        email: record.email,
        ...record.answers,
        results_url: `${siteOrigin}/ideagenerator?r=${record.id}`,
        page_url: record.page_url,
        ...record.utm,
      }),
    });
    if (!res.ok) console.warn(`[ideagenerator-submit] zapier ${res.status}`);
    return { ok: res.ok };
  } catch (err) {
    console.warn('[ideagenerator-submit] zapier fetch error', err);
    return { ok: false };
  }
}

function json(statusCode: number, body: unknown) {
  return { statusCode, headers: CORS, body: JSON.stringify(body) };
}
