import { getCleanParam } from './urlParams';

/* Tell ActiveCampaign this visitor was sent to the $497 waitlist, so the
   "PPF Waitlist: Spot Opened" email automation starts for them (see
   netlify/functions/waitlist-tag.ts). Fire-and-forget with keepalive so it
   survives the redirect that follows. Needs the visitor's email in the URL;
   without one there is nobody to email, so it does nothing. */
export function tagWaitlistInActiveCampaign(): void {
  try {
    const p = new URLSearchParams(window.location.search);
    const email = (getCleanParam(p, 'email') || '').trim().toLowerCase();
    if (!email.includes('@')) return;
    const firstName = getCleanParamAnyName(p);
    fetch('/.netlify/functions/waitlist-tag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ email, first_name: firstName }),
    }).catch(() => {});
  } catch { /* never block the redirect */ }
}

function getCleanParamAnyName(p: URLSearchParams): string {
  return (getCleanParam(p, 'first_name') || getCleanParam(p, 'firstname') || '').trim();
}
