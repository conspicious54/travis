import { useEffect, useState } from 'react';
import { LENSES, passionsFromQ1 } from '../lib/ideagenerator';

/* ───── /ideagenerator loading screen ────────────────────────────
   Shown for the ~40 seconds Claude takes. Keeps people watching:
   a step checklist that ticks off, their own interests from Q1, a
   live demo of the Niche Down lenses splitting "electrolytes", and
   rotating one-liners. Progress blends elapsed time with how much
   of the reply has streamed in, and never claims 100% early.
──────────────────────────────────────────────────────────────── */

const EXPECTED_MS = 45_000;
const EXPECTED_CHARS = 10_000;

const STEPS: { at: number; label: string }[] = [
  { at: 0, label: 'Reading your answers' },
  { at: 12, label: 'Spotting the patterns in what you love' },
  { at: 28, label: 'Mapping directions that fit you' },
  { at: 45, label: 'Running ideas through the 15 lenses' },
  { at: 65, label: 'Stacking lenses for sharper niches' },
  { at: 85, label: 'Filling in your SmartScout prompt' },
];

const QUIPS = [
  'Niching until the competition disappears…',
  '…and stopping before the searches do.',
  'Skipping anything a giant brand already owns.',
  'Ruling out “electrolytes for left-handed pickleball players over 70.”',
  'Looking for the product you’d actually be excited to use yourself.',
  'Same product, different customer, whole new market.',
  'Checking every idea is something people already buy.',
  'Leaving the guesswork about demand for SmartScout.',
];

export function IdeaGeneratorLoading({
  firstName,
  q1,
  chars,
}: {
  firstName: string;
  q1: string;
  chars: number;
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - start), 250);
    return () => clearInterval(t);
  }, []);

  const timePct = Math.min(70, (elapsed / EXPECTED_MS) * 70);
  const charPct = chars > 0 ? 35 + (chars / EXPECTED_CHARS) * 62 : 0;
  const pct = Math.min(97, Math.max(timePct, charPct));
  const current = STEPS.reduce((acc, s, i) => (pct >= s.at ? i : acc), 0);

  const lens = LENSES[Math.floor(elapsed / 2400) % LENSES.length];
  const quip = QUIPS[Math.floor(elapsed / 4500) % QUIPS.length];
  const interests = passionsFromQ1(q1);
  const glow = Math.floor(elapsed / 900) % Math.max(1, interests.length);

  return (
    <div className="max-w-2xl mx-auto px-4 py-14">
      <style>{`
        @keyframes ig-pop { 0% { opacity: 0; transform: translateY(8px) scale(.96); } 100% { opacity: 1; transform: none; } }
        @keyframes ig-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .ig-pop { animation: ig-pop .45s cubic-bezier(.2,.8,.2,1) both; }
        .ig-shimmer { background-image: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,.55) 50%, rgba(255,255,255,0) 100%); background-size: 200% 100%; animation: ig-shimmer 1.6s linear infinite; }
      `}</style>

      <div className="text-center">
        <div className="text-5xl mb-4 inline-block animate-bounce">💡</div>
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">
          {firstName ? `Hang tight, ${firstName}` : 'Hang tight'}
        </h1>
        <p className="mt-3 text-gray-600 text-lg">
          We’re building your product directions. This takes about a minute, so keep this page open.
        </p>
      </div>

      {/* Progress */}
      <div className="mt-8 h-3 bg-gray-100 rounded-full overflow-hidden relative">
        <div
          className="h-full bg-gradient-to-r from-blue-500 to-orange-500 rounded-full transition-all duration-700 ease-out relative"
          style={{ width: `${pct}%` }}
        >
          <div className="absolute inset-0 ig-shimmer" />
        </div>
      </div>

      {/* Steps */}
      <ol className="mt-8 space-y-3">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li
              key={s.label}
              className={`flex items-center gap-3 transition-opacity duration-500 ${i > current ? 'opacity-35' : 'opacity-100'}`}
            >
              <span
                className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${
                  done ? 'bg-green-500 text-white' : active ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-500'
                }`}
              >
                {done ? '✓' : active ? <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" /> : i + 1}
              </span>
              <span className={`text-gray-800 ${active ? 'font-semibold' : ''}`}>{s.label}</span>
            </li>
          );
        })}
      </ol>

      {/* Their interests */}
      {interests.length > 0 && (
        <div className="mt-10 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">Working from your world</div>
          <div className="flex flex-wrap justify-center gap-2">
            {interests.map((t, i) => (
              <span
                key={t}
                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all duration-500 ${
                  i === glow ? 'bg-blue-600 text-white scale-110 shadow-md' : 'bg-gray-100 text-gray-700'
                }`}
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Lens demo */}
      <div className="mt-10 bg-gray-900 rounded-2xl px-6 py-6 text-center shadow-lg">
        <div className="text-xs font-bold uppercase tracking-widest text-orange-400 mb-4">While you wait: one idea, 15 ways</div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <span className="px-4 py-2 rounded-full bg-white/10 text-white font-semibold">electrolytes</span>
          <span className="text-orange-400 text-xl font-bold">→</span>
          <span key={lens.name} className="ig-pop px-4 py-2 rounded-full bg-orange-500 text-white font-bold">
            {lens.example}
          </span>
        </div>
        <div key={`${lens.name}-q`} className="ig-pop mt-4 text-sm text-gray-300">
          <span className="text-orange-400 font-semibold">{lens.name}:</span> {lens.question}
        </div>
      </div>

      {/* Quip */}
      <p key={quip} className="ig-pop mt-8 text-center text-gray-500 italic">{quip}</p>
    </div>
  );
}
