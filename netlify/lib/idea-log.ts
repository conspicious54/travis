import { connectLambda, getStore } from '@netlify/blobs';
import type { IdeaResults } from '../../src/lib/ideagenerator';

/* ───── Idea Generator — idea log (Netlify Blobs) ────────────────
   Every finished /ideagenerator run is logged here so the team can
   pull the ideas later (Google Sheet via the CSV export, or the JSON
   export for automated SmartScout runs).

   Store `ideagenerator-ideas`, one blob per run, keyed
   `<ISO time>_<random>` so keys sort by date.
──────────────────────────────────────────────────────────────── */

export interface IdeaLogRecord {
  id: string;
  created_at: string;
  first_name: string;
  email: string;
  results: IdeaResults;
}

/** Lambda-style handlers must pass their event to Netlify Blobs
 *  before getStore() works. Call first thing in the handler. */
export function connectBlobs(event: { blobs?: string; headers: Record<string, string | undefined> }) {
  if (event.blobs) connectLambda(event as unknown as Parameters<typeof connectLambda>[0]);
}

export const ideaStore = () => getStore('ideagenerator-ideas');

const esc = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEADER = [
  'date', 'first_name', 'email', 'passions', 'direction', 'generic_product', 'type', 'lens', 'idea', 'why', 'run_id',
];

/** One row per niche idea and per stacked idea. */
export function recordToRows(r: IdeaLogRecord): string[][] {
  const date = r.created_at.slice(0, 10);
  const passions = (r.results.smartscout?.passions ?? []).join(', ');
  const rows: string[][] = [];
  for (const p of r.results.playbook ?? []) {
    for (const n of p.niches ?? []) {
      rows.push([date, r.first_name, r.email, passions, p.direction, p.generic_product, 'lens', n.lens, n.idea, n.why, r.id]);
    }
    for (const s of p.stacks ?? []) {
      rows.push([date, r.first_name, r.email, passions, p.direction, p.generic_product, 'stack', s.lenses, s.idea, '', r.id]);
    }
  }
  return rows;
}

export function toCsv(records: IdeaLogRecord[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const r of records) for (const row of recordToRows(r)) lines.push(row.map(esc).join(','));
  return lines.join('\n') + '\n';
}
