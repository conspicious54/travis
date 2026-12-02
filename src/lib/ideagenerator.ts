/* ───── Idea Generator — shared definitions ──────────────────────
   Used by src/pages/IdeaGenerator.tsx (form + results tabs) and the
   netlify/functions/ideagenerator-* functions, so the questions,
   result shape and SmartScout prompt live in one place.
──────────────────────────────────────────────────────────────── */

export type QuestionKey = 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'q6' | 'q7';

export const QUESTIONS: { key: QuestionKey; title: string; prompt: string }[] = [
  {
    key: 'q1',
    title: 'What are 3–5 things you’re genuinely interested in or passionate about?',
    prompt:
      'Think beyond just hobbies. Consider activities, industries, topics, lifestyles, sports, personal interests, or things you naturally enjoy learning about.',
  },
  {
    key: 'q2',
    title: 'What do you spend your time or money on?',
    prompt:
      'Think about products you regularly purchase, activities you invest in, communities you’re involved with, or areas where you find yourself consistently spending time and money. What keeps bringing you back?',
  },
  {
    key: 'q3',
    title: 'What are some problems, frustrations, or inconveniences you’ve personally experienced?',
    prompt:
      'Consider things in your daily routine, hobbies, work, home, fitness, travel, or other areas of your life. Are there products you’ve purchased that didn’t quite meet your expectations? What would you change or improve?',
  },
  {
    key: 'q4',
    title: 'Are there particular industries, customer groups, or lifestyles that interest you?',
    prompt:
      'For example: health and wellness, beauty, fitness, pets, outdoor recreation, parenting, home organization, travel, personal care, hobbies, or specialized professional communities. What draws you to these areas?',
  },
  {
    key: 'q5',
    title: 'What do people typically come to you for advice, recommendations, or help with?',
    prompt:
      'Think about your knowledge, professional background, personal experiences, skills, or areas where you have more experience than the average person. Are there things you understand or notice that others might overlook?',
  },
  {
    key: 'q6',
    title:
      'If you could improve, simplify, or create something for a particular type of person, who would that person be and what would you help them with?',
    prompt:
      'Think about a customer you understand well. What challenges do they face? What products might make their lives easier, more enjoyable, or more convenient?',
  },
  {
    key: 'q7',
    title:
      'Imagine you could spend the next 12 months building a business around a product or category that genuinely interests you. What would you be excited to work on, and why?',
    prompt:
      'Don’t worry about whether the idea is realistic or profitable just yet. Focus on what would keep you motivated, curious, and engaged throughout the process. Don’t limit yourself to products that already exist or ideas you think would sell.',
  },
];

export const QUESTION_KEYS = QUESTIONS.map((q) => q.key);

/** The 15 lenses from the Niche Down Playbook. */
export const LENSES: { name: string; question: string; example: string }[] = [
  { name: 'Gender', question: 'Who is it for: men or women?', example: 'Electrolytes For Women' },
  { name: 'Age', question: 'Kids, teens, adults, or seniors?', example: 'Electrolytes For Kids' },
  { name: 'Affinity Group', question: 'What diet, hobby, or community are they part of?', example: 'Carnivore Electrolytes' },
  { name: 'Condition', question: 'What problem or diagnosis are they managing?', example: 'Electrolytes For POTS' },
  { name: 'Form Factor', question: 'What other shape or format could it come in?', example: 'Electrolyte Gummies' },
  { name: 'Life Stage', question: 'What season of life are they in?', example: 'Pregnancy Electrolytes' },
  { name: 'Activity or Sport', question: 'What are they doing when they need it?', example: 'Pickleball Electrolytes' },
  { name: 'Profession', question: 'What job puts them in this situation?', example: 'Electrolytes For Nurses' },
  { name: 'Occasion', question: 'When or where does the need show up?', example: 'Hangover Electrolytes' },
  { name: 'Time of Day', question: 'When in their day do they use it?', example: 'Morning Electrolytes' },
  { name: 'Ingredient or Formula', question: 'What do they want in it, or want left out?', example: 'Sugar-Free Electrolytes' },
  { name: 'Flavor or Sensory', question: 'How should it taste, smell, or feel?', example: 'Unflavored Electrolytes' },
  { name: 'Environment', question: 'Where are they when they need it?', example: 'High Altitude Electrolytes' },
  { name: 'Species or Breed', question: 'Could a different animal use it?', example: 'Electrolytes For Dogs' },
  { name: 'Values', question: 'What do they believe in beyond the product?', example: 'Organic Electrolytes' },
];

/* ───── generated results ─────────────────────────────────────── */

export interface IdeaDirection {
  name: string;
  why_it_fits: string;
  example_spaces: string[];
}

export interface NicheIdea {
  lens: string;
  idea: string;
  why: string;
}

export interface StackedIdea {
  lenses: string;
  idea: string;
}

export interface PlaybookProduct {
  generic_product: string;
  direction: string;
  niches: NicheIdea[];
  stacks: StackedIdea[];
}

export interface IdeaResults {
  summary: string;
  directions: IdeaDirection[];
  playbook: PlaybookProduct[];
  smartscout: { passions: string[]; seed_ideas: string[] };
}

/* ───── SmartScout MCP prompt (tab 3) ─────────────────────────── */

export const SMARTSCOUT_COURSE_URL =
  'https://passionproductcommunity.com/posts/product-research-challenge-day-4-ai-mcp';

export function buildSmartScoutPrompt(passions: string[], seedIdeas: string[]): string {
  const passionLine = passions.length ? passions.join(', ') : '[list 2-4 things you love or know deeply]';
  const seedLine = seedIdeas.length ? seedIdeas.join(', ') : 'none';
  return `I am an Amazon FBA seller looking for my first (or next) product. Use the SmartScout MCP connector to run keyword research for me. Do not guess any numbers; every search volume, opportunity score, and launch velocity must come from a SmartScout query.

MY PASSIONS AND INTERESTS: ${passionLine}

SEED PRODUCT IDEAS (optional): ${seedLine}

THE METHOD: riches in the niches. Start from the general market around each passion, then niche down to a single, specific product that one type of customer searches for. Think "electrolytes for pregnant women" not "electrolytes," or "golden doodle slicker brush" not "dog brush."

THE CRITERIA for every keyword you report:
- Search volume between 500 and 1,500 per month (show head terms above this for context, labeled as head terms)
- Opportunity score at least 1x the search volume (flag anything that clears 0.7x as "close")
- Launch velocity between 0 and 25
- Exclude brand names (if a term contains a brand like Furminator, LMNT, Cure, Olly, skip it and note that a brand owns that demand)
- Exclude misspellings and duplicate word orders
- Exclude medically regulated products, anything needing FDA clearance, and anything that cannot be sold on Amazon

HOW TO RUN IT:
1. For each passion, run a SmartScout keyword query for the general market terms so we see the size of the space and its head terms.
2. From those results, identify 2-3 niche angles per passion: a specific customer type, a specific use, a specific variant.
3. Run a second SmartScout query for each niche angle to pull the long-tail terms.
4. Keep only niche angles with at least 3 unbranded terms meeting the criteria, all describing the same single product.

REPORT BACK with 3-5 product ideas total. For each one give me:
- The product in one sentence (what it is, who it is for)
- A table of its qualifying keywords with search volume, opportunity score, the opportunity-to-volume ratio, and launch velocity
- The combined monthly search volume of the stack
- The head term above it (volume and launch velocity) so I can see the size of the broader market
- Any brand that already owns a branded term in this niche
- One line on the biggest risk you see

Rank the ideas by the number of qualifying terms that describe the same product, then by combined search volume. Be honest if a passion produced nothing that meets the criteria; a clean "no" is more useful than a forced idea.`;
}

/** Fallback when the AI step failed: use the student's own Q1 text. */
export function passionsFromQ1(q1: string): string[] {
  return q1
    .split(/[\n,;•]+|\s+and\s+/i)
    .map((s) => s.replace(/^[\s\-*\d.)]+/, '').trim())
    .filter((s) => s.length > 1 && s.length < 60)
    .slice(0, 4);
}

/* ───── browser: call the edge function and read the stream ───── */

export const RESULTS_STORAGE_KEY = 'ideagenerator_results_v1';

export interface SavedIdeaResults {
  first_name: string;
  q1: string;
  results: IdeaResults;
  created_at: string;
}

/** POSTs the answers to /api/ideagenerator, reads the passed-through
 *  Anthropic event stream, and returns the parsed results.
 *  onProgress gets the number of characters received so far. */
export async function generateIdeas(
  payload: { first_name: string; answers: Record<QuestionKey, string>; website: string },
  onProgress?: (chars: number) => void,
): Promise<IdeaResults> {
  const res = await fetch('/api/ideagenerator', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    let detail = `status_${res.status}`;
    try { detail = ((await res.json()) as { error?: string }).error || detail; } catch { /* no-op */ }
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let stopReason = '';

  const handleEvent = (raw: string) => {
    const data = raw
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .join('');
    if (!data) return;
    let ev: {
      type?: string;
      delta?: { type?: string; text?: string; stop_reason?: string };
      error?: { message?: string };
    };
    try { ev = JSON.parse(data); } catch { return; }
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
      text += ev.delta.text;
      onProgress?.(text.length);
    } else if (ev.type === 'message_delta' && ev.delta?.stop_reason) {
      stopReason = ev.delta.stop_reason;
    } else if (ev.type === 'error') {
      throw new Error(ev.error?.message || 'stream_error');
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      handleEvent(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) handleEvent(buffer);

  if (stopReason && stopReason !== 'end_turn') throw new Error(`stop_${stopReason}`);
  try {
    return JSON.parse(text) as IdeaResults;
  } catch {
    throw new Error('unreadable_results');
  }
}
