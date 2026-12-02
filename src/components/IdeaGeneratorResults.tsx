import React, { useCallback, useEffect, useRef, useState } from 'react';
import { trackEvent } from '../lib/posthog';
import {
  SMARTSCOUT_COURSE_URL,
  buildSmartScoutPrompt,
  passionsFromQ1,
  type IdeaResults,
  type IdeaResultsResponse,
} from '../lib/ideagenerator';

/* ───── /ideagenerator?r=<id> results ────────────────────────────
   Polls ideagenerator-get until the background function has written
   the results, then shows three tabs: broad directions, Niche Down
   Playbook ideas, and the filled-in SmartScout MCP prompt.
──────────────────────────────────────────────────────────────── */

const POLL_MS = 4000;
const GIVE_UP_MS = 5 * 60 * 1000;

type Tab = 'directions' | 'playbook' | 'smartscout';

const TABS: { key: Tab; label: string; short: string }[] = [
  { key: 'directions', label: 'Directions To Explore', short: 'Directions' },
  { key: 'playbook', label: 'Niche Down Ideas', short: 'Niche Down' },
  { key: 'smartscout', label: 'Your SmartScout Prompt', short: 'SmartScout' },
];

export function IdeaGeneratorResults({ id }: { id: string }) {
  const [data, setData] = useState<IdeaResultsResponse | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'slow' | 'missing'>('loading');
  const [tab, setTab] = useState<Tab>('directions');
  const startedRef = useRef(Date.now());

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/.netlify/functions/ideagenerator-get?id=${encodeURIComponent(id)}`);
      if (res.status === 404) return setPhase('missing');
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as IdeaResultsResponse;
      setData(body);
      if (body.status === 'ready' && body.results) {
        setPhase('ready');
        trackEvent('ideagenerator_results_viewed');
      } else if (body.status === 'error') {
        setPhase('error');
      } else if (Date.now() - startedRef.current > GIVE_UP_MS) {
        setPhase('slow');
      }
    } catch {
      if (Date.now() - startedRef.current > GIVE_UP_MS) setPhase('slow');
    }
  }, [id]);

  useEffect(() => {
    if (phase !== 'loading') return;
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [phase, poll]);

  async function retry() {
    trackEvent('ideagenerator_retry');
    startedRef.current = Date.now();
    setPhase('loading');
    try {
      await fetch('/.netlify/functions/ideagenerator-generate-background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
    } catch { /* polling will surface the outcome */ }
  }

  if (phase === 'missing') {
    return (
      <Centered emoji="🔎" title="We couldn’t find these results">
        The link may be incomplete. <a href="/ideagenerator" className="text-blue-600 font-semibold underline">Fill in the questionnaire</a> to get new ones.
      </Centered>
    );
  }

  if (phase === 'loading' || phase === 'slow') {
    return (
      <Centered
        emoji={phase === 'slow' ? '⏳' : undefined}
        spinner={phase === 'loading'}
        title={phase === 'slow' ? 'This is taking longer than usual' : `Reading your answers${data?.first_name ? `, ${data.first_name}` : ''}…`}
      >
        {phase === 'slow' ? (
          <>
            Bookmark this page and check back in a few minutes, or{' '}
            <button onClick={retry} className="text-blue-600 font-semibold underline">try again</button>.
          </>
        ) : (
          'We’re building your product directions, niche ideas and SmartScout prompt. This usually takes about a minute. Keep this page open.'
        )}
      </Centered>
    );
  }

  if (phase === 'error' || !data?.results) {
    return (
      <Centered emoji="⚠️" title="Something went wrong building your results">
        Your answers are saved.{' '}
        <button onClick={retry} className="text-blue-600 font-semibold underline">Try again</button>
      </Centered>
    );
  }

  const results = data.results;

  return (
    <div className="max-w-4xl mx-auto px-4 pb-20">
      <div className="text-center pt-12 pb-8">
        <h1 className="text-[2rem] sm:text-[2.5rem] md:text-[3rem] tracking-tight leading-tight text-gray-900">
          {data.first_name ? `${data.first_name}, here’s ` : 'Here’s '}
          <span className="font-bold">where to start</span>
        </h1>
        <p className="mt-5 text-lg text-gray-600 max-w-2xl mx-auto">{results.summary}</p>
      </div>

      {/* Tabs */}
      <div role="tablist" className="grid grid-cols-3 gap-1 sm:gap-2 bg-gray-100 p-1 sm:p-1.5 rounded-xl mb-8 sticky top-0 z-20 shadow-sm">
        {TABS.map((t, i) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              trackEvent('ideagenerator_tab', { tab: t.key });
            }}
            className={`px-2 py-2.5 sm:py-3 rounded-lg text-sm sm:text-base font-semibold transition-all ${
              tab === t.key ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <span className="text-blue-600 mr-1">{i + 1}.</span>
            <span className="hidden sm:inline">{t.label}</span>
            <span className="sm:hidden">{t.short}</span>
          </button>
        ))}
      </div>

      {tab === 'directions' && <DirectionsTab results={results} onNext={() => setTab('playbook')} />}
      {tab === 'playbook' && <PlaybookTab results={results} onNext={() => setTab('smartscout')} />}
      {tab === 'smartscout' && <SmartScoutTab results={results} q1={data.q1} />}
    </div>
  );
}

/* ───── tab 1 ──────────────────────────────────────────────────── */

function DirectionsTab({ results, onNext }: { results: IdeaResults; onNext: () => void }) {
  return (
    <div>
      <Intro>
        These are <strong>directions</strong>, not products yet. Pick the one or two that genuinely excite you. The next
        tab turns the strongest ones into specific product ideas.
      </Intro>
      <div className="space-y-4">
        {results.directions.map((d, i) => (
          <div key={i} className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm p-6">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0 w-9 h-9 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-sm">
                {i + 1}
              </div>
              <div className="min-w-0">
                <h3 className="text-xl font-bold text-gray-900">{d.name}</h3>
                <p className="mt-2 text-gray-700 leading-relaxed">{d.why_it_fits}</p>
                {d.example_spaces.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {d.example_spaces.map((s) => (
                      <span key={s} className="px-3 py-1 rounded-full bg-gray-100 text-gray-700 text-sm">{s}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      <NextButton onClick={onNext}>Next: niche them down</NextButton>
    </div>
  );
}

/* ───── tab 2 ──────────────────────────────────────────────────── */

function PlaybookTab({ results, onNext }: { results: IdeaResults; onNext: () => void }) {
  return (
    <div>
      <Intro>
        Niching down means taking something people already buy and building it for <strong>one specific person</strong>.
        Each idea below runs a generic product through one lens of the Niche Down Playbook. Stacking two lenses is often
        where the best first products live.
      </Intro>

      <div className="space-y-8">
        {results.playbook.map((p, i) => (
          <section key={i} className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm overflow-hidden">
            <div className="bg-gray-900 text-white px-6 py-4 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs font-bold uppercase tracking-widest text-orange-400">Generic</span>
              <span className="px-3 py-1 rounded-full bg-white/10 font-semibold">{p.generic_product}</span>
              <span className="text-orange-400 font-bold">↓</span>
              <span className="text-sm text-gray-400 ml-auto">{p.direction}</span>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-3">
              {p.niches.map((n, j) => (
                <div key={j} className="border-l-4 border-orange-500 bg-gray-50 rounded-r-lg px-4 py-3">
                  <div className="text-[0.7rem] font-bold uppercase tracking-widest text-orange-600">{n.lens}</div>
                  <div className="font-bold text-gray-900 mt-0.5">{n.idea}</div>
                  <div className="text-sm text-gray-600 mt-1">{n.why}</div>
                </div>
              ))}
            </div>

            {p.stacks.length > 0 && (
              <div className="px-6 pb-6">
                <div className="text-xs font-bold uppercase tracking-widest text-gray-500 mb-2">Stack two lenses</div>
                <div className="space-y-2">
                  {p.stacks.map((s, j) => (
                    <div key={j} className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-gray-500">{s.lenses}</span>
                      <span className="text-orange-500 font-bold">→</span>
                      <span className="px-3 py-1 rounded-full bg-orange-500 text-white text-sm font-semibold">{s.idea}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}
      </div>

      <div className="mt-8 border-l-4 border-orange-500 bg-orange-50 rounded-r-xl px-5 py-4">
        <div className="font-bold text-gray-900">Niche until the competition disappears. Stop before the searches do.</div>
        <p className="text-gray-700 mt-1 text-sm">
          None of these are checked for demand yet. That’s the next step: run the best ones through SmartScout for search
          volume, competition and feasibility.
        </p>
      </div>

      <NextButton onClick={onNext}>Next: check demand in SmartScout</NextButton>
    </div>
  );
}

/* ───── tab 3 ──────────────────────────────────────────────────── */

function SmartScoutTab({ results, q1 }: { results: IdeaResults; q1: string }) {
  const passions = results.smartscout?.passions?.length ? results.smartscout.passions : passionsFromQ1(q1);
  const seeds = results.smartscout?.seed_ideas ?? [];
  const [prompt, setPrompt] = useState(() => buildSmartScoutPrompt(passions, seeds));
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      trackEvent('ideagenerator_prompt_copied');
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the text is selectable */ }
  }

  const steps = [
    <>
      <strong>Set up the SmartScout MCP</strong> if you haven’t yet. Follow{' '}
      <a href={SMARTSCOUT_COURSE_URL} target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold underline">
        Product Research Challenge, Day 4: AI + MCP
      </a>
      .
    </>,
    <>
      <strong>Open a new chat in Claude</strong> with the SmartScout connector turned on.
    </>,
    <>
      <strong>Copy the prompt below and paste it in.</strong> We filled in your passions and seed ideas. Edit them here
      first if anything is off.
    </>,
    <>
      <strong>Bring back what it finds.</strong> Share the top ideas with your coach or in the community so we can
      pressure-test them with you.
    </>,
  ];

  return (
    <div>
      <Intro>
        Now check which ideas have real demand. This prompt has SmartScout pull the actual search volume, opportunity score
        and launch velocity, so nothing is guessed.
      </Intro>

      <ol className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm p-6 space-y-4 mb-6">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-4">
            <span className="flex-shrink-0 w-7 h-7 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center">
              {i + 1}
            </span>
            <span className="text-gray-700 leading-relaxed pt-0.5">{s}</span>
          </li>
        ))}
      </ol>

      <div className="bg-gray-900 rounded-2xl overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
          <span className="text-sm font-semibold text-gray-300">SmartScout MCP prompt</span>
          <button
            onClick={copy}
            className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-colors ${
              copied ? 'bg-green-500 text-white' : 'bg-white text-gray-900 hover:bg-gray-200'
            }`}
          >
            {copied ? 'Copied!' : 'Copy prompt'}
          </button>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          spellCheck={false}
          className="w-full h-[28rem] bg-transparent text-gray-100 font-mono text-[0.8rem] leading-relaxed p-5 resize-y focus:outline-none"
        />
      </div>
    </div>
  );
}

/* ───── bits ───────────────────────────────────────────────────── */

function Intro({ children }: { children: React.ReactNode }) {
  return <p className="text-gray-600 text-lg mb-6 leading-relaxed">{children}</p>;
}

function NextButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <div className="mt-10 text-center">
      <button
        onClick={() => {
          onClick();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        className="bg-blue-600 text-white font-bold text-lg px-8 py-3.5 rounded-xl hover:bg-blue-700 transition-all hover:-translate-y-0.5 hover:shadow-lg"
      >
        {children} →
      </button>
    </div>
  );
}

function Centered({
  title,
  children,
  emoji,
  spinner,
}: {
  title: string;
  children: React.ReactNode;
  emoji?: string;
  spinner?: boolean;
}) {
  return (
    <div className="max-w-xl mx-auto px-4 py-24 text-center">
      {spinner && <div className="mx-auto mb-8 w-12 h-12 rounded-full border-4 border-blue-100 border-t-blue-600 animate-spin" />}
      {emoji && <div className="text-5xl mb-6">{emoji}</div>}
      <h1 className="text-2xl md:text-3xl font-bold tracking-tight mb-4">{title}</h1>
      <p className="text-lg text-gray-600">{children}</p>
    </div>
  );
}
