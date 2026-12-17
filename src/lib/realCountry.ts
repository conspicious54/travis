/* ───── the visitor's real country, for analytics only ───────────────
   country / country_code in the funnel can hold the "DQ" marker
   instead of a country: netlify/functions/newform-post.ts swaps it in
   for every non-target lead so Zapier and the router can spot them.
   That marker stays as it is. This keeps the real ISO code on the side
   so PostHog can record it as real_country.

   Start the lookup as soon as the page loads; read it when the visitor
   answers. A real code in the URL is used as is; otherwise it comes
   from country.is via getCountry() (session-cached, shared with the
   router's own lookup, so no extra request when the router fetches).
   It never blocks or changes routing: empty if nothing is known yet.
──────────────────────────────────────────────────────────────────── */
import { getCountry } from './detectCountry';

let real = '';

function isRealCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code) && code !== 'DQ' && code !== 'XX';
}

export function startRealCountryLookup(known?: string | null): void {
  const code = (known || '').toUpperCase().trim();
  if (isRealCode(code)) { real = code; return; }
  getCountry()
    .then((info) => {
      const c = (info.code || '').toUpperCase();
      if (isRealCode(c)) real = c;
    })
    .catch(() => { /* analytics only */ });
}

export function realCountry(): string {
  return real;
}
