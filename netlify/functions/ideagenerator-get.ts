import type { Handler, HandlerEvent } from '@netlify/functions';
import { connectBlobs, getRecord } from '../lib/ideagenerator-store';
import type { IdeaResultsResponse } from '../../src/lib/ideagenerator';

/* ───── /.netlify/functions/ideagenerator-get?id=<id> ────────────
   Polled by /ideagenerator?r=<id>. Returns status + generated
   results. Never returns the email or the full answers: the id is
   in a shareable URL.
──────────────────────────────────────────────────────────────── */

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

export const handler: Handler = async (event: HandlerEvent) => {
  connectBlobs(event);
  if (event.httpMethod !== 'GET') return { statusCode: 405, headers: HEADERS, body: '{}' };

  const record = await getRecord(event.queryStringParameters?.id || '');
  if (!record) return { statusCode: 404, headers: HEADERS, body: JSON.stringify({ error: 'not_found' }) };

  const body: IdeaResultsResponse = {
    status: record.status,
    first_name: record.name.split(' ')[0] || '',
    q1: record.answers.q1 || '',
    results: record.status === 'ready' ? record.results : null,
  };
  return { statusCode: 200, headers: HEADERS, body: JSON.stringify(body) };
};
