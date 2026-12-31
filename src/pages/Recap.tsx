import React, { useEffect, useMemo, useRef, useState } from 'react';
import { identifyUser, trackEvent, trackConversionApplication } from '../lib/posthog';
import { getCleanIdentity } from '../lib/urlParams';
import { persistUtmsFromUrl, syncContactUtms } from '../lib/syncUtm';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import { ASSET_PREFIX } from '../lib/freeLiveTraining';
import {
  RECAP_DATE, RECAP_FORM_ID, RECAP_TOPICS, RECAP_VIDEO_URL, toEmbedUrl, toSeconds,
} from '../lib/trainingRecap';

/* ───── /recap: watch the free live training, then book a call ────
   Step 1 is the recording. Step 2 is the short application, which
   scores the answers and forwards to the right booking calendar.
   The video link and the topics live in src/lib/trainingRecap.ts.
──────────────────────────────────────────────────────────────────── */

const HEAD: React.CSSProperties = { fontFamily: '"Montserrat", sans-serif' };
const ORANGE = '#F28000';

const FORM_STEPS = [
  'Answer a few questions so we know where you are.',
  'Pick a time that works for you.',
  'Talk with our team about your idea and what working with us looks like.',
];

export function Recap() {
  const bookRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const completedRef = useRef(false);
  const [startAt, setStartAt] = useState(0);
  const embedUrl = toEmbedUrl(RECAP_VIDEO_URL, startAt);

  useEffect(() => {
    document.title = 'Watch The Recap - Free Live Training';
    persistUtmsFromUrl();
    const id = getCleanIdentity(new URLSearchParams(window.location.search));
    if (id.email) {
      identifyUser(id.email, {
        first_name: id.firstname ?? undefined,
        last_name: id.lastname ?? undefined,
        phone: id.phone ?? undefined,
      });
      syncContactUtms(id.email, 'recap_view');
    }
    trackEvent('recap_page_viewed', { video_ready: !!RECAP_VIDEO_URL });

    // Reached only from our own links, so keep it out of search results.
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);

  useEffect(() => {
    if (document.getElementById('pp-typeform-embed-loader')) return;
    const s = document.createElement('script');
    s.id = 'pp-typeform-embed-loader';
    s.src = '//embed.typeform.com/next/embed.js';
    s.async = true;
    document.body.appendChild(s);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!(event.origin || '').includes('typeform.com') || !event.data) return;
      const d = event.data as string | Record<string, unknown>;
      const type = (typeof d === 'string' ? d : [d.type, d.eventType, d.eventName].filter((v) => typeof v === 'string').join(' ')).toLowerCase();
      if (!startedRef.current && type.includes('screen-changed')) {
        startedRef.current = true;
        trackEvent('recap_form_started', { form_id: RECAP_FORM_ID });
      }
      if (!completedRef.current && type.includes('submit')) {
        completedRef.current = true;
        const id = getCleanIdentity(new URLSearchParams(window.location.search));
        trackEvent('recap_form_completed', { form_id: RECAP_FORM_ID });
        trackConversionApplication({ form_id: RECAP_FORM_ID, email: id.email, first_name: id.firstname, last_name: id.lastname, phone: id.phone });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Typeform reads these raw, so only strip its own separators.
  const hiddenFields = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const id = getCleanIdentity(params);
    const pairs: Array<[string, string | null | undefined]> = [
      ['email', id.email], ['first_name', id.firstname], ['last_name', id.lastname],
      ['phone', id.phone], ['phone_number', id.phone],
      ['hubspot_page_name', 'Training recap'],
    ];
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => pairs.push([k, params.get(k)]));
    return pairs.filter(([, v]) => v).map(([k, v]) => `${k}=${String(v).replace(/[,=]/g, '')}`).join(',');
  }, []);

  const goToBooking = (where: string) => {
    trackEvent('recap_book_clicked', { where });
    bookRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const jumpTo = (at: string, title: string) => {
    trackEvent('recap_topic_clicked', { title });
    setStartAt(toSeconds(at));
    videoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const stepLabel = (n: number, text: string) => (
    <p className="font-black uppercase tracking-wide text-sm md:text-base mb-2" style={{ ...HEAD, color: ORANGE }}>
      Step {n} of 2: {text}
    </p>
  );

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#1a0f08', color: '#FFFFFF', fontFamily: '"Open Sans", "Helvetica Neue", Arial, sans-serif' }}>
      {/* ═══════════ STEP 1: WATCH ═══════════ */}
      <section
        className="px-4 pt-8 md:pt-10 pb-12 md:pb-16"
        style={{
          backgroundImage: `linear-gradient(rgba(35, 33, 33, 0.41) 0%, rgba(35, 33, 33, 0.41) 100%), url(${ASSET_PREFIX}/dark-bg.svg)`,
          backgroundSize: 'cover', backgroundPosition: 'center', backgroundRepeat: 'no-repeat',
        }}
      >
        <div className="w-full max-w-4xl mx-auto text-center">
          <img src={`${ASSET_PREFIX}/feature-icon.png`} alt="" className="w-12 h-12 md:w-14 md:h-14 object-contain mx-auto mb-4" />
          <h1 className="font-black tracking-tight leading-[1.1] mb-3" style={{ ...HEAD, fontSize: 'clamp(28px, 4.4vw, 50px)' }}>
            Watch The <span style={{ color: ORANGE }}>Free Training</span> Recap
          </h1>
          <p className="text-white/85 leading-snug mb-7 md:mb-8 text-base md:text-xl">
            <span className="block">The full live training with Travis on what's working on Amazon in 2027.</span>
            <span className="block">Recorded live on {RECAP_DATE}.</span>
          </p>

          {stepLabel(1, 'watch the recap')}
          <div
            ref={videoRef}
            className="relative w-full rounded-md overflow-hidden shadow-2xl shadow-black/60"
            style={{ aspectRatio: '16 / 9', border: `2px solid ${ORANGE}`, backgroundColor: '#0D0D0D' }}
          >
            {embedUrl ? (
              <iframe
                key={embedUrl}
                src={embedUrl}
                title="Free live training recap"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture"
                allowFullScreen
                className="absolute inset-0 w-full h-full border-0"
              />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
                <p className="font-black text-xl md:text-3xl mb-2" style={HEAD}>The recap is being uploaded</p>
                <p className="text-white/75 text-sm md:text-lg">It will play right here. Please check back soon.</p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => goToBooking('under_video')}
            className="mt-7 md:mt-8 inline-flex items-center justify-center gap-2 px-5 md:px-7 py-4 font-black rounded-md text-[15px] md:text-2xl uppercase tracking-wide shadow-md cursor-pointer"
            style={{ ...HEAD, backgroundColor: ORANGE, color: '#FFFFFF' }}
          >
            Book A Call With Our Team <span aria-hidden>»</span>
          </button>
          <p className="text-white/75 mt-3 text-sm md:text-base">Already know you want help? You don't have to finish the video first.</p>
        </div>
      </section>

      {/* ═══════════ WHAT WE COVERED ═══════════ */}
      <section className="px-5 py-12 md:py-16" style={{ backgroundColor: '#0D0D0D' }}>
        <div className="max-w-5xl mx-auto">
          <h2 className="text-center font-black tracking-tight mb-8 md:mb-10 text-2xl md:text-4xl" style={HEAD}>What's In It</h2>
          <div className="grid md:grid-cols-3 gap-5 md:gap-6">
            {RECAP_TOPICS.map((t) => (
              <div key={t.title} className="rounded-md p-6" style={{ backgroundColor: '#1a1a1a', border: '1px solid rgba(255,255,255,0.25)' }}>
                <h3 className="font-black text-lg md:text-xl mb-2" style={{ ...HEAD, color: ORANGE }}>{t.title}</h3>
                <p className="text-white/85 leading-relaxed">{t.body}</p>
                {t.at && embedUrl && (
                  <button type="button" onClick={() => jumpTo(t.at!, t.title)} className="mt-3 font-bold underline underline-offset-4 cursor-pointer">
                    Start at {t.at}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════ STEP 2: BOOK A CALL ═══════════ */}
      <section ref={bookRef} className="px-4 py-12 md:py-16" style={{ background: 'linear-gradient(180deg, #3A1F08 0%, #1F0F03 100%)' }}>
        <div className="max-w-3xl mx-auto">
          <div className="text-center">
            {stepLabel(2, 'book your call')}
            <h2 className="font-black tracking-tight leading-[1.12] mb-6 text-[26px] md:text-5xl" style={HEAD}>
              Want Our Team To Help You <span style={{ color: ORANGE }}>Launch In 2027?</span>
            </h2>
          </div>
          <ol className="space-y-3 mb-8 max-w-xl mx-auto">
            {FORM_STEPS.map((text, i) => (
              <li key={text} className="flex items-start gap-3 text-base md:text-lg leading-snug">
                <span className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center font-black text-sm" style={{ ...HEAD, backgroundColor: ORANGE }}>{i + 1}</span>
                <span className="pt-0.5">{text}</span>
              </li>
            ))}
          </ol>
          <div
            data-tf-widget={RECAP_FORM_ID}
            data-tf-hidden={hiddenFields}
            data-tf-auto-resize="440,960"
            style={{ minHeight: 440 }}
            className="bg-white rounded-md overflow-hidden shadow-2xl shadow-black/60"
          />
        </div>
      </section>

      <div style={{ backgroundColor: '#0A0A0A' }} className="pt-2">
        <LegalDisclaimer />
      </div>
    </div>
  );
}
