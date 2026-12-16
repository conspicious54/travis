import { useEffect, useRef, useState } from 'react';
import { CheckCircle, Sparkles } from 'lucide-react';
import { identifyUser, setPersonProperties, trackBookingPageViewed, trackEvent } from '../lib/posthog';
import { useLowPriceBookingGuard } from '../lib/lowPriceGuard';
import { readLeadScoreFromUrl } from '../lib/leadScore';
import { syncContactTimezone } from '../lib/syncTimezone';
import { persistUtmsFromUrl, syncContactUtms } from '../lib/syncUtm';
import { getCleanParam, getCleanIdentity } from '../lib/urlParams';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import {
  emitBookedCallConversion,
  extractAttendee,
  extractBookingId,
  isAllowedOnceHubOrigin,
  isBookingRescheduled,
  isBookingForCalendar,
  isFreshBookingConfirmed,
  isFromOnceHubIframe,
} from '../lib/booking';

/* ───── /bookacall - embedded OnceHub setter scheduler ─────────────
   Setter scheduler now runs on OnceHub (calendar BKC-P9JY2GLKJX)
   instead of HubSpot's native meetings iframe.

   The setter call is a PHONE CALL, not a video meeting, so we don't
   need to forward start times / join URLs / owner names like /book
   does - the confirmation page (/trainingnew/setter) only needs
   identity to look up the visitor's region and pick the right Kixie
   line. We still let the OnceHub payload identity override URL/
   localStorage in case the visitor typed a different email into
   the OnceHub form.
────────────────────────────────────────────────────────────────── */

const ONCEHUB_CALENDAR_ID = 'BKC-P9JY2GLKJX';
const STORAGE_KEY = 'pp_booking_data';
const REDIRECT_TO = '/trainingnew/setter';

function persistTypeformAnswers() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const data: Record<string, string> = {
    _captured_at: new Date().toISOString(),
  };
  const id = getCleanIdentity(params);
  if (id.firstname) data.firstname = id.firstname;
  if (id.lastname)  data.lastname  = id.lastname;
  if (id.phone)     data.phone     = id.phone;
  if (id.email)     data.email     = id.email;
  for (const field of ['location', 'reason', 'tried', 'travis', 'value', 'money']) {
    const val = getCleanParam(params, field);
    if (val) data[field] = val;
  }
  if (Object.keys(data).length > 1) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* no-op */
    }
  }
}

// Fresh-booking detection + reschedule skip now live in
// src/lib/booking.ts so BookCall and Book share one source of
// truth (isFreshBookingConfirmed, isBookingRescheduled).

function getOncehubPrefill(): { name?: string; email?: string; phone?: string } {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const id = getCleanIdentity(params);
  const rawName = getCleanParam(params, 'name') || getCleanParam(params, 'fullname') || getCleanParam(params, 'full_name');
  const name =
    rawName ||
    [id.firstname, id.lastname].filter(Boolean).join(' ').trim() ||
    id.firstname ||
    undefined;
  return {
    name: name || undefined,
    email: id.email || undefined,
    phone: id.phone || undefined,
  };
}

export function BookCall() {
  useLowPriceBookingGuard('bookacall');
  const containerRef = useRef<HTMLDivElement>(null);

  // Mobile: calendar opens as a full-screen lightbox from a button
  // on the card (same pattern as /book). The inline embed is
  // desktop-only — on phones the stacked calendar + time list is too
  // tall for a reasonable container and the embed-internal scroll
  // was easy to miss.
  const modalContainerRef = useRef<HTMLDivElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const openModal = () => {
    trackEvent('booking_mobile_lightbox_opened', { booking_type: 'setter' });
    setModalOpen(true);
  };

  useEffect(() => {
    persistTypeformAnswers();
    persistUtmsFromUrl();
    const { raw: leadScoreRaw, score: leadScore } = readLeadScoreFromUrl();
    trackBookingPageViewed('setter');
    if (leadScore !== null) {
      trackEvent('lead_score_captured', { booking_type: 'setter', lead_score: leadScore });
    }

    const params = new URLSearchParams(window.location.search);
    const id = getCleanIdentity(params);
    if (id.email) {
      identifyUser(id.email, {
        first_name: id.firstname ?? undefined,
        last_name: id.lastname ?? undefined,
        phone: id.phone ?? undefined,
      });
    }
    // Tag the Person with the Typeform score so cohort analysis later
    // (close rate / CDBC by score band) can be filtered without
    // needing to re-join to HubSpot.
    if (leadScore !== null) {
      setPersonProperties({ typeform_score: leadScore });
    }

    let bookingHandled = false;
    const handleMessage = (event: MessageEvent) => {
      // Strict origin check — exact or subdomain of
      // oncehub.com / scheduleonce.com over HTTPS. Rejects
      // `oncehub.com.evil.com` and the like.
      if (!isAllowedOnceHubOrigin(event.origin)) return;
      // Source check — must be the iframe we rendered, not any
      // OnceHub window that happens to post to us.
      if (
        !isFromOnceHubIframe(event, containerRef.current) &&
        !isFromOnceHubIframe(event, modalContainerRef.current)
      ) return;
      const origin = event.origin;

      // Record the handshake without the raw payload — OnceHub
      // payloads include attendee email/phone and this event lands
      // in PostHog. Keep only the non-PII type signal.
      let eventTypeStr = '';
      try {
        if (typeof event.data === 'object' && event.data) {
          const d = event.data as Record<string, unknown>;
          eventTypeStr = [d.type, d.eventType, d.eventName, d.event]
            .filter((v) => typeof v === 'string')
            .join(' ')
            .slice(0, 200);
        } else if (typeof event.data === 'string') {
          eventTypeStr = event.data.slice(0, 200);
        }
      } catch { /* no-op */ }
      trackEvent('oncehub_postmessage_received', {
        booking_type: 'setter',
        origin,
        event_type: eventTypeStr,
      });

      if (isBookingRescheduled(event.data)) {
        // Reschedule of an existing booking. Not a new conversion;
        // Google Ads already counted the original. Record it for
        // analytics but don't push the ad-conversion event.
        trackEvent('booking_rescheduled', { booking_type: 'setter' });
        return;
      }
      if (!isFreshBookingConfirmed(event.data)) return;
      if (!isBookingForCalendar(event.data, ONCEHUB_CALENDAR_ID)) return;
      if (bookingHandled) return;
      bookingHandled = true;

      const attendee = extractAttendee(event.data);
      const conversionReady = (async () => {
        const bookingId = await extractBookingId(event.data);
        if (!bookingId) {
          trackEvent('booking_tracking_incomplete', { reason: 'missing_booking_id' });
          return;
        }
        await emitBookedCallConversion({
          bookingType: 'setter',
          bookingId,
          email: attendee.email,
          phone: attendee.phone,
          leadScore,
        });
      })().catch(() => {
        trackEvent('booking_tracking_incomplete', { reason: 'conversion_error' });
      });

      const urlParams = new URLSearchParams(window.location.search);
      const urlId = getCleanIdentity(urlParams);
      const rawName = getCleanParam(urlParams, 'name') || getCleanParam(urlParams, 'fullname') || '';

      let storedFirst = '';
      let storedEmail = '';
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          storedFirst = parsed?.firstname || '';
          storedEmail = parsed?.email     || '';
        }
      } catch { /* no-op */ }

      let firstname = urlId.firstname || storedFirst || '';
      if (!firstname && rawName) {
        firstname = rawName.split(/\s+/)[0] || '';
      }
      const bookingEmail = urlId.email || storedEmail || '';

      // OnceHub payload identity wins over URL/localStorage.
      const payload: Record<string, unknown> =
        (typeof event.data === 'object' && event.data !== null
          ? ((event.data as Record<string, unknown>).payload as Record<string, unknown> | undefined) || (event.data as Record<string, unknown>)
          : {}) || {};
      const pickStr = (...keys: string[]): string => {
        for (const k of keys) {
          const v = payload[k];
          if (typeof v === 'string' && v.trim()) return v.trim();
          if (typeof v === 'number') return String(v);
        }
        return '';
      };
      const pickNested = (path: string[]): string => {
        let cur: unknown = payload;
        for (const seg of path) {
          if (!cur || typeof cur !== 'object') return '';
          cur = (cur as Record<string, unknown>)[seg];
        }
        return typeof cur === 'string' && cur.trim() ? cur.trim() : '';
      };
      const payloadEmail = attendee.email;
      const payloadFirst = attendee.firstName;
      const payloadPhone = attendee.phone;
      // OnceHub booking.scheduled payload includes the host (the
      // setter who owns the booking). Forwarding this to
      // /trainingnew/setter lets getSetterPhone pick the right
      // Robin/Caeden line instead of a static default.
      const ownerName =
        pickStr('host_name', 'owner_name', 'organizer_name', 'organizer') ||
        pickNested(['host', 'name']) ||
        pickNested(['owner', 'name']);

      const identityChanged = !!attendee.email &&
        attendee.email.toLowerCase() !== bookingEmail.toLowerCase();
      const finalEmail = payloadEmail || bookingEmail;
      const finalFirst = payloadFirst || (identityChanged ? '' : firstname);
      const finalPhone = payloadPhone || '';

      if (finalEmail) {
        identifyUser(finalEmail, {
          first_name: finalFirst || undefined,
          phone:      finalPhone || undefined,
        });
      }

      // Merge the OnceHub-authoritative identity back into
      // localStorage so the confirmation page's getPersonalization
      // reads it. Replaces what used to ride in the redirect URL.
      try {
        const prev = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        const next = {
          ...prev,
          _captured_at: new Date().toISOString(),
          firstname: finalFirst || '',
          lastname: attendee.lastName || (identityChanged ? '' : prev.lastname || ''),
          email:     finalEmail || prev.email     || '',
          phone:     finalPhone || '',
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch { /* no-op */ }

      syncContactTimezone(finalEmail, 'bookacall_redirect');
      syncContactUtms(finalEmail, 'bookacall_redirect');

      // PII (email, first_name, phone) is NOT forwarded in the
      // URL. The confirmation page reads it from localStorage
      // (pp_booking_data) via getPersonalization(), which was
      // populated at form-submit time and refreshed again here
      // via identifyUser above. Keeping URLs PII-free matches the
      // Google Ads brief and avoids leaking identity in referrer
      // headers / server logs / analytics URLs.
      const redirectParams = new URLSearchParams();
      if (ownerName)    redirectParams.set('owner',     ownerName);
      // Forward the Typeform score (non-PII) so /trainingnew/setter
      // and any post-booking logic can read it from URL params.
      if (leadScoreRaw) redirectParams.set('leadscore', leadScoreRaw);

      const target = redirectParams.toString()
        ? `${REDIRECT_TO}?${redirectParams.toString()}`
        : REDIRECT_TO;

      // Allow the booking tag to finish, without indefinitely delaying confirmation.
      void Promise.race([
        conversionReady,
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]).then(() => { window.location.href = target; });
    };

    window.addEventListener('message', handleMessage);

    const existing = document.querySelector('script[src*="cdn.oncehub.com/cal/embed.js"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://cdn.oncehub.com/cal/embed.js';
      script.async = true;
      script.type = 'text/javascript';
      document.body.appendChild(script);
    }

    const prefill = getOncehubPrefill();
    const hasPrefill = !!(prefill.name || prefill.email || prefill.phone);
    let pollHandle: ReturnType<typeof setInterval> | null = null;
    if (hasPrefill) {
      let attempts = 0;
      const tryAddPrefill = (): boolean => {
        const iframe = containerRef.current?.querySelector('iframe') as HTMLIFrameElement | null;
        if (!iframe || !iframe.src) return false;
        try {
          const url = new URL(iframe.src);
          let changed = false;
          const setIfAbsent = (key: string, value: string) => {
            if (!url.searchParams.has(key)) {
              url.searchParams.set(key, value);
              changed = true;
            }
          };
          if (prefill.name) {
            setIfAbsent('name', prefill.name);
            const parts = prefill.name.split(/\s+/).filter(Boolean);
            if (parts[0]) setIfAbsent('first_name', parts[0]);
            if (parts.length > 1) setIfAbsent('last_name', parts.slice(1).join(' '));
          }
          if (prefill.email) {
            setIfAbsent('email', prefill.email);
          }
          if (prefill.phone) {
            setIfAbsent('phone', prefill.phone);
            setIfAbsent('mobile', prefill.phone);
            setIfAbsent('mobile_phone', prefill.phone);
            setIfAbsent('phone_number', prefill.phone);
            setIfAbsent('cellphone', prefill.phone);
            const e164 = prefill.phone.replace(/[\s()-]/g, '');
            if (e164 !== prefill.phone) {
              url.searchParams.set('phone', e164);
              url.searchParams.set('mobile', e164);
              url.searchParams.set('mobile_phone', e164);
              changed = true;
            }
          }
          if (changed) iframe.src = url.toString();
        } catch { /* no-op */ }
        return true;
      };
      pollHandle = setInterval(() => {
        attempts++;
        if (tryAddPrefill() || attempts > 60) {
          if (pollHandle) clearInterval(pollHandle);
        }
      }, 100);
    }

    return () => {
      window.removeEventListener('message', handleMessage);
      if (pollHandle) clearInterval(pollHandle);
    };
  }, []);

  // Mobile-only: when the lightbox opens, inject the OnceHub iframe
  // into its container. Built by hand (same src pattern the embed
  // loader uses) because the loader only scans the DOM once on first
  // page load, so a container added later wouldn't get an iframe.
  // The iframe is destroyed on close by the conditional render and
  // re-created on the next open; prefill rides in the query string.
  useEffect(() => {
    if (!modalOpen) return;
    const container = modalContainerRef.current;
    if (!container) return;
    if (container.querySelector('iframe')) return;

    const url = new URL(`https://oncehub.com/c/${ONCEHUB_CALENDAR_ID}`);
    url.searchParams.set('embed_type', 'inline');
    const parentSearch = new URLSearchParams(window.location.search);
    parentSearch.forEach((v, k) => {
      if (!url.searchParams.has(k)) url.searchParams.set(k, v);
    });
    const prefill = getOncehubPrefill();
    if (prefill.name) {
      url.searchParams.set('name', prefill.name);
      const parts = prefill.name.split(/\s+/).filter(Boolean);
      if (parts[0]) url.searchParams.set('first_name', parts[0]);
      if (parts.length > 1) url.searchParams.set('last_name', parts.slice(1).join(' '));
    }
    if (prefill.email) url.searchParams.set('email', prefill.email);
    if (prefill.phone) {
      const e164 = prefill.phone.replace(/[\s()-]/g, '');
      for (const k of ['phone', 'mobile', 'mobile_phone', 'phone_number', 'cellphone']) {
        url.searchParams.set(k, e164);
      }
    }

    const iframe = document.createElement('iframe');
    iframe.src = url.toString();
    iframe.setAttribute('width', '100%');
    iframe.setAttribute('height', '100%');
    iframe.setAttribute('frameborder', '0');
    iframe.style.cssText = 'display: block; height: 100%; width: 100%; border: 0';
    container.appendChild(iframe);
  }, [modalOpen]);

  // Lock body scroll while the lightbox is open so touch drags inside
  // the calendar don't scroll the page behind it.
  useEffect(() => {
    if (!modalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [modalOpen]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50/40 via-white to-white">
      {/* Step bar */}
      <div className="bg-white border-b border-gray-100 [@media(max-height:900px)]:hidden">
        <div className="max-w-4xl mx-auto px-4 py-3">
          <div className="flex items-center justify-center gap-3">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-orange-500 flex items-center justify-center text-white text-xs font-bold ring-4 ring-orange-100">
                1
              </div>
              <span className="text-xs font-bold text-orange-600 uppercase tracking-wider">Book Call</span>
            </div>
            <div className="w-12 h-0.5 bg-gray-200" />
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 text-xs font-bold">
                2
              </div>
              <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Prepare</span>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-1 md:py-6">
        {/* Qualified celebration */}
        <div className="text-center mb-5 md:mb-6">
          <div className="hidden md:inline-flex items-center gap-2 bg-green-50 border border-green-200 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider text-green-700 mb-3">
            <CheckCircle className="w-3.5 h-3.5" />
            You Qualified
          </div>

          <h1 className="text-xl md:text-3xl lg:text-5xl font-black text-gray-900 tracking-tight leading-[1.05] mb-2 md:mb-3 whitespace-nowrap">
            You're In. <span className="text-orange-600">Now Pick Your Time.</span>
          </h1>

          <p
            className="hidden md:block text-gray-600 mx-auto whitespace-nowrap"
            style={{ fontSize: 'clamp(0.625rem, min(2.4vw, 1.5dvh), 1.125rem)' }}
          >
            You're about to get on a call with Travis or one of his top coaches.
          </p>
        </div>

        {/* Embedded OnceHub scheduler with framing */}
        <div className="relative">
          <div className="absolute -inset-2 bg-gradient-to-r from-orange-400/20 via-amber-400/20 to-orange-400/20 rounded-3xl blur-xl" />
          <div className="relative bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden">
            <div className="hidden md:flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-orange-50 to-amber-50 border-b border-orange-100">
              <Sparkles className="w-4 h-4 text-orange-600" />
              <p className="text-xs md:text-sm font-bold text-gray-900">Pick a time below, spots fill up fast!</p>
            </div>
            {/* Desktop keeps the inline OnceHub embed. */}
            <div
              ref={containerRef}
              data-oh-booking-calendar-id={ONCEHUB_CALENDAR_ID}
              style={{ minWidth: 320 }}
              className="hidden md:block md:h-[max(380px,min(700px,calc(100dvh_-_250px)))]"
            />

            {/* Mobile: single button that opens the calendar as a
                full-screen lightbox. */}
            <div className="md:hidden px-6 pt-8 pb-7 text-center">
              <div className="inline-flex items-center gap-2 mb-5">
                <Sparkles className="w-4 h-4 text-orange-600" />
                <p className="text-sm font-bold text-gray-900">Spots fill up fast!</p>
              </div>
              <button
                type="button"
                onClick={openModal}
                className="w-full py-5 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-black text-lg rounded-xl shadow-lg transition-colors"
              >
                Pick Your Time →
              </button>
            </div>
          </div>
        </div>

        {/* Reassurance below the embed */}
        <div className="hidden md:block text-center mt-8 max-w-xl mx-auto">
          <p className="text-sm text-gray-500">
            After you book, you'll get a confirmation page with everything you need to prepare for your call - plus stories from real students who started exactly where you are.
          </p>
        </div>
      </div>
      {/* Mobile-only lightbox hosting the OnceHub calendar iframe
          (injected by the useEffect above). */}
      {modalOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-white flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Pick your time"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 bg-white shrink-0">
            <span className="text-sm font-bold text-gray-900">Pick your time</span>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="w-9 h-9 flex items-center justify-center text-gray-500 hover:text-gray-900 text-3xl leading-none"
              aria-label="Close"
            >
              ×
            </button>
          </div>
          <div ref={modalContainerRef} className="flex-1 w-full min-h-0" />
        </div>
      )}
      <LegalDisclaimer />
    </div>
  );
}
