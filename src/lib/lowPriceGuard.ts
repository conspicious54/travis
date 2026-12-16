import { useEffect } from 'react';
import { getVariant, trackEvent, getDistinctId } from './posthog';

/* ───── Keep low-price viewers off sales calls ──────────────────────
   Anyone who has seen the $97 Fast Track or $497 PPF price and hasn't
   bought is sent from a booking page back to the PPF waitlist, so a
   sales call never follows a low price anchor.

   The PostHog feature flag `low-price-viewer` decides who that is. It
   targets person properties set by the funnel:
     seen_low_price_offer = true   (Fast Track page, waitlist, PPF checkout)
     AND ppf_purchased is not set  (PPF checkout thank-you page)
   Buyers are left alone until the ascension funnel exists.

   Until the flag exists in PostHog, or while flags are loading, nothing
   happens: the booking page works exactly as before.
─────────────────────────────────────────────────────────────────── */

const WAITLIST_URL = 'https://thepassionproductformula.com/waitlist';
export const LOW_PRICE_FLAG = 'low-price-viewer';

export function useLowPriceBookingGuard(page: string): void {
  useEffect(() => {
    // PostHog loads async and swaps its stub for the real client, so
    // keep checking the flag for a few seconds instead of reading it once.
    let done = false;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (done) return;
      if (getVariant(LOW_PRICE_FLAG) === true) {
        done = true;
        window.clearInterval(timer);
        sendToWaitlist(page);
      } else if (Date.now() - started > 6000) {
        done = true;
        window.clearInterval(timer);
      }
    }, 200);
    return () => {
      done = true;
      window.clearInterval(timer);
    };
  }, [page]);
}

function sendToWaitlist(page: string): void {
  const here = new URLSearchParams(window.location.search);
  const next = new URL(WAITLIST_URL);
  const email = (here.get('email') || '').trim();
  if (email.includes('@')) next.searchParams.set('email', email);
  else {
    const id = getDistinctId();
    if (id) next.searchParams.set('phid', id);
  }
  for (const k of ['first_name', 'last_name', 'utm_source', 'utm_medium', 'utm_campaign']) {
    const v = here.get(k);
    if (v) next.searchParams.set(k, v);
  }
  // result=formula lets them past the waitlist's country check
  next.searchParams.set('result', 'formula');
  next.searchParams.set('from', 'booking_' + page);
  trackEvent('booking_blocked_low_price', { page }, { send_instantly: true, transport: 'sendBeacon' });
  window.location.replace(next.toString());
}
