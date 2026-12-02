import type { Handler, HandlerEvent } from '@netlify/functions';
import { randomBytes } from 'node:crypto';
import { connectBlobs, ideaStore, type IdeaLogRecord } from '../lib/idea-log';
import type { IdeaResults } from '../../src/lib/ideagenerator';

/* ───── POST /.netlify/functions/ideagenerator-log ───────────────
   Called by /ideagenerator once a student's results have arrived.
   Saves who it was (first name + email) and the generated ideas to
   the `ideagenerator-ideas` blob store. Read them back with
   ideagenerator-export.

   Body: { first_name, email, results }
   Returns 204. Shape is checked and every string is capped, since
   the page is public.
──────────────────────────────────────────────────────────────── */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const s = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const arr = <T>(v: unknown, max: number, map: (x: Record<string, unknown>) => T): T[] =>
  Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object').map(map) : [];

function cleanResults(r: Record<string, unknown>): IdeaResults {
  const ss = (r.smartscout ?? {}) as Record<string, unknown>;
  const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map((x) => s(x, 120)).filter(Boolean) : []);
  return {
    summary: s(r.summary, 1000),
    directions: arr(r.directions, 10, (d) => ({
      name: s(d.name, 150),
      why_it_fits: s(d.why_it_fits, 600),
      example_spaces: strs(d.example_spaces, 6),
    })),
    playbook: arr(r.playbook, 5, (p) => ({
      generic_product: s(p.generic_product, 150),
      direction: s(p.direction, 150),
      niches: arr(p.niches, 10, (n) => ({ lens: s(n.lens, 60), idea: s(n.idea, 150), why: s(n.why, 400) })),
      stacks: arr(p.stacks, 5, (k) => ({ lenses: s(k.lenses, 120), idea: s(k.idea, 150) })),
    })),
    smartscout: { passions: strs(ss.passions, 6), seed_ideas: strs(ss.seed_ideas, 8) },
  };
}

export const handler: Handler = async (event: HandlerEvent) => {
  connectBlobs(event);
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };

  let body: { first_name?: unknown; email?: unknown; results?: unknown };
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, body: '' };
  }

  const email = s(body.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email) || !body.results || typeof body.results !== 'object') {
    return { statusCode: 400, body: '' };
  }
  const results = cleanResults(body.results as Record<string, unknown>);
  if (!results.playbook.length) return { statusCode: 400, body: '' };

  const created_at = new Date().toISOString();
  const record: IdeaLogRecord = {
    id: `${created_at}_${randomBytes(4).toString('hex')}`,
    created_at,
    first_name: s(body.first_name, 80),
    email,
    results,
  };

  try {
    await ideaStore().setJSON(record.id, record);
  } catch (err) {
    console.error('[ideagenerator-log] save failed', err, JSON.stringify(record));
    return { statusCode: 500, body: '' };
  }
  return { statusCode: 204, body: '' };
};
