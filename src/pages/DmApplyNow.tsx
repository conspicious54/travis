import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import { identifyUser, trackEvent, trackConversionApplication } from '../lib/posthog';
import { useTabUrgency } from '../lib/useTabUrgency';
import { getCleanIdentity, getMergedIdentity } from '../lib/urlParams';
import { persistUtmsFromUrl, readAttribution, syncContactUtms } from '../lib/syncUtm';
import { countryToRegion } from '../lib/detectCountry';
import { syncContactTimezone } from '../lib/syncTimezone';
import { ExitIntentPopup } from '../components/ExitIntentPopup';
import { LegalDisclaimer } from '../components/LegalDisclaimer';

/* ───── /dmapplynow - Typeform application page for IG DM traffic ─
   Clone of /applynow with a different Typeform ID. The DM Typeform
   routes qualified submits to /dmbookacall (setter) and /dmbook
   (closer) instead of the main /bookacall + /book pair, so the DM
   bundle calendars + coach pool stay separate from the main funnel.
─────────────────────────────────────────────────────────────────── */

const TYPEFORM_LIVE_ID = '01M4GPPZ5HGE10CAEK7WDCFMAN';
// Fixed frame tall enough to fit the LONGEST question in the
// assessment (multi-option questions on mobile wrap to 2-3 lines
// each) plus the OK button plus Typeform's bottom chrome. DO NOT
// clamp this against viewport height — on a short viewport the
// clamp evaluates to a short frame that crops the submit button
// and makes the form impossible to complete. Page scroll on short
// viewports is strictly better than a cropped CTA. Err tall.
const TYPEFORM_HEIGHT_PX = 960;

const GROUP_PHOTO_URL  = 'https://pub-674a5e7ceb48498e80824c18802d4a94.r2.dev/TravisGroup.jpg';
const TRAVIS_STAGE_URL = 'https://pub-674a5e7ceb48498e80824c18802d4a94.r2.dev/TravisStage.jpg';
const LOGOS_IMG_URL    = 'https://pub-674a5e7ceb48498e80824c18802d4a94.r2.dev/Logos%20black%20and%20white%203.jpg';

export function DmApplyNow() {
  const formRef = useRef<HTMLDivElement>(null);
  const typeformRef = useRef<HTMLDivElement>(null);
  const typeformStartedFiredRef = useRef(false);
  const typeformCompletedFiredRef = useRef(false);

  // Ensure ?region= is in the URL so the Typeform application form
  // (which reads region from the URL query directly) picks it up.
  // Fired once on first render, synchronously, so the rewrite happens
  // before Typeform's async embed script processes the page. If a
  // caller already set region, we leave it alone. If country_code is
  // missing, we leave the URL untouched — no region beats a wrong one.
  const regionEnsuredRef = useRef(false);
  if (typeof window !== 'undefined' && !regionEnsuredRef.current) {
    regionEnsuredRef.current = true;
    const params = new URLSearchParams(window.location.search);
    if (!params.get('region')) {
      const cc = params.get('country_code');
      if (cc) {
        const region = countryToRegion(cc);
        if (region) params.set('region', region);
        const q = params.toString();
        history.replaceState(
          null,
          '',
          `${window.location.pathname}${q ? '?' + q : ''}${window.location.hash}`,
        );
      }
    }
  }

  useTabUrgency('👋 Come back - finish your application!', 'dmapplynow');
  const [, setTypeformScreenCount] = useState(0);

  useEffect(() => {
    document.title = 'Apply Now - Passion Product 1-on-1 Amazon Strategy Call';
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
    persistUtmsFromUrl();
    const params = new URLSearchParams(window.location.search);
    const id = getCleanIdentity(params);
    if (id.email) {
      identifyUser(id.email, {
        first_name: id.firstname ?? undefined,
        last_name:  id.lastname  ?? undefined,
        phone:      id.phone     ?? undefined,
      });
      syncContactTimezone(id.email, 'dmapplynow_view');
      syncContactUtms(id.email, 'dmapplynow_view');
    }
    trackEvent('dmapplynow_page_viewed', { email_in_url: !!id.email });
  }, []);

  useEffect(() => {
    if (!TYPEFORM_LIVE_ID) return;
    if (document.getElementById('pp-typeform-embed-loader')) return;
    const s = document.createElement('script');
    s.id = 'pp-typeform-embed-loader';
    s.src = '//embed.typeform.com/next/embed.js';
    s.async = true;
    document.body.appendChild(s);
  }, []);

  useEffect(() => {
    if (!TYPEFORM_LIVE_ID) return;

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (!origin.includes('typeform.com')) return;

      const data = event.data;
      if (!data) return;

      let typeStr = '';
      if (typeof data === 'string') {
        typeStr = data.toLowerCase();
      } else if (typeof data === 'object') {
        const d = data as Record<string, unknown>;
        typeStr = [
          typeof d.type === 'string' ? d.type : '',
          typeof d.eventType === 'string' ? d.eventType : '',
          typeof d.eventName === 'string' ? d.eventName : '',
        ].join(' ').toLowerCase();
      }

      let preview = '';
      try {
        preview = typeof data === 'string' ? data.slice(0, 500) : JSON.stringify(data).slice(0, 500);
      } catch { /* no-op */ }
      trackEvent('typeform_postmessage_received', {
        booking_type: 'dmapplynow',
        origin,
        type_str: typeStr.slice(0, 120),
        preview,
      });

      if (
        !typeformStartedFiredRef.current &&
        (typeStr.includes('screen-changed') || typeStr.includes('screen_change'))
      ) {
        typeformStartedFiredRef.current = true;
        setTypeformScreenCount((c) => c + 1);
        trackEvent('dmapplynow_typeform_started', {
          form_id: TYPEFORM_LIVE_ID,
        });
      } else if (typeStr.includes('screen-changed') || typeStr.includes('screen_change')) {
        setTypeformScreenCount((c) => c + 1);
      }

      if (
        !typeformCompletedFiredRef.current &&
        (typeStr.includes('submit') || typeStr.includes('complete'))
      ) {
        typeformCompletedFiredRef.current = true;
        const urlParams = new URLSearchParams(window.location.search);
        const id = getCleanIdentity(urlParams);
        trackEvent('dmapplynow_typeform_completed', {
          form_id: TYPEFORM_LIVE_ID,
          email_in_url: !!id.email,
          firstname_in_url: !!id.firstname,
        });
        trackConversionApplication({
          form_id: TYPEFORM_LIVE_ID,
          email: id.email,
          first_name: id.firstname,
          last_name: id.lastname,
          phone: id.phone,
        });
        if (id.email) {
          syncContactTimezone(id.email, 'dmapplynow_submit');
          syncContactUtms(id.email, 'dmapplynow_submit');
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  /* Mobile: when the visitor first engages with the Typeform, scroll so
     the form is vertically centered in the visible viewport. The form
     lives in a cross-origin iframe, so "engaged" = either
       - a tap moves focus into the iframe (window blur with the iframe
         as document.activeElement), or
       - Typeform reports a screen change (fallback).
     We center the IFRAME, not the 960px container: Typeform sizes the
     iframe to its content (~300px welcome screen, ~600px questions) and
     it sits at the top of the container. Leaving the welcome screen
     resizes it, so after engagement we wait for Typeform's
     form-height-changed message (or 600ms, whichever is first) and then
     scroll once. If the form is taller than the visible viewport (e.g.
     keyboard open) we align its top instead so the question isn't cut
     off. Once per page view, phones only (< md breakpoint). */
  useEffect(() => {
    if (!TYPEFORM_LIVE_ID) return;
    let engaged = false;
    let scrolled = false;
    let trigger: 'tap' | 'screen_change' = 'tap';
    let timer: number | undefined;
    const isMobile = () => window.matchMedia('(max-width: 767px)').matches;

    const centerNow = () => {
      if (scrolled) return;
      scrolled = true;
      const container = typeformRef.current;
      if (!container) return;
      const el = container.querySelector('iframe') ?? container;
      const rect = el.getBoundingClientRect();
      const viewH = window.visualViewport?.height ?? window.innerHeight;
      const target = rect.height > viewH - 24
        ? window.scrollY + rect.top - 12
        : window.scrollY + rect.top + rect.height / 2 - viewH / 2;
      const top = Math.max(0, Math.round(target));
      if (Math.abs(top - window.scrollY) < 24) return; // already in place
      window.scrollTo({ top, behavior: 'smooth' });
      trackEvent('dmapplynow_typeform_autocentered', { trigger });
    };

    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(centerNow, ms);
    };

    const engage = (t: 'tap' | 'screen_change') => {
      if (engaged || !isMobile() || !typeformRef.current) return;
      engaged = true;
      trigger = t;
      schedule(600); // fallback if no resize message arrives
    };

    const onBlur = () => {
      // activeElement updates after blur fires; check on the next tick.
      window.setTimeout(() => {
        const active = document.activeElement;
        if (active instanceof HTMLIFrameElement && typeformRef.current?.contains(active)) {
          engage('tap');
        }
      }, 0);
    };

    const onMessage = (event: MessageEvent) => {
      if (!(event.origin || '').includes('typeform.com')) return;
      const d = event.data;
      let typeStr = '';
      if (typeof d === 'string') typeStr = d;
      else if (d && typeof d === 'object') {
        const o = d as Record<string, unknown>;
        typeStr = [o.type, o.eventType, o.eventName].filter((v) => typeof v === 'string').join(' ');
      }
      typeStr = typeStr.toLowerCase();
      if (typeStr.includes('screen-changed') || typeStr.includes('screen_change')) engage('screen_change');
      // Iframe just resized after engagement: center against the new size.
      if (engaged && !scrolled && typeStr.includes('height-changed')) schedule(120);
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('message', onMessage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const scrollToForm = () => {
    trackEvent('dmapplynow_cta_clicked');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const firstname = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const raw = (getMergedIdentity(params).firstname || '').trim();
    if (!raw) return '';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, []);

  const hiddenFields = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const incoming = new URLSearchParams(window.location.search);
    const parts: string[] = [];
    // Identity via getCleanIdentity so both naming conventions
    // (firstname + first_name) resolve. Then write BOTH to the
    // Typeform hidden string — Typeform admin can have either
    // declared as a hidden field and will pick up whichever matches.
    //
    // IMPORTANT: do NOT URL-encode values. Typeform's data-tf-hidden
    // attribute does NOT URL-decode — encoding would land `info%40`
    // in the Typeform email field instead of `info@`, breaking the
    // autofill. Only strip commas/equals (parser separators).
    const safe = (v: string) => v.replace(/[,=]/g, '');
    const id = getCleanIdentity(incoming);
    if (id.email)     parts.push(`email=${safe(id.email)}`);
    if (id.firstname) {
      parts.push(`firstname=${safe(id.firstname)}`);
      parts.push(`first_name=${safe(id.firstname)}`);
    }
    if (id.lastname) {
      parts.push(`lastname=${safe(id.lastname)}`);
      parts.push(`last_name=${safe(id.lastname)}`);
    }
    if (id.phone)     parts.push(`phone=${safe(id.phone)}`);
    const attribution = readAttribution();
    for (const [k, v] of Object.entries(attribution)) {
      if (v) parts.push(`${k}=${safe(String(v))}`);
    }
    return parts.join(',');
  }, []);

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="bg-white border-b border-gray-100">
        <div className="max-w-3xl mx-auto px-5 py-4 flex items-center justify-center">
          <img
            src="https://pub-674a5e7ceb48498e80824c18802d4a94.r2.dev/Passion%20Product%20Formula%20-%20ICON.png"
            alt="Passion Product Formula"
            className="w-10 h-10 rounded-lg object-contain"
            loading="eager"
          />
        </div>
      </header>

      <div className="bg-green-500 text-white">
        <div className="max-w-4xl mx-auto px-5 py-3 text-center">
          <p className="text-base md:text-xl font-bold tracking-tight">
            Step 1 Of 2: Apply Now For Your 1-On-1 Amazon Strategy Call
          </p>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-5 pt-4 pb-14">
        <p className="text-center text-base md:text-lg italic text-gray-700 mb-7">
          {firstname
            ? `${firstname}, complete this quick application to see how we can support your goals`
            : 'Complete This Quick Application to See How We Can Support Your Goals'}
        </p>

        <div ref={formRef} className="max-w-3xl mx-auto">
          <div className="text-center mb-3">
            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
              The Passion Product Strategy Session
            </h2>
            <p className="text-gray-600 text-sm md:text-base mt-1">
              Take This Self Assessment To See If You're A Fit
            </p>
          </div>

          {TYPEFORM_LIVE_ID ? (
            <div
              ref={typeformRef}
              data-tf-live={TYPEFORM_LIVE_ID}
              data-tf-hidden={hiddenFields}
              style={{ height: `${TYPEFORM_HEIGHT_PX}px` }}
              className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
            />
          ) : (
            <div
              style={{ height: `${TYPEFORM_HEIGHT_PX}px` }}
              className="bg-gray-50 rounded-xl border border-dashed border-gray-300 flex items-center justify-center text-center px-6"
            >
              <div className="max-w-sm">
                <div className="text-sm font-bold text-gray-700 mb-1">Typeform embed slot</div>
                <p className="text-xs text-gray-500">
                  Drop the Typeform live form id into{' '}
                  <code className="px-1 py-0.5 rounded bg-gray-200 text-gray-700">TYPEFORM_LIVE_ID</code>{' '}
                  at the top of <code className="px-1 py-0.5 rounded bg-gray-200 text-gray-700">DmApplyNow.tsx</code> and the assessment renders here.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-center gap-1.5 text-xs md:text-sm text-gray-500 mt-3">
            <Clock className="w-3.5 h-3.5" />
            Takes 1 minute 30 seconds
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 md:gap-3 mt-4">
            <div className="inline-flex items-center gap-1.5 bg-green-50 border border-green-200 text-green-700 px-2.5 py-1 rounded-full text-[11px] md:text-xs font-semibold">
              <CheckCircle2 className="w-3 h-3" />
              Avg completion: 1m 42s
            </div>
            <div className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-700 px-2.5 py-1 rounded-full text-[11px] md:text-xs font-semibold">
              <ShieldCheck className="w-3 h-3" />
              Your info stays private
            </div>
          </div>
        </div>

        <div className="text-center mt-12 mb-8">
          <h3 className="text-xl md:text-2xl font-bold text-slate-900 mb-4">As seen on...</h3>
          <img
            src={LOGOS_IMG_URL}
            alt="Featured on Helium 10, Jungle Scout, Amazon Ads, Prosper Show, HuffPost, Forbes, Medium"
            loading="lazy"
            className="max-w-full md:max-w-3xl mx-auto h-auto opacity-90"
          />
        </div>

        <div className="flex justify-center mt-6 mb-14">
          <button
            type="button"
            onClick={scrollToForm}
            className="inline-flex bg-green-500 hover:bg-green-600 text-white text-lg md:text-xl font-black tracking-tight px-12 md:px-16 py-4 md:py-5 rounded-lg shadow-md shadow-green-500/25 transition-all hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 items-center"
          >
            Click to Apply
          </button>
        </div>

        <section className="grid md:grid-cols-2 gap-7 md:gap-10 items-start mb-14">
          <div>
            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight text-center md:text-left mb-5">
              Who is Travis Marziani?
            </h2>
            <div className="space-y-4 text-gray-700 text-sm md:text-base leading-relaxed">
              <p>
                It's no secret, the online world is overflowing with promises, and it's easy to feel skeptical. I'm not here
                to convince you with empty words or push something that isn't right for you. My intention is simple: if what
                I do can genuinely help, I'll show you how.
              </p>
              <p>
                For years, I lived the "expected" life: earn a degree, find a stable job, work hard, and wait for
                promotions. On paper, it was "safe". In reality, I was trading my time and energy to build someone else's
                vision, week after week, year after year.
              </p>
              <p>
                One day, I decided that wasn't enough. 10 years ago I quit my job and created something that gave me the
                freedom to work on my own terms. Selling on Amazon opened the door to that lifestyle, the ability to choose
                when and where I work, while building something that's truly mine.
              </p>
              <p>
                Now, I help others do the same. If you've ever felt you were meant for more than just clocking in and out,
                we might be able to create that "more" together.
              </p>
            </div>
          </div>
          <div className="md:pt-2">
            <img
              src={GROUP_PHOTO_URL}
              alt="Travis with the Passion Product team and students"
              loading="lazy"
              className="w-full rounded-xl shadow-md border border-gray-100 object-cover"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
          </div>
        </section>

        <section className="grid md:grid-cols-2 gap-7 md:gap-10 items-start mb-12">
          <div className="md:pt-2 md:order-1 order-2">
            <img
              src={TRAVIS_STAGE_URL}
              alt="Travis speaking at Passion Product Live"
              loading="lazy"
              className="w-full rounded-xl shadow-md border border-gray-100 object-cover"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
          </div>
          <div className="md:order-2 order-1">
            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight text-center md:text-left mb-5">
              A note from Travis
            </h2>
            <div className="space-y-4 text-gray-700 text-sm md:text-base leading-relaxed">
              <p>
                Hey there! So here's the deal, whatever path you're thinking about taking, you've gotta go all in.
                Half-hearted efforts? They're basically guaranteed to flop. You need that fire in your belly, that thing
                that makes you jump out of bed even when your alarm clock becomes your worst enemy.
              </p>
              <p>
                The real magic happens when you find your "why" - that driving force that keeps you moving forward when
                everything feels impossible. That's your secret weapon right there.
              </p>
              <p>
                Look, you can spend forever analyzing every little detail, or you can start taking action and actually see
                results. Some people get stuck in research mode while others are out there making things happen. The choice
                is totally yours.
              </p>
              <p>
                So what's it gonna be? Are you going to keep spinning your wheels, endlessly planning and overthinking? Or
                are you ready to roll up your sleeves and actually start making moves? The opportunities are right there -
                someone's going to grab them.
              </p>
              <p className="font-semibold text-slate-900">-Travis</p>
            </div>
          </div>
        </section>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={scrollToForm}
            className="inline-flex bg-green-500 hover:bg-green-600 text-white text-lg md:text-xl font-black tracking-tight px-12 md:px-16 py-4 md:py-5 rounded-lg shadow-md shadow-green-500/25 transition-all hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 items-center"
          >
            Click to Apply
          </button>
        </div>
      </main>

      <footer className="bg-slate-900 text-slate-300">
        <div className="max-w-4xl mx-auto px-5 py-8 text-center">
          <p className="text-sm text-slate-400">
            Copyright © {new Date().getFullYear()} Passion Product LLC |{' '}
            <Link to="/privacypolicy" className="text-slate-300 hover:text-white underline">Privacy Policy</Link> |{' '}
            <Link to="/termsofservice" className="text-slate-300 hover:text-white underline">Terms of Service</Link>
          </p>
        </div>
      </footer>

      <LegalDisclaimer />

      <ExitIntentPopup theme="light" />
    </div>
  );
}
