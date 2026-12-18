import { useEffect, useState } from 'react';
import { Rocket, DollarSign } from 'lucide-react';
import { identifyUser, trackEvent, getDistinctId, savePersonProperties } from '../lib/posthog';
import { getCleanParam } from '../lib/urlParams';
import { startRealCountryLookup, realCountry } from '../lib/realCountry';
import { tagWaitlistInActiveCampaign } from '../lib/waitlistTag';
import { getCountry, readCachedCountryCode } from '../lib/detectCountry';

type RouterState = 'loading' | 'dq-question' | 'redirecting';

// Qualified-country flow now lives on travisfba.com - relative URL
// so the visitor stays on the same root domain (no cross-domain
// identity bridge needed downstream). The CF version at
// start.travismarziani.com/nextstep is being retired as we migrate.
const GROUP_A_URL = "/nextstep";
// "No $500" answers now land on the in-app Whop checkout at /fast-track
// (replaces the old hosted ClickFunnels order page at
// start.travismarziani.com/passion-product-fasttrack). Relative URL
// keeps the visitor on this origin so passthrough params and session
// state (PostHog anon id, Garlic, sessionStorage attribution) survive
// the hop with no cross-domain bridge.
const GROUP_B_URL = "/fast-track";
const DQ_YES_URL = "https://thepassionproductformula.com/waitlist";
const TRACKING_ENDPOINT = "https://dashboardpp.vercel.app/api/webhooks/router";

const EUROPE_COUNTRIES = [
  "AL","AD","AT","BY","BE","BA","BG","HR","CY","CZ","DK","EE","FI","FR",
  "DE","GR","HU","IS","IE","IT","XK","LV","LI","LT","LU","MT","MD","MC",
  "ME","NL","MK","NO","PL","PT","RO","RU","SM","RS","SK","SI","ES","SE",
  "CH","UA","GB","VA"
];

const ALLOWED_COUNTRIES = ["US","CA","AU","NZ","AE","IL","QA","JP", ...EUROPE_COUNTRIES];

/* ─────────────── tracking pixel + redirect helpers ───────────────── */

function getPassthroughParams(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

function fireTracking(extraParams?: Record<string, string>): Promise<void> {
  const p = getPassthroughParams();
  const data = {
    email: p.get('email') || '',
    first_name: p.get('first_name') || '',
    last_name: p.get('last_name') || '',
    country: extraParams?.country || p.get('country') || '',
    result: extraParams?.result || p.get('result') || '',
    has_500: extraParams?.has_500 || p.get('has_500') || '',
    utm_source: p.get('utm_source') || '',
    utm_campaign: p.get('utm_campaign') || '',
    utm_medium: p.get('utm_medium') || '',
  };

  // Fire-and-forget with keepalive so the request survives the
  // window.location.replace below. Previous version awaited this
  // fetch, which held the loading screen hostage if the dashboardpp
  // function was cold-starting (300ms-2s latency on Vercel free tier).
  try {
    fetch(TRACKING_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(data),
    }).catch(() => {});
  } catch { /* no-op */ }
  return Promise.resolve();
}

function buildRedirectUrl(baseUrl: string, extraParams: Record<string, string>): string {
  const incoming = getPassthroughParams();
  // Merge incoming query params with extra params (extra takes precedence)
  const merged = new URLSearchParams(incoming);
  for (const [key, value] of Object.entries(extraParams)) {
    merged.set(key, value);
  }
  // No email in the URL (e.g. Typeform DQ visits): pass the PostHog id so the
  // waitlist / Fast Track visit is joined to this same person.
  if (!merged.get('email') && !merged.get('phid')) {
    const phid = getDistinctId();
    if (phid) merged.set('phid', phid);
  }
  const qs = merged.toString();
  return qs ? baseUrl + '?' + qs : baseUrl;
}

async function doRedirect(baseUrl: string, extraParams: Record<string, string>) {
  const url = buildRedirectUrl(baseUrl, extraParams);
  // PostHog: capture the routing outcome before we navigate away
  savePersonProperties(
    { has_500: extraParams.has_500, dq_result: extraParams.result, dq_country: extraParams.country, real_country: realCountry() },
    { first_dq_answered_at: new Date().toISOString() },
  );
  trackEvent('router_decision', {
    outcome: extraParams.result || 'unknown',
    country: extraParams.country || '',
    real_country: realCountry(),
    has_500: extraParams.has_500 || '',
    destination: baseUrl,
  }, { send_instantly: true, transport: 'sendBeacon' });
  if (extraParams.result === 'formula') tagWaitlistInActiveCampaign();
  // Wait for tracking POST to complete, then redirect
  await fireTracking(extraParams);
  window.location.replace(url);
}

/* ─────────────────────── loading screen ──────────────────────────── */

function LoadingScreen({ progress }: { progress: number }) {
  return (
    <div className="max-w-md w-full relative z-10">
      <div className="text-center mb-8">
        <div className="relative inline-flex items-center justify-center mb-6">
          <div className="absolute w-20 h-20 bg-gradient-to-r from-orange-500/20 to-amber-500/20 rounded-full blur-xl animate-pulse"></div>
          <div className="relative w-16 h-16 bg-gradient-to-br from-orange-500/10 to-amber-600/10 rounded-full flex items-center justify-center backdrop-blur-sm border border-orange-500/20">
            <Rocket className="w-8 h-8 text-orange-400 animate-bounce" style={{ animationDuration: '2s' }} />
          </div>
        </div>

        <h1 className="text-2xl font-bold text-white mb-2 bg-gradient-to-r from-white via-orange-50 to-orange-100 bg-clip-text text-transparent">
          Your training resources are loading...
        </h1>

        <p className="text-slate-400 text-sm">
          Preparing your personalized experience
        </p>
      </div>

      <div className="relative w-full h-2.5 bg-slate-800/50 rounded-full overflow-hidden backdrop-blur-sm border border-slate-700/50">
        <div
          className="absolute top-0 left-0 h-full bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 rounded-full transition-all duration-300 ease-out shadow-lg shadow-orange-500/50"
          style={{ width: `${Math.min(progress, 100)}%` }}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-pulse"></div>
          <div className="absolute inset-0 bg-gradient-to-t from-orange-600/50 to-transparent"></div>
        </div>
      </div>
    </div>
  );
}

/* ──────────────────── DQ capital question ─────────────────────────── */

function CapitalQuestion({ detectedCountry }: { detectedCountry: string }) {
  return (
    <div className="max-w-md w-full relative z-10">
      <div className="text-center mb-8">
        <div className="relative inline-flex items-center justify-center mb-6">
          <div className="absolute w-20 h-20 bg-gradient-to-r from-orange-500/20 to-amber-500/20 rounded-full blur-xl animate-pulse"></div>
          <div className="relative w-16 h-16 bg-gradient-to-br from-orange-500/10 to-amber-600/10 rounded-full flex items-center justify-center backdrop-blur-sm border border-orange-500/20">
            <DollarSign className="w-8 h-8 text-orange-400" />
          </div>
        </div>

        <h1 className="text-2xl font-bold text-white mb-3">
          Quick Question Before We Continue
        </h1>

        <p className="text-lg text-white font-medium mb-2">
          Do you have at least $500 USD to invest in launching on Amazon?
        </p>

        <p className="text-slate-400 text-sm max-w-sm mx-auto mb-8">
          Our approach to building an Amazon business varies depending on your starting capital. This helps us point you to the right resources.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={() => doRedirect(DQ_YES_URL, { result: 'formula', has_500: 'yes', country: detectedCountry })}
            className="px-8 py-3.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold rounded-xl transition-all shadow-lg shadow-orange-500/30 cursor-pointer text-sm"
          >
            Yes, I Have $500+
          </button>
          <button
            onClick={() => doRedirect(GROUP_B_URL, { result: 'fasttrack', has_500: 'no', country: detectedCountry })}
            className="px-8 py-3.5 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 font-medium rounded-xl transition-all border border-slate-700/50 cursor-pointer text-sm"
          >
            No, Not Right Now
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───── server-side identity bridge ────────────────────────────────
   Polls /.netlify/functions/identity-lookup until we get a hit or
   exhaust ~4 seconds of retries. The CF webhook that populates the
   store is async; if it cold-starts, the visitor's redirect can win
   the race. Retries solve that with minimal UX impact (the router
   is showing the loading animation anyway during this window).

   On success: posthog.identify with the recovered email + names.
   On failure: silent no-op - downstream pages will identify the
   visitor later via their own mechanisms (Garlic-restore on
   /nextstep, HubSpot postMessage on /book, etc).
─────────────────────────────────────────────────────────────────── */
async function runServerSideIdentityBridge(): Promise<void> {
  const delaysMs = [0, 250, 500, 800, 1200, 1700]; // total ~4.5s
  for (let i = 0; i < delaysMs.length; i++) {
    if (delaysMs[i] > 0) await new Promise((r) => setTimeout(r, delaysMs[i]));
    try {
      const res = await fetch('/.netlify/functions/identity-lookup', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.found && typeof data.email === 'string' && data.email.includes('@')) {
        identifyUser(data.email, {
          first_name: data.firstname || undefined,
          last_name: data.lastname || undefined,
          phone: data.phone || undefined,
        });
        trackEvent('router_identity_bridged', {
          source: 'server_bridge',
          attempt: i + 1,
          delay_ms_so_far: delaysMs.slice(0, i + 1).reduce((a, b) => a + b, 0),
        });
        return;
      }
    } catch {
      // Network hiccup - just retry on next loop iteration.
    }
  }
  trackEvent('router_identity_bridge_missed', {
    attempts: delaysMs.length,
  });
}

/* ─────────────────────── main export ──────────────────────────────── */

export function Router() {
  const [progress, setProgress] = useState(0);
  const [state, setState] = useState<RouterState>('loading');
  const [detectedCountry, setDetectedCountry] = useState('');

  useEffect(() => {
    // Pull identity out of the URL. Two paths:
    // - ?email=... means CF (or the CF JS patcher snippet) gave us the
    //   email directly. Best case - we identify with the literal email.
    // - ?phid=... is PostHog's distinct_id from the CF-side session.
    //   Useful as a fallback when the email isn't in a visible field
    //   yet but PostHog has already established an anonymous Person on
    //   start.travismarziani.com. identify(phid) merges that anonymous
    //   Person into this travisfba.com session, so subsequent identify
    //   calls (e.g. by email later in the funnel) stitch all three.
    const params = new URLSearchParams(window.location.search);
    // Real country for analytics; country_code may be the "DQ" marker.
    startRealCountryLookup(params.get('country_code'));
    const incomingEmail = (getCleanParam(params, 'email') || '').toLowerCase();
    const firstName = getCleanParam(params, 'first_name') || getCleanParam(params, 'firstname') || '';
    const lastName = getCleanParam(params, 'last_name') || getCleanParam(params, 'lastname') || '';
    const incomingPhid = getCleanParam(params, 'phid') || '';
    if (incomingEmail && incomingEmail.includes('@')) {
      identifyUser(incomingEmail, {
        first_name: firstName || undefined,
        last_name: lastName || undefined,
      });
    } else if (incomingPhid) {
      identifyUser(incomingPhid);
    } else {
      // Server-side identity bridge - only fire when URL didn't carry
      // identity directly. CF and travisfba.com are different root
      // domains, so we can't share cookies or localStorage; the bridge
      // works via a CF webhook that wrote the visitor's identity into
      // Netlify Blobs keyed by sha256(ip + user_agent). We retry a few
      // times to handle the webhook-vs-redirect race (the webhook is
      // async; the redirect can win if our function had a cold start).
      void runServerSideIdentityBridge();
    }

    // PostHog: announce the router was hit. Country comes later (from
    // GeoIP) so we fire a separate router_country_detected event.
    trackEvent('router_visited', {
      has_email: !!incomingEmail,
      has_phid: !!incomingPhid,
      utm_source: params.get('utm_source') || null,
      utm_medium: params.get('utm_medium') || null,
      utm_campaign: params.get('utm_campaign') || null,
    });

    const progressInterval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 95) return prev;
        return prev + Math.random() * 10;
      });
    }, 150);

    const redirect = async () => {
      // Trust NewForm's country_code (from country.is) as ground
      // truth when present. ipapi.co is a corroborating signal that
      // gets blocked by ad blockers ~15% of the time, and when it
      // succeeded we were also missing countries NewForm classified
      // differently (e.g. DE is in Router's ALLOWED_COUNTRIES as
      // Europe, so this honors that: country_code decides, not
      // NewForm's narrower audience split). Observed on
      // 2026-10-15: 52/100 non-target submits leaked through to
      // /nextstep; 4 booked closer calls.
      const incomingCountry = (params.get('country_code') || '').toUpperCase();
      if (incomingCountry) {
        setDetectedCountry(incomingCountry);
        const allowed = ALLOWED_COUNTRIES.includes(incomingCountry);
        trackEvent('router_country_detected', {
          country: incomingCountry,
          allowed,
          source: 'url_param',
        });
        if (allowed) {
          doRedirect(GROUP_A_URL, { result: 'qualified', country: incomingCountry });
        } else {
          trackEvent('router_dq_question_shown', { country: incomingCountry, source: 'url_param' });
          setState('dq-question');
        }
        return;
      }

      // No country_code in URL (direct hit, bookmark, old link, etc.)
      // → fall back to our own geo service (country.is via
      // detectCountry.ts). country.is has a smaller tracker-blocklist
      // footprint than ipapi.co (which was blocked ~15% of the time
      // by ad blockers) AND the helper has sessionStorage caching so
      // repeat visitors are instant. ipapi.co removed entirely.
      try {
        const cached = readCachedCountryCode();
        let country = cached ? cached.toUpperCase() : '';
        if (!country) {
          const info = await getCountry();
          country = (info.code || '').toUpperCase();
        }
        if (!country) throw new Error('empty_country');
        setDetectedCountry(country);

        const allowed = ALLOWED_COUNTRIES.includes(country);
        trackEvent('router_country_detected', {
          country,
          allowed,
          source: cached ? 'country_is_cache' : 'country_is_fetch',
        });

        if (allowed) {
          doRedirect(GROUP_A_URL, { result: 'qualified', country });
        } else {
          trackEvent('router_dq_question_shown', { country });
          setState('dq-question');
        }
      } catch (error) {
        trackEvent('router_geoip_failed', { error: String(error).slice(0, 100) });
        // country.is also failed somehow. Default to qualified —
        // safer to let a legitimate target slip through than block
        // them. Rare now that we have NewForm's country_code as the
        // primary signal + country.is as fallback.
        doRedirect(GROUP_A_URL, { result: 'qualified' });
      }
    };

    redirect();

    return () => clearInterval(progressInterval);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-orange-950 flex items-center justify-center p-4 overflow-hidden relative">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-orange-900/20 via-transparent to-transparent"></div>

      <div className="absolute top-20 left-10 w-2 h-2 bg-orange-400/40 rounded-full animate-pulse"></div>
      <div className="absolute top-40 right-20 w-1 h-1 bg-orange-300/30 rounded-full animate-pulse delay-100"></div>
      <div className="absolute bottom-32 left-1/4 w-1.5 h-1.5 bg-orange-400/20 rounded-full animate-pulse delay-200"></div>
      <div className="absolute top-1/3 right-1/3 w-1 h-1 bg-orange-500/30 rounded-full animate-pulse delay-300"></div>

      {state === 'loading' && <LoadingScreen progress={progress} />}
      {state === 'dq-question' && <CapitalQuestion detectedCountry={detectedCountry} />}
    </div>
  );
}
