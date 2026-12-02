import type { Handler, HandlerEvent } from '@netlify/functions';
import { connectBlobs, ideaStore, toCsv, type IdeaLogRecord } from '../lib/idea-log';

/* ───── GET /.netlify/functions/ideagenerator-export ─────────────
   Private export of every logged /ideagenerator run.

     ?key=<IDEAGENERATOR_EXPORT_KEY>            CSV, one row per idea
     ?key=<IDEAGENERATOR_EXPORT_KEY>&format=json full records (for
                                                 scripts, e.g. SmartScout runs)
     &since=2026-12-01                           optional date filter

   Google Sheets: put this in cell A1 of an empty tab and it refreshes
   on its own (roughly hourly):
     =IMPORTDATA("https://start.travismarziani.com/.netlify/functions/ideagenerator-export?key=YOUR_KEY")

   Env vars:
     IDEAGENERATOR_EXPORT_KEY   required; without it the export is off
──────────────────────────────────────────────────────────────── */

const BATCH = 50;

export const handler: Handler = async (event: HandlerEvent) => {
  connectBlobs(event);
  const expected = (process.env.IDEAGENERATOR_EXPORT_KEY || '').trim();
  const q = event.queryStringParameters || {};
  if (!expected || q.key !== expected) {
    return { statusCode: 401, headers: { 'Content-Type': 'text/plain' }, body: 'unauthorized' };
  }

  const store = ideaStore();
  const { blobs } = await store.list();
  const since = (q.since || '').trim();
  const keys = blobs
    .map((b) => b.key)
    .filter((k) => !since || k >= since)
    .sort()
    .reverse(); // newest first

  const records: IdeaLogRecord[] = [];
  for (let i = 0; i < keys.length; i += BATCH) {
    const got = await Promise.all(
      keys.slice(i, i + BATCH).map((k) => store.get(k, { type: 'json' }) as Promise<IdeaLogRecord | null>),
    );
    for (const r of got) if (r) records.push(r);
  }

  if (q.format === 'json') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ count: records.length, records }),
    };
  }
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' },
    body: toCsv(records),
  };
};
