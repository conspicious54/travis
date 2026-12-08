/* ───── regional phone detection ──────────────────────────────────
   Shared between /trainingnew/setter and /trainingnew/closer so both
   pages text-to-confirm to the right number. These are the FALLBACK
   lines (used when a booking's rep isn't mapped): Caeden's US/UK/AU.
──────────────────────────────────────────────────────────────────── */

export type Region = 'us' | 'eu' | 'aunz';

export const PHONE_NUMBERS: Record<Region, { display: string; raw: string; label: string }> = {
  us:   { display: '(762) 701-6062',   raw: '+17627016062',  label: 'US / Canada' },
  eu:   { display: '+44 7463 587844',  raw: '+447463587844', label: 'Europe / UK' },
  aunz: { display: '+61 468 080 264',  raw: '+61468080264',  label: 'Australia / NZ' },
};

export function detectRegion(): Region {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz.startsWith('Australia/') || tz.startsWith('Pacific/Auckland') || tz.startsWith('Pacific/Chatham') || tz === 'NZ') {
      return 'aunz';
    }
    if (tz.startsWith('Europe/') || tz.startsWith('Atlantic/') || tz.startsWith('Africa/')) {
      return 'eu';
    }
  } catch {
    /* fallback */
  }
  return 'us';
}
