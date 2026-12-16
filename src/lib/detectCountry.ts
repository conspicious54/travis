/* ───── client-side country detection ─────────────────────────────
   Fetches the visitor's country via a free no-auth IP-to-geo API
   (country.is - returns just IP + country code, no rate limit
   advertised) and caches in sessionStorage so we don't re-fetch
   on every page navigation.

   Returns the ISO 3166-1 alpha-2 country code (e.g. "US", "CA"),
   plus a human-readable country name when we can derive one.

   Used by the webinar opt-in so we can pass country to the Zapier
   webhook for downstream routing (ActiveCampaign for target
   markets, Mailchimp for everywhere else).
──────────────────────────────────────────────────────────────────── */

const STORAGE_KEY = 'pp_country_data';

export type Audience = 'target' | 'non_target';

/* ─── Target countries for webinar / list routing ─────────────────
   Anything in this set goes to the "target" audience bucket (which
   our Zapier webhook routes to ActiveCampaign). Anything else is
   "non_target" (routed to Mailchimp). Edit this list - and only
   this list - to change routing. No code changes needed elsewhere.
──────────────────────────────────────────────────────────────────── */
const TARGET_COUNTRIES = new Set([
  'US', // United States
  'CA', // Canada
  'GB', // United Kingdom
  'AU', // Australia
  'NZ', // New Zealand
  'IE', // Ireland
  'AE', // United Arab Emirates
  'IL', // Israel
  'QA', // Qatar
  'JP', // Japan
]);

export function classifyAudience(countryCode: string): Audience {
  if (!countryCode) return 'non_target';
  return TARGET_COUNTRIES.has(countryCode.toUpperCase()) ? 'target' : 'non_target';
}

/* ─── Region bucket for the application page ───────────────────────
   Collapses the ISO country code into one of five market buckets
   used by the Typeform application form (via ?region= in the URL):

     USA       - US only
     Canada    - CA only
     Europe    - the whole European list PLUS Israel, Qatar, UAE
                 (grouped there per business routing, not geography)
     Australia - AU, NZ, Japan
     Other     - every other real country code

   An unknown or empty code returns null: callers then send no region,
   so the Typeform asks the country question itself. (Before Dec 2026
   unknown became Other1, and since any region ending in "1" skips the
   country question, people whose lookup failed were never asked.)

   Only this list drives the bucket — adjust here and every page
   that reads region picks it up.
──────────────────────────────────────────────────────────────────── */
export type Region = 'USA1' | 'Canada1' | 'Europe1' | 'Australia1' | 'Other1';

const EUROPE_REGION = new Set([
  // Geographic Europe
  'AL','AD','AT','BY','BE','BA','BG','HR','CY','CZ','DK','EE','FI','FR',
  'DE','GR','HU','IS','IE','IT','XK','LV','LI','LT','LU','MT','MD','MC',
  'ME','NL','MK','NO','PL','PT','RO','RU','SM','RS','SK','SI','ES','SE',
  'CH','UA','GB','VA',
  // Routed to Europe per business rules, not geography
  'IL', 'QA', 'AE',
]);

const AUSTRALIA_REGION = new Set([
  'AU', 'NZ',
  // Japan routed to Australia per business rules
  'JP',
]);

export function countryToRegion(countryCode: string | null | undefined): Region | null {
  const code = (countryCode || '').toUpperCase().trim();
  if (!/^[A-Z]{2}$/.test(code) || code === 'XX') return null;
  if (code === 'US') return 'USA1';
  if (code === 'CA') return 'Canada1';
  if (EUROPE_REGION.has(code)) return 'Europe1';
  if (AUSTRALIA_REGION.has(code)) return 'Australia1';
  return 'Other1';
}

export interface CountryInfo {
  code: string;          // "US"
  name: string;          // "United States" (best-effort)
  audience: Audience;    // "target" | "non_target"
  source: 'cache' | 'api' | 'fallback';
}

// Minimal ISO code → English name map for the countries we actually
// route on. Anything outside this just keeps the ISO code as name.
const ISO_TO_NAME: Record<string, string> = {
  US: 'United States',
  CA: 'Canada',
  GB: 'United Kingdom',
  AU: 'Australia',
  NZ: 'New Zealand',
  IE: 'Ireland',
  DE: 'Germany',
  FR: 'France',
  ES: 'Spain',
  IT: 'Italy',
  NL: 'Netherlands',
  SE: 'Sweden',
  NO: 'Norway',
  DK: 'Denmark',
  FI: 'Finland',
  CH: 'Switzerland',
  AT: 'Austria',
  BE: 'Belgium',
  PT: 'Portugal',
  PK: 'Pakistan',
  IN: 'India',
  BD: 'Bangladesh',
  PH: 'Philippines',
  AE: 'United Arab Emirates',
  SA: 'Saudi Arabia',
  EG: 'Egypt',
  ZA: 'South Africa',
  NG: 'Nigeria',
  MX: 'Mexico',
  BR: 'Brazil',
  AR: 'Argentina',
  CL: 'Chile',
  CO: 'Colombia',
  JP: 'Japan',
  KR: 'South Korea',
  SG: 'Singapore',
  MY: 'Malaysia',
  ID: 'Indonesia',
  TH: 'Thailand',
  VN: 'Vietnam',
  CN: 'China',
  HK: 'Hong Kong',
  TW: 'Taiwan',
  IL: 'Israel',
  TR: 'Turkey',
  PL: 'Poland',
  CZ: 'Czech Republic',
  RO: 'Romania',
  UA: 'Ukraine',
  RU: 'Russia',
};

/** Synchronous cache peek — returns just the ISO country code, or
 *  null if nothing cached. Used by callers that need a dial-code
 *  default on first render without awaiting the API. */
export function readCachedCountryCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.code === 'string') return parsed.code;
  } catch { /* no-op */ }
  return null;
}

function readCache(): CountryInfo | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.code === 'string') {
      // Always recompute audience on read in case the target list
      // changed between page loads.
      return {
        code: parsed.code,
        name: parsed.name || parsed.code,
        audience: classifyAudience(parsed.code),
        source: 'cache',
      };
    }
  } catch { /* no-op */ }
  return null;
}

function writeCache(info: CountryInfo) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ code: info.code, name: info.name }));
  } catch { /* no-op */ }
}

let inflight: Promise<CountryInfo> | null = null;

/**
 * Resolve the visitor's country code + name. Cached for the session.
 * Returns a fallback {code: '', name: ''} if the lookup fails so the
 * caller never throws.
 */
export function getCountry(): Promise<CountryInfo> {
  const cached = readCache();
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const res = await fetch('https://api.country.is/', { cache: 'no-store' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as { country?: string };
      const code = (data.country || '').toUpperCase();
      if (!code || code.length !== 2) throw new Error('invalid_code');
      const info: CountryInfo = {
        code,
        name: ISO_TO_NAME[code] || code,
        audience: classifyAudience(code),
        source: 'api',
      };
      writeCache(info);
      return info;
    } catch (err) {
      return { code: '', name: '', audience: 'non_target' as const, source: 'fallback' as const };
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/* ─── Phone number as a backup for the region ──────────────────────
   When the IP lookup gives no country, the phone number's dialling
   code is the next best signal. Only a full international number
   ("+44…", "+1…") counts. +1 is split by area code: Canada, the
   non-US Caribbean (non-target), or the US. Anything we can't read
   returns null, so the Typeform asks the country question: never
   default to Other.
──────────────────────────────────────────────────────────────────── */
const CANADA_AREA_CODES = new Set([
  '204','226','236','249','250','257','263','289','306','343','354','365','367','368','382','387',
  '403','416','418','428','431','437','438','450','460','468','474','506','514','519','548','579',
  '581','584','587','600','604','613','639','647','672','683','705','709','742','753','778','780',
  '782','807','819','825','867','873','879','902','905','942',
]);
const NANP_NON_US_AREA_CODES = new Set([
  '242','246','264','268','284','345','441','473','649','658','664','721','758','767','784',
  '809','829','849','868','869','876',
]);
// Dialling code → ISO country. Longest prefix wins. Shared codes map to
// the country that decides the region (+44 GB, +7 RU, +39 IT).
const DIAL_TO_ISO: Record<string, string> = {
  '44':'GB','353':'IE','61':'AU','64':'NZ','81':'JP','49':'DE','33':'FR','31':'NL','32':'BE',
  '41':'CH','43':'AT','39':'IT','34':'ES','351':'PT','46':'SE','47':'NO','45':'DK','358':'FI',
  '354':'IS','352':'LU','356':'MT','357':'CY','30':'GR','48':'PL','420':'CZ','421':'SK','36':'HU',
  '40':'RO','359':'BG','385':'HR','386':'SI','381':'RS','387':'BA','382':'ME','389':'MK','355':'AL',
  '383':'XK','370':'LT','371':'LV','372':'EE','373':'MD','375':'BY','380':'UA','7':'RU','376':'AD',
  '377':'MC','378':'SM','423':'LI','972':'IL','974':'QA','971':'AE',
  '92':'PK','91':'IN','880':'BD','234':'NG','233':'GH','254':'KE','27':'ZA','20':'EG','212':'MA',
  '63':'PH','62':'ID','60':'MY','65':'SG','66':'TH','84':'VN','86':'CN','852':'HK','82':'KR',
  '966':'SA','965':'KW','973':'BH','968':'OM','962':'JO','961':'LB','90':'TR','98':'IR','93':'AF',
  '94':'LK','977':'NP','52':'MX','55':'BR','54':'AR','56':'CL','57':'CO','51':'PE','58':'VE',
  '256':'UG','255':'TZ','251':'ET','237':'CM','225':'CI','221':'SN','213':'DZ','216':'TN','218':'LY',
};

export function regionFromPhone(phone: string | null | undefined): Region | null {
  const raw = (phone || '').trim();
  if (!raw.startsWith('+')) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('1')) {
    if (digits.length !== 11) return null;
    const area = digits.slice(1, 4);
    if (CANADA_AREA_CODES.has(area)) return 'Canada1';
    if (NANP_NON_US_AREA_CODES.has(area)) return 'Other1';
    return 'USA1';
  }
  for (const len of [3, 2, 1]) {
    const iso = DIAL_TO_ISO[digits.slice(0, len)];
    if (iso) return countryToRegion(iso);
  }
  return null;
}

/** Region for the application form: IP country first, phone second,
    otherwise null (send no region, so the form asks). */
export function regionFor(countryCode: string | null | undefined, phone: string | null | undefined): Region | null {
  return countryToRegion(countryCode) ?? regionFromPhone(phone);
}
