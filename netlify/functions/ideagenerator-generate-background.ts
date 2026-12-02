import type { Handler, HandlerEvent } from '@netlify/functions';
import Anthropic from '@anthropic-ai/sdk';
import { connectBlobs, getRecord, saveRecord } from '../lib/ideagenerator-store';
import { LENSES, QUESTIONS, type IdeaResults } from '../../src/lib/ideagenerator';

/* ───── /.netlify/functions/ideagenerator-generate-background ────
   Netlify background function (the "-background" suffix gives it up
   to 15 minutes and makes the caller get an instant 202). Called by
   ideagenerator-submit right after a submission is saved, and by the
   results page's "Try again" button after a failure.

   Reads the record, asks Claude for:
     1. broad product directions (deliberately not specific products)
     2. Niche Down Playbook ideas (15 lenses + stacks) for 3 generic
        products drawn from those directions
     3. the passions + seed ideas that fill the SmartScout MCP prompt
   and writes them back onto the record with status "ready" (or
   "error"). The page polls ideagenerator-get for the result.

   Only runs for records in "pending" or "error", so it can't be used
   to re-bill a finished record.

   Env vars:
     ANTHROPIC_API_KEY   required (same key launchroom-brainstorm uses)
──────────────────────────────────────────────────────────────── */

const MODEL = 'claude-opus-5-5';

const SYSTEM_PROMPT = `You are a product research coach at Passion Product, Travis Marziani's Amazon FBA program. A student who feels stuck on product research filled in a short questionnaire about their interests, spending, frustrations, expertise and ideal customer. Turn their answers into a starting point for research.

The philosophy: the best first products sit at the intersection of what the student is interested in, what they understand, and a real problem for a specific customer. Riches are in the niches: take something people already buy and build it for one specific person.

Produce three things.

1. DIRECTIONS (5 to 7). Broad markets or customer worlds the student could explore, such as "Home espresso and coffee rituals" or "Gear for backyard chicken keepers". Keep them at the level of a direction, never a single product. Each one must be grounded in something the student actually wrote: name it in why_it_fits, speaking to them as "you". example_spaces lists 2 to 4 product categories inside that direction (categories, not specific products). Order the directions from strongest fit to weakest.

2. NICHE DOWN PLAYBOOK. Pick the 3 strongest directions. For each, choose one generic product people already buy on Amazon in that space (a supplement, a tool, a brush, an organizer). Run that generic product through the 5 or 6 lenses below that fit it best and the student's life most closely, giving one niched idea per lens, phrased the way a shopper would search for it (for example "Electrolytes For Nurses"), with a one-line why. Prefer lenses that use what the student knows: their sport, their job, their pets, their life stage, their community. Then give 2 stacked ideas that combine two lenses. Apply the guardrail: niche until the competition disappears, stop before the searches do. Avoid ideas so narrow nobody would type them.

The 15 lenses:
${LENSES.map((l, i) => `${i + 1}. ${l.name}: ${l.question} (electrolytes become "${l.example}")`).join('\n')}

3. SMARTSCOUT INPUTS. passions: the student's 2 to 4 strongest passions or areas of deep knowledge as short phrases (2 to 5 words each, such as "trail running" or "home espresso"). seed_ideas: the 3 generic products from the playbook plus up to 2 product ideas the student named themselves, as short phrases.

summary: 2 or 3 sentences, speaking to the student as "you", on the pattern you see in their answers. Warm and specific, no hype.

Rules:
- Never suggest medically regulated products, anything needing FDA clearance, or anything that cannot be sold on Amazon (no medical devices, no drugs, no weapons).
- Never use brand names.
- Never mention search volumes, sales, revenue or profit numbers. Demand gets checked later in SmartScout.
- If an answer is thin or blank, work with what is there. Do not invent facts about the student.
- No em dashes.`;

const str = { type: 'string' };
const strArr = { type: 'array', items: str };
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const RESULTS_SCHEMA = obj({
  summary: str,
  directions: {
    type: 'array',
    items: obj({ name: str, why_it_fits: str, example_spaces: strArr }),
  },
  playbook: {
    type: 'array',
    items: obj({
      generic_product: str,
      direction: str,
      niches: { type: 'array', items: obj({ lens: str, idea: str, why: str }) },
      stacks: { type: 'array', items: obj({ lenses: str, idea: str }) },
    }),
  },
  smartscout: obj({ passions: strArr, seed_ideas: strArr }),
});

export const handler: Handler = async (event: HandlerEvent) => {
  connectBlobs(event);
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: '' };

  let id = '';
  try {
    id = String(JSON.parse(event.body || '{}').id || '');
  } catch { /* fall through */ }

  const record = await getRecord(id);
  if (!record) {
    console.warn('[ideagenerator-generate] no record for id', id);
    return { statusCode: 404, body: '' };
  }
  if (record.status === 'ready') return { statusCode: 200, body: '' };

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    await saveRecord({ ...record, status: 'error', error: 'anthropic_key_missing' });
    return { statusCode: 500, body: '' };
  }

  const answersText = QUESTIONS.map(
    (q, i) => `${i + 1}. ${q.title}\n${record.answers[q.key]?.trim() || '(no answer)'}`,
  ).join('\n\n');

  try {
    const client = new Anthropic({ apiKey });
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: RESULTS_SCHEMA },
      },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `Student's first name: ${record.name.split(' ')[0]}\n\n<answers>\n${answersText}\n</answers>`,
        },
      ],
    });
    const message = await stream.finalMessage();

    if (message.stop_reason !== 'end_turn') {
      throw new Error(`stop_reason_${message.stop_reason}`);
    }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const results = JSON.parse(text) as IdeaResults;

    await saveRecord({
      ...record,
      status: 'ready',
      results,
      error: undefined,
      generated_at: new Date().toISOString(),
    });
    return { statusCode: 200, body: '' };
  } catch (err) {
    const detail =
      err instanceof Anthropic.APIError ? `anthropic_${err.status}: ${err.message}` : String(err);
    console.error('[ideagenerator-generate] failed', id, detail);
    await saveRecord({ ...record, status: 'error', error: detail.slice(0, 500) });
    return { statusCode: 500, body: '' };
  }
};
