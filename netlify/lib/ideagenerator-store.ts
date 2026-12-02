import { getStore } from '@netlify/blobs';
import type { IdeaResults, IdeaStatus, QuestionKey } from '../../src/lib/ideagenerator';

/* ───── Idea Generator — Netlify Blobs store ─────────────────────
   One store, `ideagenerator-responses`, keyed by the submission id
   (32 hex chars, also the results-page URL token). Each record holds
   the answers plus the generated results once the background
   function finishes.
──────────────────────────────────────────────────────────────── */

export interface IdeaRecord {
  id: string;
  submitted_at: string;
  name: string;
  email: string;
  answers: Record<QuestionKey, string>;
  page_url: string;
  utm: Record<string, string>;
  status: IdeaStatus;
  results: IdeaResults | null;
  error?: string;
  generated_at?: string;
}

const store = () => getStore('ideagenerator-responses');

export async function getRecord(id: string): Promise<IdeaRecord | null> {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  return (await store().get(id, { type: 'json' })) as IdeaRecord | null;
}

export async function saveRecord(record: IdeaRecord): Promise<void> {
  await store().setJSON(record.id, record);
}
