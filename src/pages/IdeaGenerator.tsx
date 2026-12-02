import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HeaderLight } from '../components/HeaderLight';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import { IdeaGeneratorResults } from '../components/IdeaGeneratorResults';
import { trackEvent } from '../lib/posthog';
import { QUESTIONS, type QuestionKey } from '../lib/ideagenerator';

/* ───── /ideagenerator ───────────────────────────────────────────
   "Before product research" questionnaire for students who feel
   stuck finding a product. Seven open questions about interests,
   spending, frustrations and expertise. Answers autosave to
   localStorage (they are long, and people leave and come back) and
   submit to /.netlify/functions/ideagenerator-submit, which stores
   them in Netlify Blobs, forwards to Zapier when configured, and
   starts the AI step. The page then moves to /ideagenerator?r=<id>,
   which shows the three results tabs (IdeaGeneratorResults).
──────────────────────────────────────────────────────────────── */

const EMPTY_ANSWERS: Record<QuestionKey, string> = {
  q1: '', q2: '', q3: '', q4: '', q5: '', q6: '', q7: '',
};
const DRAFT_KEY = 'ideagenerator_draft_v1';
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

type Draft = { name: string; email: string; answers: Record<QuestionKey, string> };

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<Draft>;
      return {
        name: d.name ?? '',
        email: d.email ?? '',
        answers: { ...EMPTY_ANSWERS, ...(d.answers ?? {}) },
      };
    }
  } catch { /* no-op */ }
  return { name: '', email: '', answers: { ...EMPTY_ANSWERS } };
}

const inputClass =
  'w-full px-4 py-3 border-2 border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent';

export function IdeaGenerator() {
  const [params] = useSearchParams();
  const resultId = params.get('r');

  useEffect(() => {
    document.title = 'Product Idea Generator';
  }, []);

  return (
    <>
      <div className="min-h-screen bg-gradient-to-b from-white to-gray-50 text-gray-900 relative overflow-hidden">
        <div className="absolute inset-0 bg-grid-pattern-light opacity-100 pointer-events-none"></div>
        <div className="absolute inset-0 bg-gradient-to-b from-blue-50/80 via-transparent to-transparent pointer-events-none"></div>
        <div className="relative">
          <HeaderLight />
          {resultId ? <IdeaGeneratorResults id={resultId} /> : <QuestionnaireForm />}
        </div>
      </div>
      <LegalDisclaimer />
    </>
  );
}

function QuestionnaireForm() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [honeypot, setHoneypot] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'error'>('idle');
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
    setStatus('submitting');

    const params = new URLSearchParams(window.location.search);
    const utms: Record<string, string> = {};
    for (const k of UTM_KEYS) {
      const v = params.get(k);
      if (v) utms[k] = v;
    }

    try {
      const res = await fetch('/.netlify/functions/ideagenerator-submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name,
          email: draft.email,
          answers: draft.answers,
          page_url: window.location.href,
          website: honeypot,
          ...utms,
        }),
      });
      if (!res.ok) throw new Error(`status_${res.status}`);
      const { id } = (await res.json()) as { id?: string };
      if (!id) throw new Error('no_id');
      trackEvent('ideagenerator_submitted', { answered_count: answeredCount });
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* no-op */ }
      window.scrollTo({ top: 0 });
      navigate(`/ideagenerator?r=${id}`);
    } catch (err) {
      trackEvent('ideagenerator_submit_failed', { reason: String(err) });
      setStatus('error');
      setError('Something went wrong sending your answers. They’re saved on this device — please try again.');
    }
  }

  return (
            <form onSubmit={handleSubmit} className="max-w-3xl mx-auto px-4 pb-20">
              <div className="text-center pt-12 pb-10">
                <h1 className="text-[2rem] sm:text-[2.5rem] md:text-[3rem] tracking-tight leading-tight text-gray-900">
                  Before Product Research,{' '}
                  <span className="font-bold">Let’s Learn About You</span>
                </h1>
                <div className="mt-6 text-lg text-gray-600 space-y-4 text-left sm:text-center">
                  <p>
                    The best product opportunities can sometimes come from things you’re already interested in,
                    problems you’ve experienced, or markets and communities you naturally gravitate toward.
                  </p>
                  <p>
                    There are no right or wrong answers. The more detail you provide, the better we can identify
                    potential product directions that align with your interests, experiences, and goals.
                  </p>
                </div>
              </div>

              {/* Progress */}
              <div className="sticky top-0 z-20 bg-white/90 backdrop-blur-sm border border-gray-200 rounded-xl px-4 py-3 mb-8 shadow-sm">
                <div className="flex items-center justify-between text-sm font-semibold text-gray-700 mb-2">
                  <span>{answeredCount} of {QUESTIONS.length} answered</span>
                  <span className="text-gray-400 font-normal">Autosaved on this device</span>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }} />
                </div>
              </div>

              {/* Contact */}
              <div className="bg-white rounded-2xl border-2 border-gray-100 shadow-sm p-6 mb-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ig-name" className="block text-sm font-semibold text-gray-700 mb-1">Your name</label>
                  <input
                    id="ig-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ig-email" className="block text-sm font-semibold text-gray-700 mb-1">Email</label>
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
                We’re looking for the intersection of what interests you, what you understand, and what could
                solve a meaningful problem for a customer.
              </p>

              {error && (
                <div className="mt-6 bg-red-50 border-2 border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm font-medium">
                  {error}
                </div>
              )}

              <div className="mt-8 text-center">
                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="bg-blue-600 text-white font-bold text-xl px-12 py-4 rounded-xl hover:bg-blue-700 transition-all hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                >
                  {status === 'submitting' ? 'Sending…' : 'Submit My Answers'}
                </button>
              </div>
            </form>
  );
}
