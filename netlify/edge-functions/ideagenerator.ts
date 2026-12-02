import Anthropic from '@anthropic-ai/sdk';
import { LENSES, QUESTIONS } from '../../src/lib/ideagenerator.ts';

/* ───── POST /api/ideagenerator (Netlify Edge Function) ──────────
   Takes the /ideagenerator questionnaire answers and streams Claude's
   reply straight back to the browser. Nothing is stored: the page
   keeps the answers and results in the student's own localStorage.

   Why an edge function: Claude takes about a minute, and regular
   Netlify functions are cut off after 10 seconds. Edge functions can
   keep a streamed response open as long as data is flowing.

   The Anthropic SSE stream is passed through untouched (the SDK's
   .asResponse()), so this function does almost no CPU work; the page
   reads the text deltas and parses the JSON at the end.

   Body (POST, application/json):
     { first_name?, answers: { q1..q7 }, website? (honeypot) }

   Env vars:
     ANTHROPIC_API_KEY   required
──────────────────────────────────────────────────────────────── */

declare const Netlify: { env: { get(name: string): string | undefined } };

const MODEL = 'claude-opus-5-5';
const MAX_ANSWER = 5000;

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
  directions: { type: 'array', items: obj({ name: str, why_it_fits: str, example_spaces: strArr }) },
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

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  // Only our own page may call this (it spends API credit).
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(req.url).host) return json(403, { error: 'forbidden' });

  let body: { first_name?: unknown; answers?: Record<string, unknown>; website?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  if (clean(body.website, 200)) return json(400, { error: 'rejected' });

  const answers = QUESTIONS.map((q) => ({ q, a: clean(body.answers?.[q.key], MAX_ANSWER) }));
  if (!answers.some((x) => x.a)) return json(400, { error: 'answers_required' });
  const firstName = clean(body.first_name, 80);

  const apiKey = Netlify.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json(500, { error: 'anthropic_key_missing' });

  const answersText = answers
    .map(({ q, a }, i) => `${i + 1}. ${q.title}\n${a || '(no answer)'}`)
    .join('\n\n');

  try {
    const client = new Anthropic({ apiKey });
    const upstream = await client.beta.messages
      .create({
        model: MODEL,
        max_tokens: 16000,
        stream: true,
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
            content: `${firstName ? `Student's first name: ${firstName}\n\n` : ''}<answers>\n${answersText}\n</answers>`,
          },
        ],
      })
      .asResponse();

    return new Response(upstream.body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const detail = err instanceof Anthropic.APIError ? `anthropic_${err.status}: ${err.message}` : String(err);
    console.error('[ideagenerator] failed', detail);
    return json(502, { error: 'generation_failed', detail: detail.slice(0, 300) });
  }
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export const config = { path: '/api/ideagenerator' };
