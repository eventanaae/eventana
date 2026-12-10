import { useEffect, useRef, useState } from 'react';
import { SHOP_DRAWING_IDS, effectiveEventHours, serviceUnitPrice } from '@eventana/shared';
import { api, type CheckoutTotalPreview } from '../api';
import { trackInitiateCheckout } from '../attribution';
import { trackGoogleBeginCheckout } from '../googleTag';
import { toCart, type ScreenProps } from '../App';
import { C, Chip, Field, fredoka, money, Notice, PrimaryButton, timeLabel, isPreOrderCategory, dubaiToday, asciiDigits } from '../ui';
import { loadAccount, saveAccount, clearAccount, type Account } from '../account';
import { loadProfile } from '../profile';
import { MapPicker } from '../MapPicker';
import { svcName, emirateName } from '../serviceAr';
import { thName, pkgName } from '../pkgAr';
import { navBack, navState, syncHistory } from '../nav';
import { stepFor, trackPage } from '../pageTrack';
import { TermsSheet } from './Terms';
import { uaeMobile } from './ShopCheckout';
import { WhatsAppAsk } from '../WhatsAppAsk';

/* ---- Payment-method brand marks (small, recognisable, self-contained) ---- */
const brandBox: React.CSSProperties = {
  height: 21, padding: '0 7px', borderRadius: 5, background: '#fff',
  border: '1px solid #e7dbe2', display: 'inline-flex', alignItems: 'center',
  justifyContent: 'center', gap: 2, fontSize: 10, fontWeight: 900, lineHeight: 1,
};
function Visa() {
  return <span style={{ ...brandBox, color: '#1A1F71', fontStyle: 'italic', letterSpacing: '.4px' }}>VISA</span>;
}
function TwoCircles({ a, b }: { a: string; b: string }) {
  return (
    <span style={{ ...brandBox, padding: '0 6px' }}>
      <span style={{ width: 13, height: 13, borderRadius: '50%', background: a }} />
      <span style={{ width: 13, height: 13, borderRadius: '50%', background: b, marginLeft: -5, mixBlendMode: 'multiply' }} />
    </span>
  );
}
function Amex() {
  return <span style={{ ...brandBox, background: '#2E77BC', color: '#fff', border: 'none' }}>AMEX</span>;
}
function CardLogos() {
  return (
    <>
      <Visa />
      <TwoCircles a="#EB001B" b="#F79E1B" />
      <TwoCircles a="#0099DF" b="#ED0006" />
      <Amex />
    </>
  );
}
function ApplePayMark() {
  return (
    <span style={{ ...brandBox, color: '#000' }}>
      <svg viewBox="0 0 384 512" width="11" height="11" fill="currentColor">
        <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
      </svg>
      <span style={{ fontSize: 10.5, fontWeight: 800 }}>Pay</span>
    </span>
  );
}
function TabbyMark() {
  return <span style={{ ...brandBox, background: '#c2f5e1', color: '#0a3d2a', border: 'none', letterSpacing: '.2px' }}>tabby</span>;
}
function TamaraMark() {
  return <span style={{ ...brandBox, background: 'linear-gradient(90deg,#ff7aa8,#8a5cf6)', color: '#fff', border: 'none', letterSpacing: '.2px' }}>tamara</span>;
}

/** Placement photos are offered only for items actually in the booking. */
const PHOTO_ROWS: Array<{ key: string; label: string; match: RegExp }> = [
  { key: 'backdrop', label: 'Main Backdrop', match: /backdrop/i },
  { key: 'inflatable', label: 'Inflatable', match: /castle|bubble|slide|football|inflatable/i },
  { key: 'welcome', label: 'Welcoming Stand', match: /welcom/i },
  { key: 'tables', label: 'Tables & Chairs', match: /table/i },
  { key: 'stations', label: 'Food Stations', match: /station|popcorn|cotton|fountain|nachos|burger|pancake|corn|ice cream|slush|hot dog/i },
];

export function Checkout({
  catalogue,
  draft,
  update,
  quote,
  quoteError,
  retryQuote,
  go,
  startBuild,
  onOrder,
  t,
  lang,
}: ScreenProps & {
  onOrder: (
    orderId: string,
    embedUrl?: string | null,
    token?: string,
    stripe?: { clientSecret: string; publishableKey: string },
  ) => void;
}) {
  const [times, setTimes] = useState<Array<{ value: string; allowed: boolean }>>([]);
  const [paying, setPaying] = useState(false);
  // The current checkout attempt's idempotency key (see pay()).
  const attemptRef = useRef<{ fp: string; key: string } | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Wizard: one topic per step (1..6). Switching the index keeps all draft +
  // local state mounted, so going Back never loses what the customer typed.
  // The step is also mirrored to sessionStorage so leaving checkout to add an
  // item from the catalogue (which unmounts this screen) and coming back lands
  // the customer on the SAME step — not thrown back to step 1. Cleared on a
  // placed order and on reset(), so a brand-new booking still starts at step 1.
  // Restore the saved step / typed details ONLY when returning from a mid-checkout
  // trip to the catalogue (the "Add more items" button sets ev_co_resume). A fresh
  // checkout in the same session starts clean — so one customer's details never
  // resurface for the next. One-shot: the flag is consumed on mount.
  const [resuming] = useState(() => {
    try { const f = sessionStorage.getItem('ev_co_resume') === '1'; if (f) sessionStorage.removeItem('ev_co_resume'); return f; } catch { return false; }
  });
  const [step, setStep] = useState(() => {
    if (!resuming) return 1;
    try { const s = Number(sessionStorage.getItem('ev_co_step')); if (s >= 1 && s <= 6) return s; } catch { /* ignore */ }
    return 1;
  });
  useEffect(() => {
    try { sessionStorage.setItem('ev_co_step', String(step)); } catch { /* ignore */ }
  }, [step]);
  // Each wizard step is its own browser-history entry, so the phone's Back
  // button goes from step 3 to step 2 (not out of the site). On mount the
  // checkout entry is updated in place — a fresh checkout that starts at step 1
  // must not stack on top of an older step-4 entry.
  const stepSynced = useRef(false);
  useEffect(() => {
    const first = !stepSynced.current;
    stepSynced.current = true;
    syncHistory('checkout', step, { replace: first && navState()?.evS === 'checkout' });
    trackPage('/app/checkout', stepFor('checkout', step));
  }, [step]);

  const [account, setAccount] = useState<Account | null>(() => loadAccount());
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');

  // Savings: promo code, store credit, point redemption.
  const [rewards, setRewards] = useState<Awaited<ReturnType<typeof api.rewards>> | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<{ code: string; amountFils: number; freeDelivery: boolean } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  // A discount code the customer has available but may not know about — surfaced
  // right above the code field, validated against THIS cart so it only shows when
  // it would actually apply.
  const [suggest, setSuggest] = useState<{ code: string; amountFils: number; freeDelivery: boolean } | null>(null);
  const [useCredit, setUseCredit] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState(false);
  const [custBusy, setCustBusy] = useState(false);
  const [refBusy, setRefBusy] = useState(false);

  const addCustFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCustBusy(true);
    try {
      let urls = [...draft.customization.refImages];
      for (const f of Array.from(files).slice(0, 3 - urls.length)) {
        const url = await api.uploadThemeRef(f);
        urls = [...urls, url].slice(0, 3);
        update({ customization: { refImages: urls, wantDraw: false } });
      }
    } catch {
      /* surfaced by the disabled Pay hint */
    } finally {
      setCustBusy(false);
    }
  };

  // Optional customer inspiration photos → the team sees them on the booking.
  // Modelled on addCustFiles but writes to draft.referenceImages (cap 6).
  const addRefFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setRefBusy(true);
    try {
      let urls = [...(draft.referenceImages ?? [])];
      for (const f of Array.from(files).slice(0, 6 - urls.length)) {
        const url = await api.uploadThemeRef(f);
        urls = [...urls, url].slice(0, 6);
        update({ referenceImages: urls });
      }
    } catch {
      /* optional — a failed upload just leaves the list unchanged */
    } finally {
      setRefBusy(false);
    }
  };
  // Guest contact details — also mirrored to sessionStorage (minus the password,
  // which is never stored) so a trip to the catalogue and back doesn't force the
  // customer to retype their name/email/phone. Restored on mount, cleared on a
  // placed order and on reset().
  const [reg, setReg] = useState<{ name: string; email: string; phone: string; backupPhone: string; password: string; referralCode: string }>(() => {
    const base = { name: loadProfile()?.name ?? '', email: '', phone: '', backupPhone: '', password: '', referralCode: '' };
    if (resuming) {
      try {
        const raw = sessionStorage.getItem('ev_co_reg');
        if (raw) return { ...base, ...(JSON.parse(raw) as Partial<typeof base>), password: '' };
      } catch { /* ignore */ }
    }
    return base;
  });
  useEffect(() => {
    try {
      sessionStorage.setItem('ev_co_reg', JSON.stringify({
        name: reg.name, email: reg.email, phone: reg.phone, backupPhone: reg.backupPhone, referralCode: reg.referralCode,
      }));
    } catch { /* ignore */ }
  }, [reg]);
  // Guest checkout is the default; creating an account (for points + a next-
  // booking voucher) is opt-in.
  const [wantAccount, setWantAccount] = useState(false);
  // Visual payment choice. Both Card and Apple Pay settle through the same live
  // wallet rail (Ziina), which presents the chosen method on its secure page.
  const [payChoice, setPayChoice] = useState<'card' | 'applepay' | 'tabby' | 'tamara'>('applepay');
  // Owner, 9 Dec: a full-payment-only offer never stays on Tabby / Tamara.
  useEffect(() => {
    if (draft.offerFullPaymentOnly && (payChoice === 'tabby' || payChoice === 'tamara')) setPayChoice('applepay');
  }, [draft.offerFullPaymentOnly, payChoice]);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);

  const forgotPassword = async () => {
    if (!emailOk) { setAuthError(t('checkout.forgotEmail')); return; }
    setAuthError(null);
    try { await api.forgotPassword(reg.email.trim()); } catch { /* never reveal */ }
    setForgotMsg(t('checkout.forgotSent'));
  };

  // The booking captures who the party is FOR, separately from the account
  // holder, with wording that fits the celebration.
  const forKeys = ['kids', 'graduation', 'bride', 'baby', 'gender', 'adult'];
  const eventForLabel = t(`checkout.for.${forKeys.includes(draft.celebrationType) ? draft.celebrationType : 'default'}`);

  // The chosen theme (a catalogue theme, or a custom-theme request) so it's
  // visible at checkout — resolved once and shown in Step 1 and the summary.
  const chosenTheme = draft.themeId ? catalogue.themes.find((th) => th.id === draft.themeId) : null;
  const themeName = chosenTheme
    ? thName(chosenTheme.id, chosenTheme.name, lang === 'ar')
    : (draft.customTheme ? (lang === 'ar' ? 'ثيم مخصص' : 'Custom theme') : null);

  const emailOk = /.+@.+\..+/.test(reg.email.trim());
  // Validate the contact + backup as real UAE mobiles (same rule as the shop /
  // profile flows), and require them to differ — this data feeds the driver &
  // ops WhatsApp/callbacks, so "123456" or a duplicated number must be rejected.
  const phoneN = uaeMobile(reg.phone);
  const backupN = uaeMobile(reg.backupPhone);
  // Backup phone is OPTIONAL — most people have one number, and forcing a
  // second, different one silently disabled Pay and was the #1 reason bookings
  // stalled at the last step. If a backup IS typed, it must be a real UAE
  // mobile that differs from the first; if it's blank, that's fine.
  const backupOk = !reg.backupPhone.trim() || (Boolean(backupN) && backupN !== phoneN);
  // A single name is fine ("Noor", "Sara") — we don't reject real names anymore;
  // we just need something to call the customer by.
  // Owner, 9 Dec: the booking needs a two-part name (first + family name).
  const nameOk = reg.name.trim().split(/\s+/).filter((w) => w.replace(/[^\p{L}]/gu, '').length >= 2).length >= 2;
  const nameHint = reg.name.trim().length > 0 && !nameOk;
  // Guest details needed to book: a name, a valid email and one valid UAE
  // mobile. If they opt into an account, a password is needed too.
  const guestReady =
    nameOk && emailOk && Boolean(phoneN) && backupOk &&
    (!wantAccount || reg.password.length >= 6);
  const loginReady = emailOk && reg.password.length >= 1;

  const submitAuth = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const acc =
        authMode === 'register'
          ? await api.register({
              name: reg.name.trim(),
              email: reg.email.trim(),
              phone: reg.phone.trim(),
              password: reg.password,
              referralCode: reg.referralCode.trim() || undefined,
            })
          : await api.login({ email: reg.email.trim(), password: reg.password });
      saveAccount(acc);
      setAccount(acc);
    } catch (e: any) {
      setAuthError(
        e?.body?.error === 'claim_email_sent'
          ? t('auth.claimSent')
          : e?.body?.message ?? e?.message ?? t('checkout.authError'),
      );
    } finally {
      setAuthBusy(false);
    }
  };

  /**
   * First free slot. The app opens on a plausible default (next Saturday,
   * 5 PM); when the server's quote says something in this cart is already
   * booked then, and the customer has not picked a date or time yet, look
   * ahead with the same quote endpoint for the first day and start time where
   * nothing is booked, no rule blocks the booking and no urgent surcharge
   * applies, and pre-select it. Availability itself is untouched: every probe
   * is an ordinary server quote, and the customer can still pick any date.
   */
  const reviewPkg = draft.packageId ? catalogue.packages.find((p) => p.id === draft.packageId) : null;
  const reviewPkgName = reviewPkg ? pkgName(reviewPkg.id, reviewPkg.name, lang === 'ar') : null;
  const [slotSearch, setSlotSearch] = useState<'searching' | 'moved' | null>(null);
  const slotTriedRef = useRef(false);
  useEffect(() => {
    if (step !== 3 || draft.eventDateChosen || slotTriedRef.current) return;
    if (!quote?.unavailable?.length) return;
    slotTriedRef.current = true;
    let alive = true;
    setSlotSearch('searching');
    const allowed = times.length ? times.filter((x) => x.allowed).map((x) => x.value) : catalogue.startTimes;
    const order = [
      ...(draft.startTime && allowed.includes(draft.startTime) ? [draft.startTime] : []),
      ...allowed.filter((x) => x !== draft.startTime),
    ];
    const base = toCart(draft);
    // Only the date/time problems count here: a missing pin or address is the
    // same on every date and is dealt with on its own step.
    const TIME_PROBLEMS = new Set(['too_soon', 'item_needs_lead', 'end_after_midnight', 'unavailable', 'missing_date', 'missing_time']);
    const free = (q: { unavailable?: string[]; problems: Array<{ code: string }>; lines: Array<{ kind: string }> }) =>
      !q.unavailable?.length && !q.problems.some((p) => TIME_PROBLEMS.has(p.code)) && !q.lines.some((l) => l.kind === 'surcharge');
    (async () => {
      for (let day = 1; day <= 21 && alive; day++) {
        const date = dubaiToday(day);
        // All start times of one day at once; the first free one in order wins.
        const results = await Promise.all(
          order.map((time) =>
            api
              .quote({ ...base, eventDate: date, startTime: time }, draft.offerToken, draft.provider, { probe: true })
              .then((q) => (free(q) ? time : null))
              .catch(() => null),
          ),
        );
        const time = results.find((x): x is string => Boolean(x));
        if (time && alive) {
          update({ eventDate: date, startTime: time });
          setSlotSearch('moved');
          return;
        }
      }
      if (alive) setSlotSearch(null);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, quote, draft.eventDateChosen]);
  // Once the customer picks a date or time themselves, the note goes.
  useEffect(() => { if (draft.eventDateChosen) setSlotSearch(null); }, [draft.eventDateChosen]);

  useEffect(() => {
    // Ask only for start times that finish before midnight for THIS cart's real
    // length (6h for a decor/inflatable/machine build, else the standard 4h) —
    // otherwise late slots show as available and only get blocked at Pay.
    const cart = {
      packageId: draft.packageId ?? null,
      services: Object.entries(draft.services).map(([serviceId, quantity]) => ({ serviceId, quantity: Number(quantity) })),
    };
    // Pass the live catalogue services so a runtime-created 6h-category service
    // reflects the right party length here too (not the static seed's 4h).
    const svcMap = new Map((catalogue.services ?? []).map((s: any) => [s.id, s]));
    const hrs = effectiveEventHours(cart, catalogue.rules as any, svcMap);
    api.startTimes(hrs).then((r) => {
      setTimes(r);
      // If the chosen start time is no longer allowed (e.g. the cart grew to a
      // 6-hour window), clear it so a stale/greyed selection isn't submitted.
      if (draft.startTime && r.some((x) => x.value === draft.startTime && !x.allowed)) update({ startTime: null });
    }).catch(() => setTimes([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.packageId, JSON.stringify(draft.services)]);

  // Keep the ACTUAL provider (what pay() sends) aligned with the VISIBLE payment
  // radio (payChoice). A saved draft defaults provider to 'tabby', but the radio
  // defaults to Apple Pay — so a customer who accepts the pre-selected Apple Pay
  // and just taps Pay, without ever tapping a row, used to be sent into Tabby's
  // pay-in-4 (wrong rail, and the BNPL-excluded discount made the total disagree
  // too). Derive provider from payChoice the same way tapping a row does
  // (card/Apple Pay → the Stripe wallet rail; Tabby/Tamara → themselves), and
  // fall back to a live wallet if the chosen method isn't currently enabled.
  useEffect(() => {
    const pms = catalogue.paymentMethods;
    if (!pms.length) return;
    const want = (payChoice === 'tabby' || payChoice === 'tamara') ? payChoice : walletName;
    const live = pms.some((p) => p.name === want)
      ? want
      : (pms.find((p) => p.name === 'ziina')?.name ?? pms.find((p) => p.name === 'stripe')?.name ?? pms[0].name);
    if (live && live !== draft.provider) update({ provider: live });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payChoice, catalogue.paymentMethods, draft.provider]);

  // Load the customer's rewards balance once signed in (for credit + points).
  useEffect(() => {
    if (account) api.rewards().then(setRewards).catch(() => setRewards(null));
    else { setRewards(null); setUseCredit(false); setRedeemPoints(false); }
  }, [account]);

  const subtotalFils = quote?.totalFils ?? 0;
  const deliveryFils = quote?.deliveryFils ?? 0;

  // Discounts the customer chose at pay (promo / credit / points). The SERVER
  // decides what is charged: unless the owner allows stacking, only the single
  // biggest discount applies — the Build-Your-Own 15% included. We show the
  // server's own figure (same code as checkout, via /api/promo/check) and, until
  // it arrives, a local estimate that follows the SAME no-stacking rule — never
  // a stacked total lower than what will be charged.
  const MIN_PAYABLE = 500;
  const allowStacking = Boolean((catalogue.rules as { allowDiscountStacking?: boolean } | undefined)?.allowDiscountStacking);
  const byoFils = quote?.discountUnlocked ? Math.max(0, quote.discountFils) : 0;
  const local = (() => {
    const out = { promoFils: 0, freeDeliveryFils: 0, creditFils: 0, pointsFils: 0, droppedByo: false };
    if (allowStacking) {
      // Stacking allowed: promo → free delivery → credit → points, each capped
      // so at least AED 5 stays payable (the server's stacking order).
      let remaining = subtotalFils;
      out.promoFils = promo ? Math.min(promo.amountFils, Math.max(0, remaining - MIN_PAYABLE)) : 0;
      remaining -= out.promoFils;
      out.freeDeliveryFils = promo?.freeDelivery ? Math.min(deliveryFils, Math.max(0, remaining - MIN_PAYABLE)) : 0;
      remaining -= out.freeDeliveryFils;
      out.creditFils = useCredit && rewards ? Math.min(rewards.creditFils, Math.max(0, remaining - MIN_PAYABLE)) : 0;
      remaining -= out.creditFils;
      out.pointsFils = redeemPoints && rewards ? Math.min(rewards.redeemableFils, Math.max(0, remaining - MIN_PAYABLE)) : 0;
      return out;
    }
    // No stacking: the single biggest of BYO / promo (+ its free delivery) /
    // points / credit wins; everything else is left off.
    const fullRoom = Math.max(0, subtotalFils - MIN_PAYABLE);
    const promoAmt = promo ? Math.min(promo.amountFils, fullRoom) : 0;
    const promoDel = promo?.freeDelivery && promoAmt > 0 ? Math.min(deliveryFils, Math.max(0, fullRoom - promoAmt)) : 0;
    const promoValue = promoAmt > 0 ? promoAmt + promoDel : 0;
    const pointsValue = redeemPoints && rewards ? Math.min(rewards.redeemableFils, fullRoom) : 0;
    const creditValue = useCredit && rewards ? Math.min(rewards.creditFils, fullRoom) : 0;
    const best = Math.max(byoFils, promoValue, pointsValue, creditValue);
    if (best <= 0 || best === byoFils) return out;
    if (promoValue === best) { out.promoFils = promoAmt; out.freeDeliveryFils = promoDel; }
    else if (pointsValue === best) out.pointsFils = pointsValue;
    else out.creditFils = creditValue;
    out.droppedByo = byoFils > 0;
    return out;
  })();

  // The server's figure for exactly these inputs (ignored once inputs change).
  // A guest's email decides whether a personal (win-back) code is theirs.
  const guestEmail = !account && emailOk ? reg.email.trim() : '';
  const previewKey = JSON.stringify([toCart(draft), draft.provider, draft.offerToken ?? null, promo?.code ?? null, useCredit, redeemPoints, subtotalFils, Boolean(account), guestEmail]);
  const [serverTotal, setServerTotal] = useState<{ key: string; v: CheckoutTotalPreview } | null>(null);
  useEffect(() => {
    if (!quote || subtotalFils <= 0) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .previewTotal({ cart: toCart(draft), provider: draft.provider, offerToken: draft.offerToken, promoCode: promo?.code ?? null, useCredit, redeemPoints, email: guestEmail })
        .then((r) => { if (alive && r.final) setServerTotal({ key: previewKey, v: r.final }); })
        .catch(() => { /* keep the local estimate */ });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, Boolean(quote)]);
  const srv = serverTotal && serverTotal.key === previewKey ? serverTotal.v : null;

  const promoFils = srv ? srv.promoFils : local.promoFils;
  const freeDeliveryFils = srv ? srv.freeDeliveryFils : local.freeDeliveryFils;
  const creditFils = srv ? srv.creditFils : local.creditFils;
  const pointsFils = srv ? srv.pointsFils : local.pointsFils;
  const droppedByo = srv ? srv.droppedByo : local.droppedByo;
  const savingsFils = promoFils + freeDeliveryFils + creditFils + pointsFils;
  const estTotalFils = srv
    ? srv.totalFils
    : Math.max(0, subtotalFils + (droppedByo ? byoFils : 0) - savingsFils);
  // More than one discount was in play and only one could apply.
  const chosenDiscounts =
    (byoFils > 0 ? 1 : 0) + (promo ? 1 : 0) +
    (useCredit && rewards && rewards.creditFils > 0 ? 1 : 0) +
    (redeemPoints && rewards && rewards.redeemableFils > 0 ? 1 : 0);
  const singleDiscountNote = !allowStacking && chosenDiscounts > 1;
  // The BYO discount line from the live quote, hidden when a bigger discount replaced it.
  const isByoLine = (l: { kind: string; refId: string | null; amountFils: number }) =>
    l.kind === 'discount' && l.refId === null && byoFils > 0 && l.amountFils === -byoFils;

  const promoCtx = () => ({ cart: toCart(draft), provider: draft.provider, offerToken: draft.offerToken });
  // Owner rule (19 Nov 2026): discount codes work with full payment only — never Tabby / Tamara / instalments.
  const fullPayOnlyMsg = lang === 'ar'
    ? 'كود الخصم يشتغل على الدفع الكامل بس (أبل باي أو البطاقة)، وما يشتغل مع تابي أو تمارا أو أي خطة تقسيط.'
    : 'Discount codes work with full payment only (Apple Pay or card) — not with Tabby, Tamara or any instalment plan.';
  const promoReason = (r: { reason?: string } & Record<string, unknown>) => (r.fullPaymentOnly ? fullPayOnlyMsg : (r.reason ?? null));
  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code) return;
    setPromoBusy(true);
    setPromoError(null);
    try {
      const r = await api.checkPromo(code, subtotalFils, guestEmail, promoCtx());
      if (r.ok && r.code) { setPromo({ code: r.code, amountFils: r.amountFils ?? 0, freeDelivery: r.freeDelivery ?? false }); setPromoError(null); }
      else { setPromo(null); setPromoError(promoReason(r as any) ?? 'This code isn’t valid.'); }
    } catch {
      setPromoError('Couldn’t check that code. Try again.');
    } finally {
      setPromoBusy(false);
    }
  };

  // Surface an available code (the public WELCOME10) above the field on the last
  // step — validated against this cart, so it only appears when it would really
  // apply and auto-hides once any code is applied.
  useEffect(() => {
    if (step !== 6 || promo || subtotalFils <= 0) { setSuggest(null); return; }
    let alive = true;
    api.checkPromo('WELCOME10', subtotalFils, guestEmail, promoCtx())
      .then((r) => {
        if (!alive) return;
        setSuggest(r.ok && r.code && ((r.amountFils ?? 0) > 0 || r.freeDelivery)
          ? { code: r.code, amountFils: r.amountFils ?? 0, freeDelivery: r.freeDelivery ?? false }
          : null);
      })
      .catch(() => { if (alive) setSuggest(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, promo, subtotalFils]);

  // Re-validate an applied promo whenever the cart total changes, so a code that
  // no longer meets its minimum (or whose value changed) can't show a stale
  // discount the server will reject at pay.
  useEffect(() => {
    if (!promo) return;
    let alive = true;
    api
      .checkPromo(promo.code, subtotalFils, guestEmail, promoCtx())
      .then((r) => {
        if (!alive) return;
        if (r.ok && r.code) setPromo({ code: r.code, amountFils: r.amountFils ?? 0, freeDelivery: r.freeDelivery ?? false });
        else { setPromo(null); setPromoError(promoReason(r as any)); }
      })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotalFils, promo?.code, guestEmail, draft.provider]);

  const zone = catalogue.deliveryZones.find((z) => z.emirate === draft.emirate);
  // Quote lines come from the server in English. In Arabic, name the package,
  // the items and the delivery zone from the Arabic dictionaries (labels only;
  // amounts are untouched). Anything unmapped keeps the server's wording.
  const lineLabel = (line: { kind: string; refId?: string | null; label: string }): string => {
    if (lang !== 'ar') return line.label;
    if (line.kind === 'package' && line.refId) return pkgName(line.refId, line.label, true);
    if ((line.kind === 'service' || line.kind === 'addon') && line.refId) return svcName(line.refId, line.label, true);
    if (line.kind === 'delivery' && zone) return `التوصيل — ${emirateName(zone.zoneName, true)}`;
    return line.label;
  };
  const blocked = zone && (!zone.available || zone.feeFils === null);

  // Made-to-order keepsakes need ~2 weeks; warn if the event is sooner.
  const hasPreOrder = Object.keys(draft.services).some((id) => {
    const s = catalogue.services.find((x) => x.id === id);
    return s ? isPreOrderCategory(s.categoryId) : false;
  });
  const daysToEvent = Math.ceil((new Date(`${draft.eventDate}T00:00:00`).getTime() - Date.now()) / 86_400_000);
  const preOrderRisk = hasPreOrder && daysToEvent < 14;

  // A package always runs 4 hours, so any 6-hour add-on (inflatables, machines,
  // décor) booked alongside a package runs for the party window, not its own 6h.
  const sixHourInPackage =
    Boolean(draft.packageId) &&
    Object.keys(draft.services).some((id) => {
      const c = catalogue.services.find((x) => x.id === id)?.categoryId;
      return c === 'inflatables' || c === 'machines' || c === 'backdrop';
    });

  // Which placement-photo rows apply to what is actually booked.
  const bookedLabels = [
    ...(draft.packageId
      ? (catalogue.packages.find((p) => p.id === draft.packageId)?.items ?? []).map((i) => i.name)
      : []),
    ...Object.keys(draft.services).map(
      (id) => catalogue.services.find((s) => s.id === id)?.name ?? '',
    ),
  ].join(' | ');
  const photoRows = PHOTO_ROWS.filter((r) => r.match.test(bookedLabels));

  const pay = async () => {
    setPaying(true);
    setError(null);
    // One idempotency key per checkout ATTEMPT: re-tapping Pay for the same cart,
    // method and discounts reuses it, so the server answers with the order it
    // already created instead of minting (and charging) a second one. Any change
    // to what is being bought starts a new attempt with a new key.
    const cartPayload = toCart(draft);
    const discountChoice = { promoCode: promo?.code ?? null, useCredit, redeemPoints };
    const fp = JSON.stringify([cartPayload, draft.provider, discountChoice, draft.offerToken ?? null]);
    if (!attemptRef.current || attemptRef.current.fp !== fp) {
      attemptRef.current = {
        fp,
        key: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
    }
    const idempotencyKey = attemptRef.current.key;
    try {
      // Not signed in: either create the opt-in account first (so this booking
      // is under it and earns points + a voucher), or check out as a guest.
      let guest: { name: string; phone: string; backupPhone: string; email: string } | undefined;
      if (!account) {
        const g = {
          name: reg.name.trim(), phone: phoneN ?? reg.phone.trim(),
          backupPhone: backupN ?? reg.backupPhone.trim(), email: reg.email.trim(),
        };
        if (wantAccount) {
          try {
            const acc = await api.register({ ...g, password: reg.password, referralCode: reg.referralCode.trim() || undefined });
            saveAccount(acc);
            setAccount(acc);
          } catch (e: any) {
            // This email already has past bookings: we emailed a link to finish
            // the account. Don't block the booking — continue as a guest (it
            // joins the same record) and they set their password from the email.
            if (e?.body?.error !== 'claim_email_sent') throw e;
            guest = g;
          }
        } else {
          guest = g;
        }
      }
      const result = await api.checkout(cartPayload, draft.provider, discountChoice, agreed, guest, draft.offerToken, idempotencyKey, lang === 'ar' ? 'ar' : 'en');
      // The server answered definitively (a declined order is already failed and
      // its key freed), so the next tap is a new attempt.
      attemptRef.current = null;
      if (!result.eligible || (!result.embeddedUrl && !result.checkoutUrl && !result.clientSecret)) {
        setError(t('checkout.providerUnavailable', { provider: draft.provider }));
        setPaying(false);
        return;
      }
      // Reached the payment provider. Builds the "started checkout but never
      // paid" audience — the warmest list there is to retarget.
      trackInitiateCheckout(result.totalFils);
      trackGoogleBeginCheckout(result.totalFils);
      // Booking is on its way to payment — drop the saved wizard progress so the
      // customer's NEXT booking starts clean at step 1 with empty contact fields.
      try { sessionStorage.removeItem('ev_co_step'); sessionStorage.removeItem('ev_co_reg'); } catch { /* ignore */ }
      // Use the provider's hosted checkout (redirect) — the reliable path.
      // Ziina's embedded iframe widget returns "Forbidden" for this account
      // (embedded/iframe payments are not enabled), so only fall back to the
      // embedded widget when no redirect URL is available. Nothing is confirmed
      // here — the app returns and waits for the server's webhook view.
      if (result.clientSecret && result.publishableKey) {
        onOrder(result.orderId, undefined, result.orderToken, {
          clientSecret: result.clientSecret,
          publishableKey: result.publishableKey,
        });
      } else if (result.checkoutUrl) {
        onOrder(result.orderId, undefined, result.orderToken);
        window.location.href = result.checkoutUrl;
      } else if (result.embeddedUrl) {
        onOrder(result.orderId, result.embeddedUrl, result.orderToken);
      }
    } catch (e: any) {
      // This attempt already created an order (e.g. the first response was lost):
      // resume that order rather than starting another.
      const dupe = e?.body?.error === 'duplicate_request' ? e.body.details : null;
      if (dupe?.orderId && dupe?.orderToken) {
        attemptRef.current = null;
        // Carry on paying the SAME order with what the server handed back.
        if (dupe.clientSecret && dupe.publishableKey) {
          onOrder(dupe.orderId, undefined, dupe.orderToken, { clientSecret: dupe.clientSecret, publishableKey: dupe.publishableKey });
        } else {
          onOrder(dupe.orderId, undefined, dupe.orderToken);
          if (dupe.checkoutUrl) window.location.href = dupe.checkoutUrl;
        }
        return;
      }
      // A thrown fetch (no server body) is a connection problem — show a clear,
      // localised message instead of the browser's raw "Load failed". The key is
      // kept, so re-tapping Pay safely reuses this attempt.
      // Show WHY the booking can't go through (map pin, sold-out item, date…),
      // in the customer's language when we know the reason.
      const codes: string[] = [
        ...((e?.body?.details?.problems as { code: string }[] | undefined)?.map((p) => p.code) ?? []),
        ...(e?.body?.error === 'invalid_request' ? ['invalid_request'] : []),
      ];
      const known = codes
        .map((c) => `checkout.problem.${c}`)
        .map((k) => { const v = t(k as never); return v && v !== k ? v : null; })
        .filter(Boolean) as string[];
      setError(known.length ? [...new Set(known)].join(' ') : e?.body?.message ?? (e?.body ? e.message : t('checkout.network')));
      setPaying(false);
    }
  };

  // A printed drawing-item (t-shirt/hat/banner/drawing) in the cart needs the
  // guest's picture, or a request that we draw one.
  const needsCustomization = Object.keys(draft.services).some(
    (id) => SHOP_DRAWING_IDS.has(id) && (draft.services[id] ?? 0) > 0,
  );
  const customizationReady =
    !needsCustomization || draft.customization.refImages.length > 0 || draft.customization.wantDraw;

  const canPay =
    Boolean(quote?.bookable) && (Boolean(draft.mapPin) || draft.locationTbd) && !blocked && !paying && agreed && customizationReady &&
    (Boolean(account) || (authMode === 'register' && guestReady));

  // The live wallet rail (Card + Apple Pay both settle through it) is Stripe,
  // the in-site (embedded) rail and Eventana's only card provider.
  // Owner, 8 Dec: Ziina first (the money lands at once), Stripe when Ziina is off.
  const walletName =
    catalogue.paymentMethods.find((p) => p.name === 'ziina')?.name ??
    catalogue.paymentMethods.find((p) => p.name === 'stripe')?.name ??
    catalogue.paymentMethods[0]?.name ??
    'stripe';

  // ---- Wizard chrome: per-step titles, validation gates, navigation --------
  // Blocking date/time problems that must be cleared before leaving step 4.
  // (A rush surcharge is only a warning, so it does NOT block advancing.)
  const dateTimeBlocked =
    Boolean(quote?.problems.some((p) => p.code === 'too_soon' || p.code === 'item_needs_lead' || p.code === 'end_after_midnight')) ||
    Boolean(quote?.unavailable && quote.unavailable.length > 0);
  // 6 steps now (emirate + exact location merged into one; the star's name on
  // step 1 no longer blocks). Each gate only reveals Next — Pay on the last step
  // stays gated by the unchanged `canPay` below, never weakened here.
  const canAdvance =
    step === 1 ? true
      : step === 2 ? (Boolean(zone) && !blocked && (Boolean(draft.mapPin) || Boolean(draft.locationTbd)))
      : step === 3 ? Boolean(draft.eventDate) && Boolean(draft.startTime) && !dateTimeBlocked
      : step === 4 ? (Boolean(account) || (authMode === 'register' && guestReady))
      : true;
  const scrollTop = () => { try { document.getElementById('screen-scroll')?.scrollTo(0, 0); } catch { /* noop */ } };
  const goNext = () => { if (step < 6 && canAdvance) { setStep(step + 1); scrollTop(); } };
  const goStepBack = () => {
    if (step <= 1) return;
    if (navBack('checkout', step - 1)) return; // the popstate listener below sets the step
    setStep(step - 1);
    scrollTop();
  };
  // Phone Back / Forward between wizard steps. Back is always allowed; Forward
  // only one step at a time and only when this step's gate is open, so history
  // can never skip a required step (Pay stays gated by `canPay` regardless).
  const stepRef = useRef(step);
  stepRef.current = step;
  const canAdvanceRef = useRef(canAdvance);
  canAdvanceRef.current = canAdvance;
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const st = e.state as { evS?: unknown; evSt?: unknown } | null;
      if (st?.evS !== 'checkout' || typeof st.evSt !== 'number') return;
      const target = st.evSt;
      const cur = stepRef.current;
      if (target === cur) return;
      if (target < cur || (target === cur + 1 && canAdvanceRef.current)) {
        setStep(Math.min(6, Math.max(1, target)));
      } else {
        try { history.replaceState({ ...st, evSt: cur }, ''); } catch { /* ignore */ }
      }
      scrollTop();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const stepTitles = lang === 'ar'
    ? ['شو اسم صاحب المناسبة؟ 🎈', 'وين بتكون الحفلة؟ 📍', 'متى موعد الحفلة؟ 🗓️', 'معلومات التواصل 💬', 'تبين تضيفين شي لحفلتك؟ ✨', 'باقي تفاصيل بسيطة ونجهّز كل شي على ذوقك 💛']
    : ["Who's the star of the party? 🎈", "Where's the party? 📍", 'When is the party? 🗓️', 'Your contact details 💬', 'Want to add anything to your party? ✨', "A few last details, then you're set 💛"];
  const stepSubs = lang === 'ar'
    ? ['باقي بس كم تفصيل ونكمّل حجزج! ✨', 'نحسب التوصيل لج تلقائياً 💛', '', '', '', '']
    : ["Let's set up your celebration ✨", "We'll work out delivery for you 💛", '', '', '', ''];

  return (
    <div style={{ padding: '8px 22px 30px', animation: 'rise .35s ease' }}>
      {/* On step 1 only: the original "back to the previous screen" control. */}
      {step === 1 && (
        <button
          onClick={() => {
            // Go back to where the customer actually came from, not always the
            // Themes screen (spa/movie/food-only flows never opened it).
            const usedTheme =
              Boolean(draft.themeId) || draft.customTheme ||
              Object.keys(draft.services).some((id) => catalogue.services.find((s) => s.id === id)?.categoryId === 'backdrop');
            go(usedTheme ? 'theme' : draft.packageId ? 'package' : 'build');
          }}
          style={backStyle}
        >
          {t('common.back')}
        </button>
      )}

      {/* Per-step header: a thin progress bar + a warm title that changes per
          step, styled with the same fredoka/pink language as the other steps. */}
      <div style={{ display: 'flex', gap: 6, margin: '10px 0 12px' }}>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <span key={n} style={{ flex: 1, height: 5, borderRadius: 3, background: n <= step ? C.pink : C.pinkLine, transition: 'background .2s ease' }} />
        ))}
      </div>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>
        {lang === 'ar' ? `الخطوة ${step} من 6` : `Step ${step} of 6`}
      </div>
      <div style={{ ...fredoka(22), margin: '2px 0 2px' }}>{stepTitles[step - 1]}</div>
      {stepSubs[step - 1] && (
        <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, marginBottom: 4 }}>{stepSubs[step - 1]}</div>
      )}
      <div style={{ height: 12 }} />

      {/* ============================ STEP 1 ============================ */}
      {step === 1 && (
        <>
      {/* --------- who the celebration is for (not the account holder) --------- */}
      <div style={cardStyle}>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>{t('checkout.forWho')}</div>
        <Field
          placeholder={eventForLabel}
          value={draft.eventFor}
          onChange={(v) => update({ eventFor: v })}
        />
        {/* Guest of honour's age — asked only here on checkout (owner 2026-10-07). */}
        <Field
          placeholder={t('checkout.age')}
          value={draft.ageBand ?? ''}
          onChange={(v) => update({ ageBand: v })}
          style={{ marginTop: 10 }}
        />
        {themeName && (
          <div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 700, color: C.pinkDeep }}>
            🎨 {themeName}
          </div>
        )}
      </div>

      {/* --------- optional inspiration photos → shown to the team --------- */}
      <div style={cardStyle}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
          {lang === 'ar' ? 'صور للإلهام (اختياري)' : 'Inspiration photos (optional)'}
        </div>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, margin: '4px 0 12px', lineHeight: 1.5 }}>
          {lang === 'ar'
            ? 'عندج صورة أو فكرة في بالج؟ ارفعيها ونرتّب لج شي على ذوقج! 💕'
            : "Have a look in mind? Upload it and we'll match it 💛"}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(draft.referenceImages ?? []).map((url, i) => (
            <div key={i} style={{ width: 62, height: 62, borderRadius: 12, background: `#f2e7ee url(${url}) center/cover`, position: 'relative' }}>
              <button
                onClick={() => update({ referenceImages: (draft.referenceImages ?? []).filter((_, j) => j !== i) })}
                style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: C.ink, color: '#fff', fontSize: 12, cursor: 'pointer' }}
              >×</button>
            </div>
          ))}
          {(draft.referenceImages ?? []).length < 6 && (
            <label style={{ width: 62, height: 62, borderRadius: 12, border: `1.5px dashed ${C.pinkLine}`, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 22, color: C.pinkDeep }}>
              {refBusy ? '…' : '＋'}
              <input type="file" accept="image/*" multiple hidden onChange={(e) => addRefFiles(e.target.files)} />
            </label>
          )}
        </div>
      </div>
        </>
      )}

      {/* ============= STEP 2 · location: emirate + exact spot (merged) ============= */}
      {step === 2 && (
        <>
      <div style={cardStyle}>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>{t('checkout.location')}</div>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginBottom: 9 }}>
          {t('checkout.deliveryAuto')}
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {catalogue.deliveryZones.map((z) => (
            <Chip
              key={z.emirate}
              label={emirateName(z.emirate, lang === 'ar')}
              active={draft.emirate === z.emirate}
              onClick={() => update({ emirate: z.emirate })}
            />
          ))}
        </div>

        {blocked ? (
          <div style={{ marginTop: 10 }}>
            <Notice tone="error">{zone?.specialConditions ?? catalogue.notices.alGharbia}</Notice>
          </div>
        ) : (
          zone?.feeFils != null && (
            <div style={{ marginTop: 10, fontSize: 12, fontWeight: 700, color: C.green }}>
              {t('checkout.deliveryTo', { zone: emirateName(zone.zoneName, lang === 'ar'), aed: `${t('common.aed')} ${money(zone.feeFils)}` })}
            </div>
          )
        )}
      </div>

      <div style={cardStyle}>
        <div style={{ marginTop: 0, display: 'flex', flexDirection: 'column', gap: 9 }}>
          <Field
            placeholder={t('checkout.phArea')}
            value={draft.address.area}
            onChange={(v) => update({ address: { ...draft.address, area: v } })}
          />
          <div style={{ display: 'flex', gap: 9 }}>
            <Field
              placeholder={t('checkout.phStreet')}
              value={draft.address.street}
              onChange={(v) => update({ address: { ...draft.address, street: v } })}
            />
            <Field
              placeholder={t('checkout.phVilla')}
              value={draft.address.villa}
              onChange={(v) => update({ address: { ...draft.address, villa: v } })}
            />
          </div>
          <Field
            placeholder={t('checkout.phDetails')}
            value={draft.address.details}
            onChange={(v) => update({ address: { ...draft.address, details: v } })}
          />
        </div>

        <div style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 12.5, color: C.pinkDeep, marginBottom: 7 }}>
            {t('checkout.pinRequired')}
          </div>
          <MapPicker
            mapsKey={catalogue.mapsKey}
            value={draft.mapPin}
            lang={lang}
            onUnavailable={() => update({ locationTbd: true })}
            onChange={(pin, addr) =>
              update({
                mapPin: pin,
                address: addr ? { ...draft.address, details: draft.address.details || addr } : draft.address,
              })
            }
          />
          {draft.mapPin && (
            <div style={{ fontSize: 10.5, fontWeight: 600, color: '#6fae95', marginTop: 6 }}>
              {t('checkout.pinUsed')}
            </div>
          )}
          {/* Some customers don't know the exact spot yet — let them book now and
              pin it later (the team follows up before the event). */}
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer', marginTop: 12 }}>
            <input
              type="checkbox"
              checked={Boolean(draft.locationTbd)}
              onChange={(e) => update({ locationTbd: e.target.checked })}
              style={{ marginTop: 2, width: 16, height: 16, accentColor: C.pink, flexShrink: 0 }}
            />
            <span style={{ fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.5 }}>
              {lang === 'ar' ? 'أحدّد الموقع بالضبط لاحقًا' : "I'll pin the exact location later"}
            </span>
          </label>
        </div>
      </div>

        </>
      )}

      {/* ============================ STEP 3 · date & time ============================ */}
      {step === 3 && (
        <>
      {/* ---------------- date & time ---------------- */}
      <div style={cardStyle}>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>{t('checkout.eventTime')}</div>

        {/* 1) Date first — a clear, obviously-tappable picker. */}
        <div style={{ fontSize: 11.5, fontWeight: 700, color: C.ink, marginBottom: 6 }}>{t('checkout.eventDate')}</div>
        <input
          type="date"
          value={draft.eventDate}
          min={dubaiToday(1)}
          onChange={(e) => update({ eventDate: e.target.value, eventDateChosen: true })}
          style={{
            width: '100%', border: `1px solid ${C.pinkLine}`, borderRadius: 14, padding: '12px 14px',
            fontWeight: 700, fontSize: 13.5, background: '#fff', color: C.ink, outline: 'none', marginBottom: 10,
          }}
        />
        {quote?.problems.some((p) => p.code === 'too_soon') && (
          <div style={{ marginBottom: 12 }}>
            <Notice tone="error">{t('checkout.tooSoon')}</Notice>
          </div>
        )}
        {quote?.problems.some((p) => p.code === 'item_needs_lead') && (
          <div style={{ marginBottom: 12 }}>
            <Notice tone="error">{t('checkout.itemNeedsLead')}</Notice>
          </div>
        )}
        {quote?.lines.some((l) => l.kind === 'surcharge') && (
          <div style={{ marginBottom: 12 }}>
            <Notice tone="warn">{t('checkout.rushNote')}</Notice>
          </div>
        )}

        {/* 2) Then the start time. */}
        <div style={{ fontSize: 11.5, fontWeight: 700, color: C.ink, marginBottom: 3 }}>{t('checkout.startTimeLabel')}</div>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginBottom: 9 }}>
          {t('checkout.pickStart')}
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {(times.length ? times : catalogue.startTimes.map((v) => ({ value: v, allowed: true }))).map((t) => (
            <Chip
              key={t.value}
              label={timeLabel(t.value)}
              active={draft.startTime === t.value}
              disabled={!t.allowed}
              onClick={() => update({ startTime: t.value, eventDateChosen: true })}
            />
          ))}
        </div>
        {quote?.problems.some((p) => p.code === 'end_after_midnight') && (
          <div style={{ marginTop: 10 }}>
            <Notice tone="error">{catalogue.notices.midnight}</Notice>
          </div>
        )}
        {draft.startTime && quote?.endTime && (
          <div style={{ marginTop: 12, textAlign: 'center', fontSize: 12.5, fontWeight: 700, color: C.pinkDeep }}>
            {timeLabel(draft.startTime)} – {quote.endTime}
          </div>
        )}
        {/* Number of children only matters for Build-Your-Own (per-child
            pricing). Packages have a fixed capacity, so we never ask. */}
        {!draft.packageId && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginBottom: 6 }}>
              {t('checkout.numChildren')}
            </div>
            <Field
              placeholder="25"
              value={String(draft.childrenCount)}
              onChange={(v) => update({ childrenCount: Math.max(0, Number(asciiDigits(v).replace(/\D/g, '')) || 0) })}
            />
          </div>
        )}
      </div>

      {preOrderRisk && (
        <div style={{ marginBottom: 14 }}>
          <Notice tone="warn">{t('build.preOrderWarn')}</Notice>
        </div>
      )}

      {sixHourInPackage && (
        <div style={{ marginBottom: 14 }}>
          <Notice tone="info">{t('checkout.pkgDurationNote')}</Notice>
        </div>
      )}

      {/* Live availability: the server's quote flags any booked asset that is
          already taken for the chosen date/time. */}
      {slotSearch === 'searching' ? (
        <div style={{ marginBottom: 14 }}>
          <Notice tone="info">{lang === 'ar' ? 'نبحث لج عن أقرب موعد متاح…' : 'Finding the first available date…'}</Notice>
        </div>
      ) : quote && quote.unavailable && quote.unavailable.length > 0 ? (
        <div style={{ marginBottom: 14 }}>
          <Notice tone="error">{t('checkout.unavailable')}</Notice>
        </div>
      ) : slotSearch === 'moved' ? (
        <div style={{ marginBottom: 14 }}>
          <Notice tone="info">
            {lang === 'ar'
              ? 'اخترنا لج أقرب موعد متاح لكل الأغراض. تقدرين تغيّرينه.'
              : 'We picked the first date and time when everything in your party is free. You can change it.'}
          </Notice>
        </div>
      ) : null}

      {/* Weather forecast for the chosen day + location (free, keyless). */}
      <WeatherCard pin={draft.mapPin} date={draft.eventDate} t={t} />
        </>
      )}

      {/* ============================ STEP 5 — Add-ons ============================ */}
      {step === 5 && (
        <>
      {/* Add anything else from the full catalogue while reviewing. For an offer
          link the server re-prices and keeps the team's manual pieces via the
          token; for a normal package booking we mark the build questions answered
          so this skips the intake and — crucially — the chosen package SURVIVES
          (Build's item toggle no longer clears it), then the customer returns to
          checkout on the same step with their details intact. */}
      {(draft.offerToken || draft.packageId) && (
        <button
          onClick={() => {
            // Flag that we're stepping out to add items, so returning restores the
            // same step + typed details (see the `resuming` gate at the top).
            try { sessionStorage.setItem('ev_co_resume', '1'); } catch { /* ignore */ }
            // startBuild sets buildAnswered AND navigates in ONE commit, keeping the
            // package. Using update()+go('build') here would misroute: go() reads a
            // not-yet-updated draftRef, lands on the intake, and wipes the package.
            if (draft.offerToken) go('build'); else startBuild({});
          }}
          style={{ width: '100%', boxSizing: 'border-box', border: `1.5px dashed ${C.pink}`, background: C.pinkSoft, color: C.pinkDeep, fontWeight: 800, fontSize: 14, padding: '13px', borderRadius: 14, cursor: 'pointer', margin: '0 0 14px' }}
        >
          ＋ {lang === 'ar' ? 'أضف أشياء أخرى من القائمة' : 'Add more items from the catalogue'}
        </button>
      )}
      {/* ---------------- cross-sell: popular add-ons ---------------- */}
      {(() => {
        // A ready-made package already includes the party — so its add-ons are a
        // curated, package-appropriate set (owner request), not just any service.
        const PACKAGE_ADDON_IDS = ['invite-image', 'invite-video', 'slush', 'tables-chairs'];
        // Socks are required whenever an inflatable is booked — surface them
        // first in the add-ons so the customer is prompted to add a pair.
        const hasInflatable = catalogue.services.some(
          (s) => s.categoryId === 'inflatables' && s.id !== 'socks' && (draft.services[s.id] ?? 0) > 0,
        );
        const picks = draft.packageId
          ? PACKAGE_ADDON_IDS
              .map((id) => catalogue.services.find((s) => s.id === id))
              .filter((s): s is NonNullable<typeof s> => Boolean(s) && !draft.services[s!.id])
          : catalogue.services
              // Castle & mascot need a colour/character that can only be chosen
              // in Build — never surface them as a blind checkout quick-add.
              .filter(
                (s) =>
                  s.celebrationTypes.includes(draft.celebrationType) &&
                  !draft.services[s.id] &&
                  s.id !== 'castle' &&
                  s.id !== 'mascot',
              )
              .sort((a, b) => {
                const rank = (s: typeof a) =>
                  hasInflatable && s.id === 'socks' ? 2 : Number(Boolean(s.isFoodStation || s.badge));
                return rank(b) - rank(a);
              })
              .slice(0, 4);
        if (picks.length === 0) return null;
        return (
          <div style={cardStyle}>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t('checkout.alsoLike')}</div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, margin: '3px 0 12px' }}>{t('checkout.alsoLikeSub')}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {picks.map((s) => (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: s.gradient, flex: 'none' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{svcName(s.id, s.name, lang === 'ar')}</div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: C.pinkDeep }}>{t('common.aed')} {money(serviceUnitPrice(s, Boolean(draft.packageId)).unitFils)}</div>
                  </div>
                  <button
                    onClick={() => {
                      const min = s.pricing.kind === 'per_child' ? Math.max(s.pricing.minChildren ?? 20, draft.childrenCount || 0) : (s.pricing.minQuantity ?? 1);
                      // Food/games stations need a kiosk colour. There's no colour
                      // picker on this screen, so a station added here gets a
                      // default (pink) the customer can change back in Build —
                      // never a colourless station.
                      const needsColor = s.categoryId === 'food' || s.categoryId === 'games';
                      update({
                        services: { ...draft.services, [s.id]: min },
                        ...(needsColor && !draft.stationColors[s.id]
                          ? { stationColors: { ...draft.stationColors, [s.id]: 'pink' } }
                          : {}),
                      });
                    }}
                    style={{ border: 'none', background: C.pinkSoft, color: C.pinkDeep, fontWeight: 700, fontSize: 12, padding: '8px 14px', borderRadius: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    ＋ {t('checkout.add')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
        </>
      )}

      {/* ===================== STEP 6 — Review & pay (part 1) ===================== */}
      {step === 6 && (
        <>
      {/* ---------------- summary ---------------- */}
      <div style={cardStyle}>
        {quote?.lines.filter((line) => !(droppedByo && isByoLine(line))).map((line, i) => (
          <div
            key={i}
            style={{
              display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, padding: '5px 0',
              color: line.kind === 'discount' ? C.green : C.ink,
              fontWeight: line.kind === 'discount' ? 700 : 600,
            }}
          >
            <span>{lineLabel(line)}</span>
            <span style={{ whiteSpace: 'nowrap' }}>
              {line.amountFils < 0 ? '−' : ''}{t('common.aed')} {money(Math.abs(line.amountFils))}
            </span>
          </div>
        ))}
        {/* Discounts applied at pay (promo / store credit / points / free
            delivery) so the itemized summary foots to the amount actually charged. */}
        {[
          { v: promoFils, label: lang === 'ar' ? 'خصم الكود' : 'Promo discount' },
          { v: freeDeliveryFils, label: lang === 'ar' ? 'توصيل مجاني' : 'Free delivery' },
          { v: creditFils, label: lang === 'ar' ? 'رصيدك' : 'Store credit' },
          { v: pointsFils, label: lang === 'ar' ? 'نقاطك' : 'Points redeemed' },
        ].filter((d) => d.v > 0).map((d) => (
          <div key={d.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, padding: '5px 0', color: C.green, fontWeight: 700 }}>
            <span>{d.label}</span>
            <span style={{ whiteSpace: 'nowrap' }}>−{t('common.aed')} {money(d.v)}</span>
          </div>
        ))}
        <div style={{ borderTop: '1px solid #f6e7ef', margin: '9px 0' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 700 }}>
          <span>{t('checkout.total')}</span>
          <span>{t('common.aed')} {quote ? money(estTotalFils) : '—'}</span>
        </div>
        {themeName && (
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5, fontWeight: 700 }}>
            <span style={{ color: C.muted }}>{lang === 'ar' ? 'الثيم' : 'Theme'}</span>
            <span style={{ color: C.pinkDeep }}>🎨 {themeName}</span>
          </div>
        )}
        {quoteError && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: C.pinkSoft, borderRadius: 12, padding: '9px 12px' }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: C.red, lineHeight: 1.4 }}>{t('checkout.priceLoadFailed')}</span>
            <button
              type="button"
              onClick={retryQuote}
              style={{ flex: 'none', border: 'none', background: C.pink, color: '#fff', borderRadius: 10, padding: '7px 14px', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
            >
              {t('checkout.retry')}
            </button>
          </div>
        )}
        {singleDiscountNote && (
          <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: C.muted }}>
            {lang === 'ar' ? 'يُطبَّق خصم واحد فقط — اخترنا لك الأفضل' : 'Only one discount applies — we picked the best one for you'}
          </div>
        )}
        {quote?.discountUnlocked && !droppedByo && (
          <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: C.green }}>
            {t('checkout.saved', { aed: `${t('common.aed')} ${money(quote.discountFils)}` })}
          </div>
        )}
      </div>
      {/* A question before paying goes straight to the team, with the package
          already named (most parties are closed on WhatsApp). */}
      <div style={{ margin: '-4px 0 14px' }}>
        <WhatsAppAsk lang={lang} packageName={reviewPkgName} />
      </div>
        </>
      )}

      {/* ======================= STEP 4 · contact details ======================= */}
      {/* ---------------- your details / account (guest checkout allowed) ---------------- */}
      {step === 4 && (
      <div style={cardStyle}>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
          {account || authMode === 'login' ? t('checkout.yourAccount') : t('checkout.yourDetails')}
        </div>
        {account ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
              {t('checkout.signedInAs', { name: account.name })}
              <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 2 }}>
                {account.email} · {account.phone}
              </div>
            </div>
            <button
              onClick={() => {
                clearAccount();
                try { sessionStorage.removeItem('ev_co_reg'); } catch { /* ignore */ }
                setAccount(null);
              }}
              style={{ background: 'none', border: 'none', color: C.muted, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
            >
              {t('checkout.signOut')}
            </button>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginBottom: 10 }}>
              {authMode === 'login' ? t('checkout.signinSub') : t('checkout.guestSub')}
            </div>

            {authMode === 'login' ? (
              <>
                <Field type="email" inputMode="email" autoComplete="email" placeholder={t('checkout.phEmail')} value={reg.email} onChange={(v) => setReg((r) => ({ ...r, email: v }))} style={{ marginBottom: 9 }} />
                <input
                  type="password"
                  placeholder={t('checkout.phPassword')}
                  value={reg.password}
                  onChange={(e) => setReg((r) => ({ ...r, password: e.target.value }))}
                  style={{ border: `1px solid ${C.pinkLine}`, borderRadius: 14, padding: '12px 14px', fontWeight: 600, fontSize: 12.5, background: '#fff', color: C.ink, outline: 'none', width: '100%', marginBottom: 9 }}
                />
                {authError && (<div style={{ marginBottom: 9 }}><Notice tone="error">{authError}</Notice></div>)}
                <PrimaryButton disabled={!loginReady || authBusy} onClick={submitAuth}>
                  {authBusy ? t('checkout.pleaseWait') : t('checkout.signin')}
                </PrimaryButton>
                {!forgotMsg && (
                  <div style={{ textAlign: 'center', marginTop: 8 }}>
                    <a onClick={forgotPassword} style={{ cursor: 'pointer', color: C.muted, fontSize: 11.5, fontWeight: 700 }}>{t('checkout.forgot')}</a>
                  </div>
                )}
                {forgotMsg && (<div style={{ marginTop: 10 }}><Notice tone="ok">{forgotMsg}</Notice></div>)}
              </>
            ) : (
              <>
                <Field placeholder={`${t('checkout.phFullName')} *`} value={reg.name} onChange={(v) => setReg((r) => ({ ...r, name: v }))} style={{ marginBottom: nameHint ? 3 : 9 }} />
                {nameHint && (
                  <div style={{ fontSize: 11, fontWeight: 600, color: C.red, margin: '0 0 9px 2px' }}>
                    {lang === 'ar' ? 'ممكن الاسم الثنائي حبيبتي؟ ما عليج أمر 💕' : 'Could you write your first and last name please? 💕'}
                  </div>
                )}
                <Field type="email" inputMode="email" autoComplete="email" placeholder={`${t('checkout.phEmail')} *`} value={reg.email} onChange={(v) => setReg((r) => ({ ...r, email: v }))} style={{ marginBottom: 9 }} />
                {/* Say what's wrong instead of silently greying out Next. */}
                {reg.email.trim().length > 3 && !emailOk && (
                  <div style={{ fontSize: 11, fontWeight: 600, color: C.red, margin: '-6px 0 9px 2px' }}>
                    {lang === 'ar' ? 'تأكدي من الإيميل، مثال: name@gmail.com' : 'Check the email, e.g. name@gmail.com'}
                  </div>
                )}
                <Field type="tel" inputMode="tel" autoComplete="tel" placeholder={`${t('checkout.phMobile')} *`} value={reg.phone} onChange={(v) => setReg((r) => ({ ...r, phone: v }))} style={{ marginBottom: 9 }} />
                {reg.phone.trim().length >= 4 && !phoneN && (
                  <div style={{ fontSize: 11, fontWeight: 600, color: C.red, margin: '-6px 0 9px 2px' }}>
                    {lang === 'ar' ? 'اكتبي رقم موبايل إماراتي، مثال: 050 123 4567' : 'Enter a UAE mobile, e.g. 050 123 4567'}
                  </div>
                )}
                <Field type="tel" inputMode="tel" placeholder={`${t('checkout.phBackup')} (${lang === 'ar' ? 'اختياري' : 'optional'})`} value={reg.backupPhone} onChange={(v) => setReg((r) => ({ ...r, backupPhone: v }))} style={{ marginBottom: 9 }} />
                {reg.backupPhone.trim().length >= 4 && !backupOk && (
                  <div style={{ fontSize: 11, fontWeight: 600, color: C.red, margin: '-6px 0 9px 2px' }}>
                    {backupN && backupN === phoneN
                      ? (lang === 'ar' ? 'الرقم الاحتياطي لازم يكون غير الرقم الأول، أو خليه فاضي' : 'The backup number must differ from the first, or leave it empty')
                      : (lang === 'ar' ? 'اكتبي رقم موبايل إماراتي، أو خليه فاضي' : 'Enter a UAE mobile, or leave it empty')}
                  </div>
                )}

                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer', margin: '4px 0 0' }}>
                  <input type="checkbox" checked={wantAccount} onChange={(e) => setWantAccount(e.target.checked)} style={{ marginTop: 2, width: 16, height: 16, accentColor: C.pink, flexShrink: 0 }} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.5 }}>{t('checkout.createAccountOpt')}</span>
                </label>
                {wantAccount && (
                  <div style={{ marginTop: 9 }}>
                    <input
                      type="password"
                      placeholder={t('checkout.phPassword')}
                      value={reg.password}
                      onChange={(e) => setReg((r) => ({ ...r, password: e.target.value }))}
                      style={{ border: `1px solid ${C.pinkLine}`, borderRadius: 14, padding: '12px 14px', fontWeight: 600, fontSize: 12.5, background: '#fff', color: C.ink, outline: 'none', width: '100%', marginBottom: 9 }}
                    />
                    <Field placeholder={t('checkout.phReferral')} value={reg.referralCode} onChange={(v) => setReg((r) => ({ ...r, referralCode: v.toUpperCase() }))} />
                  </div>
                )}
                {authError && (<div style={{ marginTop: 9 }}><Notice tone="error">{authError}</Notice></div>)}
              </>
            )}

            <div style={{ textAlign: 'center', marginTop: 10, fontSize: 12, fontWeight: 700 }}>
              <span style={{ color: C.muted }}>{authMode === 'login' ? t('checkout.newHere') : t('checkout.haveAccount')}</span>{' '}
              <a
                onClick={() => { setAuthMode((m) => (m === 'register' ? 'login' : 'register')); setAuthError(null); setForgotMsg(null); }}
                style={{ cursor: 'pointer', color: C.pinkDeep }}
              >
                {authMode === 'login' ? t('checkout.createOne') : t('checkout.signin')}
              </a>
            </div>
          </>
        )}
      </div>
      )}

      {/* ===================== STEP 6 — Review & pay (part 2) ===================== */}
      {step === 6 && (
        <>
      {/* ---------------- customization (printed drawing items) ---------------- */}
      {needsCustomization && (
        <div style={cardStyle}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t('shopco.customization')}</div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, margin: '4px 0 12px', lineHeight: 1.5 }}>{t('shopco.customizationSub')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {draft.customization.refImages.map((url, i) => (
              <div key={i} style={{ width: 62, height: 62, borderRadius: 12, background: `#f2e7ee url(${url}) center/cover`, position: 'relative' }}>
                <button
                  onClick={() => update({ customization: { ...draft.customization, refImages: draft.customization.refImages.filter((_, j) => j !== i) } })}
                  style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: C.ink, color: '#fff', fontSize: 12, cursor: 'pointer' }}
                >×</button>
              </div>
            ))}
            {draft.customization.refImages.length < 3 && !draft.customization.wantDraw && (
              <label style={{ width: 62, height: 62, borderRadius: 12, border: `1.5px dashed ${C.pinkLine}`, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 22, color: C.pinkDeep }}>
                {custBusy ? '…' : '＋'}
                <input type="file" accept="image/*" multiple hidden onChange={(e) => addCustFiles(e.target.files)} />
              </label>
            )}
          </div>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={draft.customization.wantDraw}
              onChange={(e) => update({ customization: { refImages: e.target.checked ? [] : draft.customization.refImages, wantDraw: e.target.checked } })}
              style={{ marginTop: 2, width: 16, height: 16, accentColor: C.pink, flexShrink: 0 }}
            />
            <span style={{ fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.5 }}>{t('shopco.wantDraw')}</span>
          </label>
        </div>
      )}

      {/* ---------------- savings & rewards ---------------- */}
      {/* Everyone can enter a promo code (guests included); store credit and
          points only appear when a signed-in account actually has them. */}
      {(
        <div style={cardStyle}>
          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>{t('checkout.rewardsTitle')}</div>

          {/* promo / discount code — kept prominent (owner request) with its own
              clear bilingual label, right above the payment methods below. */}
          <div style={{ fontWeight: 800, fontSize: 12.5, color: C.pinkDeep, marginBottom: 8 }}>
            {lang === 'ar' ? 'كود الخصم' : 'Discount code'}
          </div>
          {promo ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: C.green }}>
                {t('checkout.promoApplied', { code: promo.code, aed: `${t('common.aed')} ${money(promoFils)}` })}
              </span>
              <button
                onClick={() => { setPromo(null); setPromoInput(''); }}
                style={{ background: 'none', border: 'none', color: C.muted, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
              >✕</button>
            </div>
          ) : null}
          {promo?.freeDelivery && freeDeliveryFils > 0 && (
            <div style={{ marginBottom: 10, fontSize: 12.5, fontWeight: 700, color: C.green }}>
              {t('checkout.freeDelivery', { aed: `${t('common.aed')} ${money(freeDeliveryFils)}` })}
            </div>
          )}
          {!promo && suggest && (
            <button
              type="button"
              onClick={() => { setPromoInput(suggest.code); setPromo({ code: suggest.code, amountFils: suggest.amountFils, freeDelivery: suggest.freeDelivery }); }}
              style={{ width: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, border: `1.5px dashed ${C.pink}`, background: C.pinkSoft, borderRadius: 12, padding: '10px 12px', marginBottom: 8, cursor: 'pointer' }}
            >
              <span style={{ fontSize: 12, fontWeight: 700, color: C.pinkDeep, textAlign: lang === 'ar' ? 'right' : 'left', lineHeight: 1.4 }}>
                🎁 {lang === 'ar' ? `عندج كود ${suggest.code}` : `You have code ${suggest.code}`}
                {suggest.amountFils > 0
                  ? ` — ${lang === 'ar' ? 'وفّري' : 'save'} ${t('common.aed')} ${money(suggest.amountFils)}`
                  : (suggest.freeDelivery ? ` — ${lang === 'ar' ? 'توصيل مجاني' : 'free delivery'}` : '')}
              </span>
              <span style={{ flex: 'none', background: C.pink, color: '#fff', fontWeight: 800, fontSize: 11.5, borderRadius: 999, padding: '6px 12px', whiteSpace: 'nowrap' }}>{t('checkout.apply')}</span>
            </button>
          )}
          {!promo && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
              <input
                placeholder={t('checkout.promoPh')}
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                style={{
                  flex: 1, minWidth: 0, border: `1px solid ${C.pinkLine}`, borderRadius: 12, padding: '10px 12px',
                  fontWeight: 700, fontSize: 12.5, background: '#fff', color: C.ink, outline: 'none', letterSpacing: '.5px',
                }}
              />
              <button
                onClick={applyPromo}
                disabled={promoBusy || !promoInput.trim()}
                style={{
                  border: 'none', background: C.pinkSoft, color: C.pinkDeep, fontWeight: 700, fontSize: 12.5,
                  padding: '0 16px', borderRadius: 12, cursor: 'pointer', whiteSpace: 'nowrap',
                }}
              >{promoBusy ? '…' : t('checkout.apply')}</button>
            </div>
          )}
          {promoError && <div style={{ fontSize: 11, fontWeight: 600, color: C.red, marginBottom: 6 }}>{promoError}</div>}
          {promoError !== fullPayOnlyMsg && (
            <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginBottom: 8, lineHeight: 1.45 }}>ⓘ {fullPayOnlyMsg}</div>
          )}

          {/* store credit */}
          {rewards && rewards.creditFils > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', padding: '8px 0' }}>
              <input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                {t('checkout.useCredit', { aed: `${t('common.aed')} ${money(rewards.creditFils)}` })}
              </span>
            </label>
          )}

          {/* points redemption */}
          {rewards && rewards.redeemableFils > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', padding: '8px 0' }}>
              <input type="checkbox" checked={redeemPoints} onChange={(e) => setRedeemPoints(e.target.checked)} />
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                {t('checkout.redeem', { points: rewards.points.toLocaleString('en-US'), aed: `${t('common.aed')} ${money(rewards.redeemableFils)}` })}
              </span>
            </label>
          )}

          {singleDiscountNote && (
            <div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 700, color: C.muted }}>
              {lang === 'ar' ? 'يُطبَّق خصم واحد فقط — اخترنا لك الأفضل' : 'Only one discount applies — we picked the best one for you'}
            </div>
          )}
          {(savingsFils > 0 || singleDiscountNote) && (
            <div style={{ borderTop: `1px solid ${C.pinkLine}`, marginTop: 8, paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: 13.5, fontWeight: 700 }}>
              <span>{t('checkout.estTotal')}</span>
              <span style={{ color: C.green }}>{t('common.aed')} {money(estTotalFils)}</span>
            </div>
          )}
        </div>
      )}

      {/* ---------------- payment (radio list) ---------------- */}
      <div style={{ fontWeight: 700, fontSize: 14, margin: '18px 0 10px' }}>{t('checkout.payWith')}</div>
      <div role="radiogroup" aria-label={t('checkout.payWith')} style={{ background: '#fff', borderRadius: 16, border: `1px solid ${C.pinkLine}`, overflow: 'hidden' }}>
        {(() => {
          // A BNPL method is offered only when the server has it live (real keys).
          const live = (name: string) => catalogue.paymentMethods.some((p) => p.name === name && p.mode !== 'disabled');
          // Tabby/Tamara show the instalment amount up front (order total ÷ 4)
          // so the customer sees what "pay later" actually means before choosing.
          const each = estTotalFils > 0 ? t('checkout.bnplEach', { aed: `${t('common.aed')} ${money(Math.round(estTotalFils / 4))}` }) : t('checkout.bnplSplit');
          return [
            { key: 'card', label: t('checkout.pmCard'), logos: <CardLogos />, disabled: false, desc: null as string | null },
            { key: 'applepay', label: 'Apple Pay', logos: <ApplePayMark />, disabled: false, desc: null },
            // Owner, 9 Dec: an offer with a discount is full payment only (card / Apple Pay), no Tabby or Tamara.
            ...(draft.offerFullPaymentOnly ? [] : [
              // Audit 11 Dec: Tabby is left out unless it is live, instead of a greyed "Coming soon" row
              // (Sheikha sends manual Tabby links, so "coming soon" contradicted her). Tamara stays as it was.
              ...(live('tabby') ? [{ key: 'tabby', label: t('checkout.pmTabby'), logos: <TabbyMark />, disabled: false, desc: each }] : []),
              { key: 'tamara', label: t('checkout.pmTamara'), logos: <TamaraMark />, disabled: !live('tamara'), desc: each },
            ]),
          ];
        })().map((row, i) => {
          const selected = !row.disabled && payChoice === row.key;
          // card/Apple Pay run through Stripe (walletName); Tabby/Tamara are their
          // own providers (hosted redirect, handled generically in pay()).
          const providerFor = (k: string) => (k === 'tabby' || k === 'tamara') ? k : walletName;
          return (
            // Audit 11 Dec: a real <button role="radio"> so keyboard and screen-reader users can pick a method.
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={row.disabled}
              key={row.key}
              onClick={row.disabled ? undefined : () => { setPayChoice(row.key as 'card' | 'applepay' | 'tabby' | 'tamara'); update({ provider: providerFor(row.key) }); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '14px 14px', width: '100%',
                background: 'none', borderLeft: 'none', borderRight: 'none', borderBottom: 'none', textAlign: 'start', color: 'inherit', font: 'inherit',
                cursor: row.disabled ? 'default' : 'pointer', opacity: row.disabled ? 0.55 : 1,
                borderTop: i === 0 ? 'none' : `1px solid ${C.pinkLine}`,
              }}
            >
              <span
                style={{
                  width: 20, height: 20, borderRadius: '50%', flex: 'none',
                  border: `2px solid ${selected ? C.pink : '#d5c6ce'}`,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {selected && <span style={{ width: 10, height: 10, borderRadius: '50%', background: C.pink }} />}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>{row.label}</span>
                  {row.disabled && (
                    <span style={{ fontSize: 9, fontWeight: 800, color: C.pinkDeep, background: C.pinkSoft, borderRadius: 6, padding: '2px 6px' }}>
                      {t('checkout.comingSoon')}
                    </span>
                  )}
                </div>
                {row.desc && !row.disabled && (
                  <div style={{ fontSize: 11, fontWeight: 700, color: C.pinkDeep, marginTop: 2 }}>{row.desc}</div>
                )}
                <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap', alignItems: 'center' }}>{row.logos}</div>
              </div>
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 10, fontWeight: 600, color: C.muted, marginTop: 8, textAlign: 'center' }}>{t('checkout.pmSecure')}</div>
      <div style={{ marginTop: 10 }}>
        <Notice tone="info">{t('checkout.cashNote')}</Notice>
      </div>

      {error && (
        <div style={{ marginTop: 12 }}>
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {!draft.mapPin && !draft.locationTbd && (
        <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: C.red, textAlign: 'center' }}>
          {t('checkout.mapPinRequired')}
        </div>
      )}
      {!customizationReady && (
        <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: C.red, textAlign: 'center' }}>
          {t('shopco.needDrawing')}
        </div>
      )}
      {!account && authMode === 'register' && !guestReady && (
        <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: C.red, textAlign: 'center' }}>
          {t('checkout.detailsRequired')}
        </div>
      )}
      {!account && authMode === 'login' && (
        <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: C.red, textAlign: 'center' }}>
          {t('checkout.signinToConfirm')}
        </div>
      )}
      <div style={{ marginTop: 10, fontSize: 10.5, fontWeight: 600, color: C.faint, textAlign: 'center' }}>
        {catalogue.notices.holdWindow}
      </div>

      {/* Terms & Conditions — must be accepted to pay. */}
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer', marginTop: 16 }}>
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          style={{ marginTop: 2, width: 17, height: 17, accentColor: C.pink, flexShrink: 0 }}
        />
        <span style={{ fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.5 }}>
          {t('checkout.agreePre')}{' '}
          <span
            role="button"
            onClick={(e) => { e.preventDefault(); setShowTerms(true); }}
            style={{ color: C.pinkDeep, fontWeight: 800, textDecoration: 'underline' }}
          >
            {t('checkout.agreeLink')}
          </span>
        </span>
      </label>

      <div style={{ marginTop: 14 }}>
        <PrimaryButton disabled={!canPay} onClick={pay}>
          {paying ? t('checkout.opening') : t('checkout.pay', { aed: `${t('common.aed')} ${quote ? money(estTotalFils) : '—'}` })}
        </PrimaryButton>
      </div>
        </>
      )}

      {/* ------------- full total, visible on every step before payment ------------- */}
      {/* Owner (7 Dec): visitors met the full price only on the pay step and
          went back to retry cheaper packages. Show the whole amount (package +
          add-ons + delivery + fees, from the same live quote that step 6 and the
          Pay button use) on steps 1–5. Display only; the server decides the charge. */}
      {step < 6 && quote && (() => {
        const lines = quote.lines;
        const sum = (pred: (l: (typeof lines)[number]) => boolean) =>
          lines.filter(pred).reduce((n, l) => n + l.amountFils, 0);
        const packageFils = sum((l) => l.kind === 'package');
        const itemsFils = sum((l) => l.kind === 'service' || l.kind === 'addon');
        const deliveryLineFils = sum((l) => l.kind === 'delivery');
        const feesFils = sum((l) => l.kind !== 'package' && l.kind !== 'service' && l.kind !== 'addon' && l.kind !== 'delivery' && l.kind !== 'discount');
        const discountFils = sum((l) => l.kind === 'discount' && !(droppedByo && isByoLine(l)));
        const rows: Array<{ label: string; fils: number | null; tone?: 'green'; note?: string }> = [];
        if (packageFils) rows.push({ label: t('checkout.ftPackage'), fils: packageFils });
        if (itemsFils) rows.push({ label: draft.packageId ? t('checkout.ftAddons') : t('checkout.ftItems'), fils: itemsFils });
        rows.push(draft.emirate || deliveryLineFils
          ? { label: t('checkout.ftDelivery'), fils: deliveryLineFils }
          : { label: t('checkout.ftDelivery'), fils: null, note: t('checkout.ftDeliveryLater') });
        if (feesFils) rows.push({ label: t('checkout.ftFees'), fils: feesFils });
        if (discountFils) rows.push({ label: t('checkout.ftDiscount'), fils: discountFils, tone: 'green' });
        if (savingsFils > 0) rows.push({ label: t('checkout.ftSavings'), fils: -savingsFils, tone: 'green' });
        return (
          <div style={{ ...cardStyle, marginTop: 6, border: `1.5px solid ${C.pinkLine}` }}>
            <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 6 }}>{t('checkout.fullTotal')}</div>
            {rows.map((r) => (
              <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5, padding: '3px 0', color: r.tone === 'green' ? C.green : C.ink, fontWeight: r.tone === 'green' ? 700 : 600 }}>
                <span>{r.label}</span>
                <span style={{ whiteSpace: 'nowrap', color: r.fils === null ? C.muted : undefined }}>
                  {r.fils === null ? r.note : `${r.fils < 0 ? '−' : ''}${t('common.aed')} ${money(Math.abs(r.fils))}`}
                </span>
              </div>
            ))}
            <div style={{ borderTop: '1px solid #f6e7ef', margin: '7px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800, color: C.pinkDeep }}>
              <span>{t('checkout.total')}</span>
              <span>{t('common.aed')} {money(estTotalFils)}</span>
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>{t('checkout.ftNote')}</div>
          </div>
        );
      })()}

      {/* --------------------- wizard footer: Back / Next --------------------- */}
      {/* Back is hidden on step 1 (the top go(...) control covers that);
          Next is hidden on the last step, where the Pay button is the primary action. */}
      <div style={{ display: 'flex', gap: 10, marginTop: 18, alignItems: 'stretch' }}>
        {step > 1 && (
          <button
            onClick={goStepBack}
            style={{ border: `1.5px solid ${C.pinkLine}`, background: '#fff', color: C.muted, fontWeight: 800, fontSize: 14, padding: '13px 20px', borderRadius: 16, cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            {lang === 'ar' ? '‹ رجوع' : '‹ Back'}
          </button>
        )}
        {step < 6 && (
          <div style={{ flex: 1 }}>
            <PrimaryButton disabled={!canAdvance} onClick={goNext}>
              {lang === 'ar' ? 'التالي ›' : 'Next ›'}
            </PrimaryButton>
          </div>
        )}
      </div>

      {showTerms && <TermsSheet lang={lang} onClose={() => setShowTerms(false)} />}
    </div>
  );
}

/** Live weather forecast for the picked day + location. Free & keyless. */
function WeatherCard({ pin, date, t }: { pin: { lat: number; lng: number } | null; date: string; t: import('../i18n').TFn }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.weather>> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!pin || !date) { setData(null); return; }
    let cancelled = false;
    setLoading(true);
    api
      .weather(pin.lat, pin.lng, date)
      .then((d) => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [pin?.lat, pin?.lng, date]);

  if (!pin || !date) return null;

  return (
    <div style={{ ...cardStyle, background: 'linear-gradient(135deg,#EAF6FF,#F3ECFB)' }}>
      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>{t('checkout.weatherTitle')}</div>
      {loading ? (
        <div style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>{t('checkout.weatherChecking')}</div>
      ) : !data?.available ? (
        <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, lineHeight: 1.5 }}>
          {data?.reason === 'too_far'
            ? t('checkout.weatherTooFar')
            : data?.reason === 'past'
              ? t('checkout.weatherPast')
              : t('checkout.weatherUnavailable')}
        </div>
      ) : (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 38, lineHeight: 1 }}>{data.emoji}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 20 }}>
                {data.tempMax}° <span style={{ color: C.muted, fontWeight: 700, fontSize: 14 }}>/ {data.tempMin}°</span>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>{data.label}</div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.muted }}>
              <div>🌧️ {data.precipMm} mm</div>
              <div>💨 {data.windMax} km/h</div>
            </div>
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: '#5b6b8a', marginTop: 8, lineHeight: 1.5 }}>
            {data.outdoorNote}
          </div>
        </div>
      )}
    </div>
  );
}

const backStyle: React.CSSProperties = {
  background: 'none', border: 'none', color: C.muted, fontWeight: 700,
  fontSize: 13, cursor: 'pointer', padding: 0,
};

const cardStyle: React.CSSProperties = {
  background: '#fff', borderRadius: 20, padding: '16px 18px',
  boxShadow: C.shadow, marginBottom: 14,
};
