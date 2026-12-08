import React, { useState, useEffect } from 'react';
import {
  ResearchVideo,
  TestimonialHighlights,
  SharedFooter,
  LowCapitalStrategies,
  CreditCardQuiz,
  ConfirmationExitPopup,
  WindowsConfirmBlock,
  WarmCohortNudge,
  NextStepsList,
  ConfirmationFAQ,
  MobileConfirmStickyBar,
  ScrollToNextButton,
  PassionProductMethodSection,
  AcceleratorSection,
} from '../components/TrainingNewSections';
import { CheckCircle, Phone, Star, Shield, MessageSquare, AlertTriangle, ArrowDown, Check } from 'lucide-react';
import { MobileWalkthrough, useIsMobileViewport, type WalkthroughStep } from '../components/MobileWalkthrough';
import { getPersonalization, type Personalization } from '../lib/personalization';
import { useExperimentInit, useExperiment } from '../experiments/useExperiment';
import {
  AmazonAdsSocialProofChip,
  Within24hExpectationBlock,
  MutualFitMicroCopy,
  LowCapitalLaunchStatChip,
} from '../experiments/variants';
import {
  identifyUser,
  setPersonProperties,
  trackConfirmationPageViewed,
  trackContactSaved,
  trackEvent,
} from '../lib/posthog';
import { celebrateArrival } from '../lib/celebrate';
import { PrepChecklistProvider, usePrepChecklist } from '../context/PrepChecklistContext';
import {
  useScrollDepth,
  useDwellHeartbeat,
  usePhoneCopyTracking,
  useConfirmAppSwitch,
  useSproutvideoTracking,
} from '../lib/confirmationTracking';
import { markConfirmClicked } from '../lib/confirmFlow';
import { syncContactTimezone } from '../lib/syncTimezone';
import { syncContactUtms } from '../lib/syncUtm';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import { getSetterPhone } from '../lib/setterPhones';
import { getCoachByOwnerName } from '../lib/coaches';

/* ─────────────────── region & platform detection ─────────────────── */

type Region = 'us' | 'eu' | 'aunz';

const PHONE_NUMBERS: Record<Region, { display: string; raw: string; label: string }> = {
  us:   { display: '(762) 701-6062',    raw: '+17627016062',  label: 'USA / Canada' },
  eu:   { display: '+44 7463 587844',   raw: '+447463587844', label: 'UK / Europe' },
  aunz: { display: '+61 468 080 264',   raw: '+61468080264',  label: 'Australia / NZ' },
};

function detectRegion(): Region {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz.startsWith('Australia/') || tz.startsWith('Pacific/Auckland') || tz.startsWith('Pacific/Chatham') || tz === 'NZ') {
      return 'aunz';
    }
    if (tz.startsWith('Europe/') || tz.startsWith('Atlantic/') || tz.startsWith('Africa/')) {
      return 'eu';
    }
  } catch {
    // fallback
  }
  return 'us';
}

type Platform = 'ios' | 'android' | 'windows' | 'mac' | 'desktop';

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows NT/i.test(ua)) return 'windows';
  // Mac handles sms:// natively via Messages; everything else (Linux,
  // ChromeOS, unknown) can't open sms:// at all and needs the QR
  // fallback. 'desktop' here means "non-Mac desktop that needs QR."
  if (/Mac OS X|Macintosh/.test(ua)) return 'mac';
  return 'desktop';
}

// Needs the QR / self-report block (sms:// won't work in-browser).
function needsQrFallback(platform: Platform): boolean {
  return platform === 'windows' || platform === 'desktop';
}

/* vCard 3.0:
   - FN: is the display name (what iOS/Android Contacts shows)
   - N:  is the structured name used for sorting (last;first;...)
   We put "(Travis' coach)" in the surname slot so iOS's
   sort-by-last-name groups the coach near Travis-related contacts,
   while the FN drives the actual displayed contact card label.
   Curly apostrophe (U+2019) used to match the brand styling.
   firstName parameter lets the vCard reflect the actual setter who
   owns the booking (Robin / Caeden / etc.) rather than hard-coding
   one name across the whole setter rotation. */
function generateVCard(phone: string, firstName: string): string {
  const safeName = (firstName || 'Coach').replace(/[;,\n]/g, '');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:(Travis’ coach);${safeName};;;`,
    `FN:${safeName} (Travis’ coach)`,
    `TEL;TYPE=CELL:${phone}`,
    'EMAIL:travis@travismarziani.com',
    'NOTE:Save this contact so you recognize the number when we call.',
    'END:VCARD',
  ].join('\n');
}

function downloadVCard(phone: string, firstName: string) {
  const vcf = generateVCard(phone, firstName);
  const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = (firstName || 'Coach').replace(/[^A-Za-z0-9]/g, '');
  a.download = `${safeName}-Travis-Coach.vcf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ───────────────────── setter-specific sections ──────────────────── */

function StepProgressBar() {
  return (
    <div className="bg-white border-b border-gray-100">
      <div className="max-w-4xl mx-auto px-4 py-3">
        <div className="flex items-center justify-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-green-500 flex items-center justify-center">
              <CheckCircle className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Booked</span>
          </div>
          <div className="w-12 h-0.5 bg-gradient-to-r from-green-500 to-orange-500" />
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-orange-500 flex items-center justify-center text-white text-xs font-bold ring-4 ring-orange-100">
              2
            </div>
            <span className="text-xs font-bold text-orange-600 uppercase tracking-wider">Prepare</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// Module-scoped guard so the "you've arrived" confetti fires once
// per session even when the banner re-mounts (e.g. visitor steps
// back to step 0 in the walkthrough). Matches the closer pattern.
let setterArrivalCelebrated = false;

function SetterConfirmationBanner({
  firstName,
  onSaved,
  compact = false,
  travisHistory,
}: {
  firstName: string;
  onSaved: () => void;
  compact?: boolean;
  travisHistory?: import('../lib/personalization').TravisHistory;
}) {
  const [region, setRegion] = useState<Region>('us');
  const [platform, setPlatform] = useState<Platform>('desktop');
  const [saved, setSaved] = useState(false);
  const { markDone, completed } = usePrepChecklist();

  // Cycle-1 experiment variants
  const vNewProof    = useExperiment('setter-new-amazon-ads-chip');
  const vKnown24h    = useExperiment('setter-known-within-24h');
  const vHighMutual  = useExperiment('setter-high-capital-mutual-fit');

  // Setter identity comes from the ?owner= URL param that
  // /bookacall sets after the OnceHub booking (host_name from the
  // booking.scheduled payload). Falls back to a generic default so
  // old links / direct hits still work.
  const ownerName = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    try { return new URLSearchParams(window.location.search).get('owner') || ''; }
    catch { return ''; }
  }, []);

  useEffect(() => {
    setRegion(detectRegion());
    setPlatform(detectPlatform());
  }, []);

  // First-load celebration in walkthrough mode: a small confetti
  // sprinkle after the check badge has animated in, so the visitor
  // gets a "boom, you're in" arrival moment when the walkthrough
  // first opens. Mirrors the closer page exactly.
  useEffect(() => {
    if (!compact) return;
    if (setterArrivalCelebrated) return;
    setterArrivalCelebrated = true;
    const t = setTimeout(() => celebrateArrival(), 320);
    return () => clearTimeout(t);
  }, [compact]);

  // Phone + coach now resolved from the booking owner. Falls back
  // to regional default (regionPhone.ts PHONE_NUMBERS) when the
  // owner isn't mapped or has no entry for this region.
  const phone = getSetterPhone(ownerName, region);
  const resolvedSetter = getCoachByOwnerName(ownerName);
  const coachFirstName = resolvedSetter?.firstName || 'Caeden';
  const isMobile = platform === 'ios' || platform === 'android';

  usePhoneCopyTracking(phone.display, 'setter', region);
  const armAppSwitch = useConfirmAppSwitch('setter');

  const handleSave = () => {
    downloadVCard(phone.raw, coachFirstName);
    trackContactSaved(region, platform);
    setSaved(true);
    onSaved();
  };

  const handleConfirmText = () => {
    trackEvent('setter_confirm_text_clicked', {
      region,
      platform,
      coach_first_name: coachFirstName,
    });
    setPersonProperties({
      coach_first_name: coachFirstName,
      confirmed_via: 'sms',
      last_platform: platform,
    });
    armAppSwitch('sms', coachFirstName);
    markConfirmClicked();
    markDone('microAsk');
  };

  const handleRegionOverride = (r: Region) => {
    setRegion(r);
    trackEvent('wrong_region_clicked', { faq_location: 'setter', from: region, to: r });
  };

  const smsBody = encodeURIComponent(`Hi Coach ${coachFirstName}, YES, confirming my call${firstName ? ` - ${firstName}` : ''}`);

  // Walkthrough success morph swaps in after the user has tapped a
  // confirm button - replaces the buttons + 12-hour warning + region
  // selector with a clear "now tap Next" CTA. Mirrors closer behavior.
  const showSuccessMorph = compact && completed.microAsk;

  return (
    <div className="bg-gradient-to-b from-orange-50/60 via-amber-50/30 to-white border-b border-orange-100/60">
      <div className={`max-w-3xl mx-auto px-4 text-center ${compact ? 'pt-6 pb-6' : 'pt-10 pb-10 md:pt-14 md:pb-14'}`}>
        {/* Compact "CONFIRMED" stamp pill - sets the tone at top.
            Setter banner is post-form-fill but pre-call-scheduled,
            so the wording is "Application Received" not "Booked". */}
        {compact && (
          <div className="inline-flex items-center gap-1.5 bg-green-100 text-green-800 text-[10px] font-black uppercase tracking-[0.2em] px-3 py-1 rounded-full mb-3 border border-green-300 animate-booked-stamp-in shadow-sm">
            <Check className="w-3 h-3" strokeWidth={3} />
            Application Received
          </div>
        )}

        {/* Checkmark badge - pops in on mount with a single ring ripple */}
        <div className={`relative inline-flex items-center justify-center ${compact ? 'mb-4' : 'mb-6'}`}>
          <span className="absolute inset-0 rounded-full animate-confirm-check-ring" aria-hidden="true" />
          <div className={`relative inline-flex items-center justify-center rounded-full bg-green-100 border-2 border-green-300 animate-confirm-check-in ${compact ? 'w-14 h-14' : 'w-16 h-16 md:w-20 md:h-20'}`}>
            <CheckCircle className={`text-green-600 ${compact ? 'w-7 h-7' : 'w-8 h-8 md:w-10 md:h-10'}`} strokeWidth={2.5} />
          </div>
        </div>

        <h1 className={`font-black text-gray-900 tracking-tight leading-[1] ${compact ? 'text-3xl mb-3 animate-banner-rise-1' : 'text-4xl md:text-6xl lg:text-7xl mb-4'}`}>
          {firstName ? `You're In, ${firstName}.` : "You're In."}
        </h1>

        <p className={`text-gray-700 max-w-2xl mx-auto mb-3 leading-snug ${compact ? 'text-base animate-banner-rise-2' : 'text-lg md:text-2xl'}`}>
          We'll be calling you from{' '}
          <span className="font-bold text-gray-900">{phone.display}</span>.
        </p>
        {/* "Save Ibrahim" line is desktop-only in compact mode -
            redundant on mobile where save-to-contacts button is right below */}
        {!compact && (
          <p className="text-sm md:text-base text-gray-500 mb-10">
            Save it as <span className="font-bold text-gray-700">"Ibrahim (Travis’ coach)"</span> so you know it's us when we call.
          </p>
        )}

        {showSuccessMorph ? (
          /* Success morph - shown after the user has tapped Confirm */
          <div className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-300 rounded-2xl p-6 shadow-sm animate-confirm-check-in">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-green-500 mb-3 shadow-md shadow-green-500/30">
              <Check className="w-8 h-8 text-white" strokeWidth={3} />
            </div>
            <p className="text-2xl font-black text-green-900 mb-2 leading-tight">
              You're Confirmed!
            </p>
            <p className="text-sm text-green-800 leading-relaxed mb-5 max-w-xs mx-auto">
              We got it. Now tap <span className="font-black text-orange-600">Next</span> below to start your prep walkthrough.
            </p>
            <div className="flex justify-center">
              <div className="inline-flex flex-col items-center gap-0.5 text-orange-500">
                <ArrowDown className="w-6 h-6 animate-point-down" strokeWidth={3} />
              </div>
            </div>
          </div>
        ) : (
        /* Micro-ask: confirm via text */
        <div className={`bg-white border-2 border-gray-200 rounded-2xl shadow-sm ${compact ? 'p-5 animate-banner-rise-3' : 'p-6 md:p-7'}`}>
          <WarmCohortNudge travisHistory={travisHistory} location="setter" />
          {/* Cycle-1 above-CTA inserts, each gated by the experiment hook */}
          {vNewProof?.id === 'proof-chip' && <AmazonAdsSocialProofChip location="setter" />}
          {vKnown24h?.id === 'within-24h' && <Within24hExpectationBlock location="setter" />}
          <p className="text-base md:text-lg font-bold text-gray-900 mb-4 max-w-lg mx-auto">
            {needsQrFallback(platform)
              ? "To confirm you'll be available for the call:"
              : "To confirm you'll be available for the call, tap the button below and hit send:"}
          </p>
          {vHighMutual?.id === 'mutual-fit' && <MutualFitMicroCopy location="setter" />}

          {needsQrFallback(platform) ? (
            <WindowsConfirmBlock
              phoneDisplay={phone.display}
              phoneRaw={phone.raw}
              smsBody={smsBody}
              region={region}
              location="setter"
            />
          ) : (
            <div className="flex items-stretch justify-center max-w-lg mx-auto">
              <a
                href={`sms:${phone.raw}?&body=${smsBody}`}
                onClick={handleConfirmText}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm md:text-base transition-colors shadow-md cursor-pointer active:scale-[0.98] ${completed.microAsk ? '' : 'animate-confirm-pulse-blue'}`}
              >
                <MessageSquare className="w-4 h-4" />
                Confirm via Text
              </a>
            </div>
          )}

          <div className="mt-5 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-left max-w-lg mx-auto">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" strokeWidth={2.25} />
            <p className="text-sm text-gray-800 leading-snug">
              <span className="font-bold text-red-600">NOTE:</span> If we don't see your "Yes" RSVP within 12 hours, we cancel the slot and pass it to someone on the waitlist. We only get on calls with people who actually show up.
            </p>
          </div>

          <p className="text-xs text-gray-400 mt-4">
            Takes 10 seconds.{' '}
            <span className="text-gray-500">
              Wrong region?{' '}
              {(Object.keys(PHONE_NUMBERS) as Region[]).filter(r => r !== region).map((r, i) => (
                <span key={r}>
                  {i > 0 && <span className="text-gray-300">/</span>}{' '}
                  <button
                    onClick={() => handleRegionOverride(r)}
                    className="text-orange-500 hover:text-orange-700 underline underline-offset-2 cursor-pointer"
                  >
                    {PHONE_NUMBERS[r].label}
                  </button>
                </span>
              ))}
            </span>
          </p>
        </div>
        )}

        {/* Transition text - hidden in walkthrough mode because the
            walkthrough itself is the "next thing to do". */}
        {!compact && (
          <p className="text-xs md:text-sm font-bold text-gray-500 uppercase tracking-[0.15em] mt-10 mb-5">
            Then do these two things before your call ↓
          </p>
        )}

        {/* Secondary micro-ask: save contact (mobile only) */}
        {isMobile && (
          <div>
            {saved ? (
              <div className="inline-flex items-center gap-2 bg-green-50 border-2 border-green-300 rounded-xl px-5 py-3 text-green-800 font-bold text-sm">
                <CheckCircle className="w-5 h-5" />
                Ibrahim saved to your contacts.
              </div>
            ) : (
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl transition-colors shadow-md text-sm md:text-base cursor-pointer"
              >
                <Phone className="w-4 h-4" />
                Save Ibrahim to Contacts
              </button>
            )}
          </div>
        )}
        {!isMobile && (
          <div className="bg-white border border-orange-200 rounded-xl px-5 py-4 text-left max-w-md mx-auto">
            <p className="text-xs font-bold uppercase tracking-wider text-orange-700 mb-2">On your phone:</p>
            <ol className="text-sm text-gray-700 space-y-1 list-decimal list-inside">
              <li>Open Contacts</li>
              <li>Add <span className="font-mono font-bold">{phone.display}</span></li>
              <li>Save as <span className="font-bold">"Ibrahim (Travis’ coach)"</span></li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}

function SetterFinalCTA({ firstName }: { firstName: string }) {
  return (
    <div className="bg-gradient-to-br from-gray-950 via-slate-900 to-orange-950 py-14 md:py-20 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-orange-900/30 via-transparent to-transparent" />
      <div className="relative max-w-3xl mx-auto px-4 text-center">
        <h2 className="text-3xl md:text-5xl font-black text-white mb-4 tracking-tight">
          {firstName ? `${firstName}, you've taken the ` : "You've Already Taken the "}
          <span className="text-orange-400">Hardest Step</span>
        </h2>
        <p className="text-slate-300 text-lg md:text-xl mb-8 max-w-xl mx-auto leading-relaxed">
          Most people think about starting for months. Or years. You actually took action. Be ready when we call.
        </p>

        {/* Email check-in callout */}
        <div className="bg-white/5 backdrop-blur-sm border border-orange-400/40 rounded-2xl p-5 md:p-6 max-w-xl mx-auto mb-10 text-left">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center">
              <span className="text-orange-300 text-lg">📩</span>
            </div>
            <div className="flex-1">
              <p className="text-orange-300 text-xs font-bold uppercase tracking-wider mb-1">
                Check your email
              </p>
              <p className="text-white font-bold text-base md:text-lg leading-snug mb-2">
                Look for an email titled <span className="text-orange-300">"Please confirm: your Amazon strategy call"</span>
              </p>
              <p className="text-slate-400 text-sm leading-relaxed">
                It has important info for your call. Open it, read it, and you'll be ready to go.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-6 text-slate-400 text-sm">
          <span className="flex items-center gap-2"><Star className="w-4 h-4 text-orange-400" /> 14,000+ students taught</span>
          <span className="flex items-center gap-2"><CheckCircle className="w-4 h-4 text-green-400" /> Personalized strategy session</span>
          <span className="flex items-center gap-2"><Shield className="w-4 h-4 text-slate-400" /> No pressure, no obligation</span>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── main export ─────────────────────────── */

export function TrainingNewSetter() {
  const [p, setP] = useState<Personalization | null>(null);
  const [popupRegion, setPopupRegion] = useState<Region>('us');

  // Resolve the setter from the ?owner= URL param that /bookacall
  // forwards after the OnceHub booking. Falls back to generic
  // 'Coach' when the owner isn't mapped so direct hits still work.
  const ownerName = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    try { return new URLSearchParams(window.location.search).get('owner') || ''; }
    catch { return ''; }
  }, []);
  const resolvedSetter = getCoachByOwnerName(ownerName);

  useScrollDepth('setter');
  useDwellHeartbeat('setter');
  useSproutvideoTracking('setter');
  useExperimentInit({ page: 'setter' });

  useEffect(() => {
    setPopupRegion(detectRegion());

    const personalization = getPersonalization();
    setP(personalization);

    if (personalization.email) {
      identifyUser(personalization.email, {
        first_name: personalization.firstName,
        last_name: personalization.lastName,
      });
      // Fallback in case the /book page sync didn't fire (e.g. user
      // landed here from a saved link). Deduped by email+tz so it's
      // a no-op if Book.tsx already pushed.
      syncContactTimezone(personalization.email, 'setter_confirmation');
      // UTM fallback: sessionStorage from /bookacall is still alive on
      // this same domain. If the booking-page sync silently dropped
      // (e.g., HubSpot postMessage missed email), we still get the UTM.
      syncContactUtms(personalization.email, 'setter_confirmation');
    }
    setPersonProperties({
      region: personalization.region,
      reason: personalization.reason,
      situation: personalization.situation,
      travis_history: personalization.travisHistory,
      valued_feature: personalization.valuedFeature,
      capital: personalization.capital,
    });
    trackConfirmationPageViewed('setter', {
      region: personalization.region,
      reason: personalization.reason,
      situation: personalization.situation,
      capital: personalization.capital,
      travis_history: personalization.travisHistory,
    });
  }, []);

  const popupCoach = resolvedSetter?.firstName || 'Caeden';
  const popupPhoneRaw = getSetterPhone(ownerName, popupRegion).raw;
  const popupSmsBody = encodeURIComponent(
    `Hi Coach ${popupCoach}, YES, confirming my call${p?.firstName ? ` - ${p.firstName}` : ''}`
  );

  return (
    <PrepChecklistProvider>
      <SetterPageBody
        p={p}
        popupRegion={popupRegion}
        popupCoach={popupCoach}
        popupPhoneRaw={popupPhoneRaw}
        popupSmsBody={popupSmsBody}
      />
    </PrepChecklistProvider>
  );
}

/* ─── inner body lives inside PrepChecklistProvider so the walkthrough
       gate can read completed.microAsk to decide whether to prompt ─── */

interface SetterPageBodyProps {
  p: Personalization | null;
  popupRegion: Region;
  popupCoach: string;
  popupPhoneRaw: string;
  popupSmsBody: string;
}

function SetterPageBody({ p, popupRegion: _popupRegion, popupCoach, popupPhoneRaw, popupSmsBody }: SetterPageBodyProps) {
  const isMobile = useIsMobileViewport();
  const { completed } = usePrepChecklist();

  const firstName = p?.firstName || '';
  const isLowCapital = p?.capital === 'none' || p?.capital === 'save';
  const showCreditCard = isLowCapital && p?.region === 'usa';

  // Cycle-1: low-capital stat chip renders directly after ResearchVideo
  // when the experiment arm is active.
  const vLowCapitalChip = useExperiment('setter-low-capital-launch-stat');
  const showLowCapitalChip = vLowCapitalChip?.id === 'chip';
  const researchVideoWithChip = (
    <>
      <ResearchVideo travisHistory={p?.travisHistory} />
      {showLowCapitalChip && <LowCapitalLaunchStatChip location="setter" />}
    </>
  );

  /* Build the walkthrough step list. Same content components as
     desktop, just sliced into individually-paged steps. No coach
     step (setter doesn't know which closer the call will be with
     yet - that happens on the next page after the booking call).
     No NextStepsList step (the walkthrough IS the next steps). */
  const allSteps: (WalkthroughStep | null)[] = [
    {
      key: 'banner',
      label: 'Your Call',
      content: <SetterConfirmationBanner firstName={firstName} onSaved={() => {}} compact travisHistory={p?.travisHistory} />,
      gate: {
        canAdvance: () => completed.microAsk,
        title: 'Have you confirmed your call yet?',
        body: 'We cancel slots that don\'t reply YES within 12 hours. Tap "Confirm via Text" above so we know you\'re coming.',
        stayLabel: 'Go back and confirm',
        advanceLabel: 'I\'ll do it later',
      },
    },
    { key: 'research', label: 'Research', content: researchVideoWithChip },
    { key: 'passion-product-method', label: 'The Method', content: <PassionProductMethodSection /> },
    { key: 'accelerator-overview', label: 'Accelerator', content: <AcceleratorSection /> },
    { key: 'faq', label: 'FAQ', content: <ConfirmationFAQ p={p} location="setter" /> },
    { key: 'typical-student-results', label: 'Students', content: <TestimonialHighlights p={p} /> },
    isLowCapital   ? { key: 'low-capital', label: 'Low Capital',  content: <LowCapitalStrategies p={p} /> } : null,
    showCreditCard ? { key: 'credit',      label: 'Credit Cards', content: <CreditCardQuiz p={p} /> }      : null,
    { key: 'final', label: "You're Ready", content: <SetterFinalCTA firstName={firstName} /> },
  ];
  const steps = allSteps.filter((s): s is WalkthroughStep => s !== null);

  if (isMobile) {
    return (
      <div className="min-h-screen bg-white text-gray-900">
        <MobileWalkthrough steps={steps} location="setter" />
        <LegalDisclaimer />
        <ConfirmationExitPopup
          location="setter"
          coachFirstName={popupCoach}
          phoneRaw={popupPhoneRaw}
          smsBody={popupSmsBody}
          travisHistory={p?.travisHistory}
        />
      </div>
    );
  }

  /* Desktop: keep the existing scroll-based layout with all the
     companion components (NextStepsList, MobileConfirmStickyBar,
     ScrollToNextButton) that complement a long scroll page. */
  return (
    <div className="min-h-screen bg-white text-gray-900">
      <SetterConfirmationBanner firstName={firstName} onSaved={() => {}} travisHistory={p?.travisHistory} />
      {researchVideoWithChip}
      <NextStepsList microAskLabel="Confirm via Text or WhatsApp (above)" />
      <PassionProductMethodSection />
      <AcceleratorSection />
      <ConfirmationFAQ p={p} location="setter" />
      <TestimonialHighlights p={p} />
      <LowCapitalStrategies p={p} />
      <CreditCardQuiz p={p} />
      <SetterFinalCTA firstName={firstName} />
      <SharedFooter />
      <LegalDisclaimer />
      <ConfirmationExitPopup
        location="setter"
        coachFirstName={popupCoach}
        phoneRaw={popupPhoneRaw}
        smsBody={popupSmsBody}
        travisHistory={p?.travisHistory}
      />
      <MobileConfirmStickyBar
        location="setter"
        coachFirstName={popupCoach}
        phoneRaw={popupPhoneRaw}
        smsBody={popupSmsBody}
      />
      <ScrollToNextButton location="setter" />
    </div>
  );
}
