import React, { useEffect, useMemo, useState } from 'react';
import { HeaderLight } from '../components/HeaderLight';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import { IdeaGeneratorResults } from '../components/IdeaGeneratorResults';
import { IdeaGeneratorLoading } from '../components/IdeaGeneratorLoading';
import { trackEvent } from '../lib/posthog';
import {
  QUESTIONS,
  RESULTS_STORAGE_KEY,
  generateIdeas,
  type QuestionKey,
  type SavedIdeaResults,
} from '../lib/ideagenerator';

/* ───── /ideagenerator ───────────────────────────────────────────
   "Before product research" questionnaire for students who feel
   stuck finding a product. Everything stays in the student's browser:
   answers autosave to localStorage, the edge function at
   /api/ideagenerator streams Claude's reply back without storing
   anything, and the finished results are kept in localStorage so a
   refresh or a return visit shows them again. Once results arrive the
   page also sends the name, email and generated ideas to
   ideagenerator-log, so the team has every idea in one place
   (see ideagenerator-export for the Google Sheet link).
──────────────────────────────────────────────────────────────── */

const EMPTY_ANSWERS: Record<QuestionKey, string> = {
  q1: '', q2: '', q3: '', q4: '', q5: '', q6: '', q7: '',
};
const DRAFT_KEY = 'ideagenerator_draft_v2';

type Draft = { firstName: string; email: string; answers: Record<QuestionKey, string> };

function loadJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Fire-and-forget: keepalive lets it finish even if they navigate away. */
function logIdeas(firstName: string, email: string, results: SavedIdeaResults['results']) {
  try {
    fetch('/.netlify/functions/ideagenerator-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ first_name: firstName, email: email.trim(), results }),
      keepalive: true,
    }).catch(() => { /* no-op */ });
  } catch { /* no-op */ }
}

function loadDraft(): Draft {
  const d = loadJSON<Partial<Draft>>(DRAFT_KEY);
  return { firstName: d?.firstName ?? '', email: d?.email ?? '', answers: { ...EMPTY_ANSWERS, ...(d?.answers ?? {}) } };
}

const inputClass =
  'w-full px-4 py-3 border-2 border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent';

export function IdeaGenerator() {
  const [saved, setSaved] = useState<SavedIdeaResults | null>(() => loadJSON(RESULTS_STORAGE_KEY));

  useEffect(() => {
    document.title = 'Product Idea Generator';
  }, []);

  function startOver() {
    try { localStorage.removeItem(RESULTS_STORAGE_KEY); } catch { /* no-op */ }
    setSaved(null);
    window.scrollTo({ top: 0 });
  }

  return (
    <>
      <div className="min-h-screen bg-gradient-to-b from-white to-gray-50 text-gray-900 relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern-light opacity-100 pointer-events-none"></div>
        <div className="absolute inset-0 bg-gradient-to-b from-blue-50/80 via-transparent to-transparent pointer-events-none"></div>
        <div className="relative">
          <HeaderLight />
          {saved ? (
            <IdeaGeneratorResults saved={saved} onStartOver={startOver} />
          ) : (
            <QuestionnaireForm onDone={setSaved} />
          )}
        </div>
      </div>
      <LegalDisclaimer />
    </>
  );
}

function QuestionnaireForm({ onDone }: { onDone: (s: SavedIdeaResults) => void }) {
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [honeypot, setHoneypot] = useState('');
  const [status, setStatus] = useState<'idle' | 'generating' | 'error'>('idle');
  const [chars, setChars] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    trackEvent('ideagenerator_viewed');
  }, []);

  // Autosave while typing.
  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* no-op */ }
  }, [draft]);

  const answeredCount = useMemo(
    () => QUESTIONS.filter((q) => draft.answers[q.key].trim()).length,
    [draft.answers],
  );
  const progress = Math.round((answeredCount / QUESTIONS.length) * 100);

  const setAnswer = (key: QuestionKey, value: string) =>
    setDraft((d) => ({ ...d, answers: { ...d.answers, [key]: value } }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (answeredCount === 0) {
      setError('Answer at least one question before submitting.');
      return;
    }
    setStatus('generating');
    setChars(0);
    window.scrollTo({ top: 0 });
    trackEvent('ideagenerator_submitted', { answered_count: answeredCount });

    const firstName = draft.firstName.trim().split(' ')[0] || '';
    try {
      const results = await generateIdeas(
        { first_name: firstName, answers: draft.answers, website: honeypot },
        setChars,
      );
      const saved: SavedIdeaResults = {
        first_name: firstName,
        q1: draft.answers.q1,
        results,
        created_at: new Date().toISOString(),
      };
      try {
        localStorage.setItem(RESULTS_STORAGE_KEY, JSON.stringify(saved));
        localStorage.removeItem(DRAFT_KEY);
      } catch { /* no-op */ }
      trackEvent('ideagenerator_results_viewed');
      logIdeas(firstName, draft.email, results);
      onDone(saved);
    } catch (err) {
      trackEvent('ideagenerator_submit_failed', { reason: String(err) });
      setStatus('error');
      setError('Something went wrong building your results. Your answers are still here, so please try again.');
    }
  }

  if (status === 'generating') {
    return (
      <IdeaGeneratorLoading
        firstName={draft.firstName.trim().split(' ')[0] || ''}
        q1={draft.answers.q1}
        chars={chars}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl mx-auto px-4 pb-20">
      <div className="text-center pt-12 pb-10">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border-2 border-orange-500 text-orange-600 text-xs font-bold uppercase tracking-widest mb-6">
          <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
          Accelerator student tool
        </div>
        <h1 className="text-[2rem] sm:text-[2.5rem] md:text-[3rem] tracking-tight leading-tight text-gray-900">
          Before Product Research, <span className="font-bold">Let’s Learn About You</span>
        </h1>
        <div className="mt-6 text-lg text-gray-600 space-y-4 text-left sm:text-center">
          <p>
            The best product opportunities can sometimes come from things you’re already interested in, problems
            you’ve experienced, or markets and communities you naturally gravitate toward.
          </p>
          <p>
            There are no right or wrong answers. The more detail you provide, the better we can identify potential
            product directions that align with your interests, experiences, and goals.
          </p>
        </div>
      </div>

      {/* Progress */}
      <div className="sticky top-0 z-20 bg-white/90 backdrop-blur-sm border border-gray-200 rounded-xl px-4 py-3 mb-8 shadow-sm">
        <div className="flex items-center justify-between text-sm font-semibold text-gray-700 mb-2">
          <span>{answeredCount} of {QUESTIONS.length} answered</span>
          <span className="text-gray-400 font-normal">Autosaved as you type</span>
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Who */}
      <div className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm p-6 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ig-name" className="block text-sm font-semibold text-gray-700 mb-1">First name</label>
            <input
              id="ig-name"
              type="text"
              required
              autoComplete="given-name"
              value={draft.firstName}
              onChange={(e) => setDraft((d) => ({ ...d, firstName: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="ig-email" className="block text-sm font-semibold text-gray-700 mb-1">Accelerator email</label>
            <input
              id="ig-email"
              type="email"
              required
              autoComplete="email"
              value={draft.email}
              onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
              className={inputClass}
            />
          </div>
        </div>
        <p className="mt-3 text-sm text-gray-500">
          Use the email on your Accelerator account. Your coaches see the ideas this generates so they can help you
          pick a direction.
        </p>
        {/* Honeypot: hidden from people, filled by bots */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="hidden"
          aria-hidden="true"
        />
      </div>

      {/* Questions */}
      <div className="space-y-6">
        {QUESTIONS.map((q, i) => (
          <div key={q.key} className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
              <div
                className={`flex-shrink-0 w-9 h-9 rounded-full font-bold flex items-center justify-center text-sm transition-colors ${
                  draft.answers[q.key].trim() ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
                }`}
              >
                {i + 1}
              </div>
              <div className="flex-1 min-w-0">
                <label htmlFor={`ig-${q.key}`} className="block text-lg font-bold text-gray-900 leading-snug">
                  {q.title}
                </label>
                <p className="mt-2 text-gray-600 text-[0.95rem] leading-relaxed">{q.prompt}</p>
                <textarea
                  id={`ig-${q.key}`}
                  rows={5}
                  maxLength={5000}
                  value={draft.answers[q.key]}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  className={`${inputClass} mt-4 resize-y leading-relaxed`}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-8 text-center text-gray-600 italic">
        We’re looking for the intersection of what interests you, what you understand, and what could solve a
        meaningful problem for a customer.
      </p>

      {error && (
        <div className="mt-6 bg-red-50 border-2 border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm font-medium">
          {error}
        </div>
      )}

      <div className="mt-8 text-center">
        <button
          type="submit"
          className="bg-blue-600 text-white font-bold text-xl px-12 py-4 rounded-xl hover:bg-blue-700 transition-all hover:-translate-y-0.5 hover:shadow-lg"
        >
          Show My Product Directions
        </button>
      </div>
    </form>
  );
}
