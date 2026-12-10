import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SHOP_DRAWING_IDS, SHOP_SERVICE_IDS, type CartInput } from '@eventana/shared';
import { api, type Catalogue, type QuoteResult } from './api';
import { C, Spinner, dubaiToday, fredoka } from './ui';
// Eager — the first-paint / core-navigation screens. Everything else is
// code-split (below) so the initial JS download is just the landing path.
import { Home } from './screens/Home';
import { Explore } from './screens/Explore';
import { BuildIntake } from './screens/BuildIntake';
import { PaymentReturn } from './screens/Payment';
import { Onboarding } from './screens/Onboarding';
import { Landing } from './screens/Landing';

// Lazy — heavy or rarely-first screens, each its own chunk fetched on demand.
// Named-export pattern: React.lazy needs a module with a `default` export.
const PackageDetail = lazy(() => import('./screens/PackageDetail').then((m) => ({ default: m.PackageDetail })));
const Build = lazy(() => import('./screens/Build').then((m) => ({ default: m.Build })));
const Themes = lazy(() => import('./screens/Themes').then((m) => ({ default: m.Themes })));
const Checkout = lazy(() => import('./screens/Checkout').then((m) => ({ default: m.Checkout })));
const MyEvent = lazy(() => import('./screens/MyEvent').then((m) => ({ default: m.MyEvent })));
const GuestFeedback = lazy(() => import('./screens/GuestFeedback').then((m) => ({ default: m.GuestFeedback })));
const Designer = lazy(() => import('./screens/Designer').then((m) => ({ default: m.Designer })));
const Assistant = lazy(() => import('./screens/Assistant').then((m) => ({ default: m.Assistant })));
const Profile = lazy(() => import('./screens/Profile').then((m) => ({ default: m.Profile })));
const MovieSelect = lazy(() => import('./screens/MovieSelect').then((m) => ({ default: m.MovieSelect })));
const ResetPassword = lazy(() => import('./screens/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const Shop = lazy(() => import('./screens/Shop').then((m) => ({ default: m.Shop })));
const ShopCheckout = lazy(() => import('./screens/ShopCheckout').then((m) => ({ default: m.ShopCheckout })));
const LeadForm = lazy(() => import('./screens/LeadForm').then((m) => ({ default: m.LeadForm })));
const PayLink = lazy(() => import('./screens/PayLink').then((m) => ({ default: m.PayLink })));
const TermsSheet = lazy(() => import('./screens/Terms').then((m) => ({ default: m.TermsSheet })));
const PrivacySheet = lazy(() => import('./screens/Privacy').then((m) => ({ default: m.PrivacySheet })));
import { isUnknownPath, landingFromPath, LANDING_ROUTES, type LandingRoute } from './landing';
import { NotFound } from './screens/NotFound';
import { navBack, syncHistory } from './nav';
import { stepFor, trackPage } from './pageTrack';

/** On a laptop, the bare home shows this full marketing page (a real website)
 *  instead of the mobile app in a phone frame. The flagship "Party organizer in
 *  Dubai" page matches the home title/SEO. */
const HOME_LANDING: LandingRoute = LANDING_ROUTES.find((r) => r.slug === 'party-organizer-dubai') ?? LANDING_ROUTES[0];
import { useProfile } from './profile';
import { loadAccount, loadPendingClaim, setPendingClaim, clearPendingClaim, SIGNED_OUT_EVENT, scrubDraftPersonalData } from './account';
import { useLang, makeT, type Lang, type TFn } from './i18n';

export type Screen =
  | 'home' | 'explore' | 'package' | 'buildIntake' | 'build' | 'theme' | 'custom'
  | 'assistant' | 'movieselect' | 'checkout' | 'confirming' | 'myevent' | 'profile'
  | 'shop' | 'shopcheckout' | 'paylink' | 'feedback' | 'lead' | 'designer';

export interface Draft {
  celebrationType: string;
  /** True only once the customer has actively picked a celebration. */
  celebrationTypeChosen: boolean;
  /** Age band of the guest of honour, asked by the Build intake. */
  ageBand: string | null;
  /** True once the Build intake questions have all been answered. */
  buildAnswered: boolean;
  packageId: string | null;
  services: Record<string, number>;
  /** Chosen kiosk colour per food/games station service id (customer pick). */
  stationColors: Record<string, string>;
  /** Chosen mascot character (required when the Mascot service is added). */
  mascotChoice: string;
  /** Per-doll look for Glam Dolls — one entry per booked doll (skin tone + dress
   *  colour). Length is the number of dolls (1 or 2); required when the service
   *  is added. */
  glamDolls: Array<{ skin: string; dress: string }>;
  /** The guest's drawing for printed items (t-shirt/hat/banner/drawing): up to
   *  3 uploaded photos, or a request that we create a professional drawing. */
  customization: { refImages: string[]; wantDraw: boolean };
  themeId: string | null;
  customTheme: boolean;
  castleVariant: string | null;
  emirate: string | null;
  startTime: string | null;
  eventDate: string;
  childrenCount: number;
  address: { area: string; street: string; villa: string; details: string };
  mapPin: { lat: number; lng: number } | null;
  provider: string;
  /** Movie Night selection — sent to the team so they prep the right film. */
  movie: string | null;
  /** Custom-theme brief — sent to the design team so nothing is lost. */
  themeBrief: {
    theme: string; concept: string; colors: string; child: string; age: string; notes: string;
    refImages?: string[];
  } | null;
  /** Who the celebration is for — stored separately from the account holder. */
  eventFor: string;
  /** Set when the party was pre-selected by the team via a manual-order link
   *  (?offer=…). Sent at checkout so the booking is tagged 'manual' and the
   *  offer is consumed on payment. */
  offerToken: string | null;
  /** Owner, 9 Dec: the offer link is for full payment only (card / Apple Pay), never Tabby or Tamara. */
  offerFullPaymentOnly?: boolean;
  /** The customer will pin the exact delivery location later — lets them book
   *  now without a map pin (the team follows up before the event). */
  locationTbd?: boolean;
  /** True once the customer has picked the date or start time themselves.
   *  Until then checkout may move the default to the first free slot. */
  eventDateChosen?: boolean;
  /** Inspiration / reference photos the customer uploaded, shown to the team on
   *  the booking. */
  referenceImages: string[];
}

const emptyDraft: Draft = {
  celebrationType: 'kids',
  celebrationTypeChosen: false,
  ageBand: null,
  buildAnswered: false,
  packageId: null,
  services: {},
  stationColors: {},
  mascotChoice: '',
  glamDolls: [],
  customization: { refImages: [], wantDraw: false },
  themeId: null,
  customTheme: false,
  castleVariant: null,
  emirate: 'Dubai',
  startTime: '17:00',
  eventDate: defaultDate(),
  childrenCount: 25,
  address: { area: '', street: '', villa: '', details: '' },
  mapPin: null,
  // Audit 11 Dec: the card rail (Ziina), not Tabby — a BNPL default priced every live quote without the 15%
  // Build-Your-Own discount while she builds. Checkout still aligns it to the method she picks.
  provider: 'ziina',
  movie: null,
  themeBrief: null,
  eventFor: '',
  offerToken: null,
  locationTbd: false,
  referenceImages: [],
};

/**
 * The in-progress party survives a refresh or an accidental app close, so a
 * customer never loses their selections before they reach checkout. Only the
 * event details are kept — never anything sensitive. Cleared on a completed
 * booking (see `reset`).
 */
const DRAFT_KEY = 'eventana.draft';
function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = { ...emptyDraft, ...(JSON.parse(raw) as Draft) };
    // A stale draft whose date has passed is reset to a fresh plausible date.
    if (!d.eventDate || d.eventDate < dubaiToday()) d.eventDate = defaultDate();
    return d;
  } catch {
    return null;
  }
}
function saveDraft(d: Draft): void {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* storage full/unavailable */ }
}

/**
 * The shop basket (custom printed & digital goods) also survives a refresh now,
 * so a customer never loses the items they collected before checking out.
 * Cleared on a completed shop order.
 */
const SHOPCART_KEY = 'eventana.shopCart';
function loadShopCart(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SHOPCART_KEY);
    if (!raw) return {};
    const c = JSON.parse(raw) as Record<string, number>;
    // Prune positive quantities AND drop any id that's no longer a real shop
    // product — a removed/renamed id left in storage would otherwise show a ghost
    // "continue" card and permanently wedge shop checkout (unknown_service).
    const known = new Set(SHOP_SERVICE_IDS);
    return Object.fromEntries(
      Object.entries(c)
        .filter(([k, q]) => Number(q) > 0 && known.has(k))
        .map(([k, q]) => [k, Math.floor(Number(q))]),
    );
  } catch { return {}; }
}
function saveShopCart(c: Record<string, number>): void {
  try { localStorage.setItem(SHOPCART_KEY, JSON.stringify(c)); } catch { /* storage full/unavailable */ }
}

/** Next Saturday in Dubai — the app opens on a plausible party date. Computed
 *  on the Dubai calendar (UTC+4), not the device/UTC date, so late-night and
 *  early-morning visitors don't get an off-by-one day. */
function defaultDate(): string {
  // Owner, 10 Dec (Khawla's 3,399 offer showed «Fees 899.75»): the default used to be the coming Saturday, which is
  // inside the urgent-booking week, so every new visitor saw the 25% rush fee until she changed the date.
  // Now the first Saturday at least 8 days away.
  const today = dubaiToday();
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  let days = (6 - dow + 7) % 7 || 7;
  while (days < 8) days += 7;
  return dubaiToday(days);
}

/**
 * Where the customer was in the booking flow, kept per tab (sessionStorage) so
 * a refresh lands them back on the same step instead of the home screen. The
 * selections themselves are in the saved draft above. Only screens that can be
 * rebuilt from the draft are restored — never a payment/deep-link screen.
 */
const SCREEN_KEY = 'eventana.screen';
const RESTORABLE: ReadonlySet<string> = new Set([
  'explore', 'package', 'buildIntake', 'build', 'theme', 'custom', 'movieselect',
  'checkout', 'shop', 'shopcheckout', 'designer', 'assistant', 'lead',
]);
function loadScreen(): Screen | null {
  try {
    const s = sessionStorage.getItem(SCREEN_KEY);
    return s && RESTORABLE.has(s) ? (s as Screen) : null;
  } catch { return null; }
}
/** An order being confirmed survives a refresh of the confirming screen. */
const PENDING_ORDER_KEY = 'eventana.pendingOrder';
function loadPendingOrder(): { orderId: string; token: string | null } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return p && typeof p.orderId === 'string' ? { orderId: p.orderId, token: p.token ?? null } : null;
  } catch { return null; }
}

/** The draft as the server's cart shape. */
export function toCart(draft: Draft): CartInput & Record<string, unknown> {
  return {
    celebrationType: draft.celebrationType as CartInput['celebrationType'],
    packageId: draft.packageId,
    services: Object.entries(draft.services)
      .filter(([, qty]) => qty > 0)
      .map(([serviceId, quantity]) => ({ serviceId, quantity })),
    themeId: draft.themeId,
    customTheme: draft.customTheme,
    emirate: draft.emirate as CartInput['emirate'],
    startTime: draft.startTime,
    eventDate: draft.eventDate,
    childrenCount: draft.childrenCount,
    // Only send the castle colour when a castle is actually in the cart — a
    // package with a castle choice, or the Build castle service. Otherwise a
    // colour left over from a removed castle would still reach the server.
    castleVariant: draft.packageId || (draft.services['castle'] ?? 0) > 0 ? draft.castleVariant : null,
    address: draft.address,
    mapPin: draft.mapPin,
    locationTbd: draft.locationTbd ?? false,
    referenceImages: draft.referenceImages ?? [],
    eventFor: draft.eventFor.trim() || undefined,
    // Previously frontend-only and silently dropped at checkout — now sent so
    // the team gets the exact age, the chosen film, and the custom-theme brief.
    ageBand: draft.ageBand ?? undefined,
    movie: draft.movie ?? undefined,
    themeBrief: draft.customTheme && draft.themeBrief ? draft.themeBrief : undefined,
    // Chosen kiosk colours, limited to stations actually in the cart.
    stationColors: Object.fromEntries(
      Object.entries(draft.stationColors).filter(([id]) => (draft.services[id] ?? 0) > 0),
    ),
    // Chosen mascot character — only when the Mascot service is in the cart.
    mascotChoice: (draft.services['mascot'] ?? 0) > 0 ? draft.mascotChoice || undefined : undefined,
    glamDolls: (draft.services['glamdolls'] ?? 0) > 0 ? draft.glamDolls : undefined,
    // The guest's drawing — only when a printed drawing-item is in the cart.
    customization: Object.keys(draft.services).some((id) => SHOP_DRAWING_IDS.has(id) && (draft.services[id] ?? 0) > 0)
      ? draft.customization
      : undefined,
  };
}

export default function App() {
  const { profile, save: saveProfile } = useProfile();
  const { lang, setLang } = useLang();
  const t = useMemo(() => makeT(lang), [lang]);
  // Hydrate the last catalogue from localStorage so a repeat visitor paints
  // instantly (no blocking spinner) and the slow/cold-starting API revalidates
  // in the background. Catalogue content changes rarely.
  const [catalogue, setCatalogue] = useState<Catalogue | null>(() => {
    try { const c = localStorage.getItem('ev_catalogue'); return c ? (JSON.parse(c) as Catalogue) : null; } catch { return null; }
  });
  // A refresh mid-confirmation keeps polling the same order; a refresh mid-
  // booking returns to the same step (see loadScreen). URL deep links below
  // still take precedence.
  const [pendingOrder] = useState(() => loadPendingOrder());
  const [screen, setScreen] = useState<Screen>(() => (pendingOrder ? 'confirming' : loadScreen() ?? 'home'));
  // Standalone shop cart (custom printed & digital goods) — kept apart from the
  // party draft: service id → quantity.
  const [shopCart, setShopCart] = useState<Record<string, number>>(() => loadShopCart());
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? emptyDraft);
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  // True when the live price couldn't be fetched (e.g. a mobile network blip),
  // so the UI can offer a retry instead of a dead "AED —". Bumping the nonce
  // re-runs the quote effect on demand.
  const [quoteError, setQuoteError] = useState(false);
  const [quoteNonce, setQuoteNonce] = useState(0);
  const retryQuote = useCallback(() => setQuoteNonce((n) => n + 1), []);
  const [orderId, setOrderId] = useState<string | null>(() => pendingOrder?.orderId ?? null);
  const [orderToken, setOrderToken] = useState<string | null>(() => pendingOrder?.token ?? null);
  // How the provider returned the customer (?r=cancel|failure, or Tamara's own
  // paymentStatus) — lets the confirming screen stop spinning on a cancel.
  const [returnState, setReturnState] = useState<'cancel' | 'failure' | null>(null);
  const [stripeInfo, setStripeInfo] = useState<{ clientSecret: string; publishableKey: string } | null>(null);
  const [payKind, setPayKind] = useState<'addon' | 'tip' | null>(null);
  const [payUrl, setPayUrl] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Password-reset deep link (?reset=<token>) — handled before anything else.
  const [resetToken] = useState<string | null>(() => {
    try { return new URLSearchParams(window.location.search).get('reset'); } catch { return null; }
  });
  // A customer who arrives on a deep link — their booking, a feedback/track link,
  // a payment or offer link — came to DO that one thing, not to sign up. Captured
  // synchronously on mount (before the routing effect strips the query) so the
  // first-run "tell us your name" gate below never buries the thing they clicked.
  const [deepLinkIntent] = useState<boolean>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return Boolean(p.get('event') || p.get('order') || p.get('pay') || p.get('offer'));
    } catch { return false; }
  });

  const [social, setSocial] = useState<Awaited<ReturnType<typeof api.socialProof>> | null>(null);
  // If the very first catalogue load runs unusually long (a free-tier API can
  // take ~50s to wake from idle), surface a manual reload so the customer is
  // never left staring at a spinner with no way out.
  const [slowLoad, setSlowLoad] = useState(false);

  /**
   * The landing page for this URL, if the visitor arrived on one.
   *
   * Read once at boot from the path — an ad click is the only way to get here.
   * Cleared when they tap the button, which also rewrites the address back to
   * "/" so a refresh lands them in the app they were already using rather than
   * back on the sales page.
   */
  const [landing, setLanding] = useState<LandingRoute | null>(() => landingFromPath());
  // A path the site does not have (old links like /contact-us, typos): shown
  // as "page not found" rather than the home page under a stray address.
  const [notFound] = useState<boolean>(() => isUnknownPath());
  // Once the visitor taps "Book" (or on a phone), we're past the desktop sales
  // page and into the app — so the desktop landing doesn't re-appear on re-render.
  // A refresh mid-booking (restored step / order being confirmed) is already in
  // the app — don't bounce a desktop visitor back to the marketing page.
  const [enteredApp, setEnteredApp] = useState(() => screen !== 'home');
  const enterFromLanding = useCallback((route: LandingRoute) => {
    setDraft((d) => ({ ...d, celebrationType: route.celebrationType, celebrationTypeChosen: true }));
    try { history.replaceState({}, '', '/'); } catch { /* file:// or a locked-down webview */ }
    document.title = 'Eventana';
    setLanding(null);
    setEnteredApp(true);
    setScreen('explore');
  }, []);
  // Laptop/desktop viewport (matches the ev-brand breakpoint).
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 980);
  useEffect(() => {
    const on = () => setIsDesktop(window.innerWidth >= 980);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  useEffect(() => {
    const hadCache = catalogue !== null; // hydrated from localStorage above
    const slow = window.setTimeout(() => { if (!hadCache) setSlowLoad(true); }, 15000);
    api.catalogue()
      .then((c) => { setCatalogue(c); try { localStorage.setItem('ev_catalogue', JSON.stringify(c)); } catch { /* quota/private mode */ } })
      // Only block with the error screen when we have NOTHING cached to show; a
      // failed background revalidation must not hide a working (stale) app.
      .catch((e) => { if (!hadCache) setError(e.message); })
      .finally(() => window.clearTimeout(slow));
    // Social proof is non-essential: its failure must never block the app —
    // it fails silently and the home screen renders without it.
    api.socialProof().then(setSocial).catch(() => setSocial(null));
    return () => window.clearTimeout(slow);
  }, []);

  // Terms & Conditions deep link (?terms=1), e.g. from an email invoice.
  const [showTerms, setShowTerms] = useState(false);
  // Privacy Policy deep link (?privacy=1) — also the policy URL Meta requires.
  const [showPrivacy, setShowPrivacy] = useState(false);
  // Manual-order payment link (?pay=<id>&t=<token>), sent by the team over WhatsApp.
  const [payLink, setPayLink] = useState<{ orderId: string; token: string } | null>(null);
  // Manual-order offer link (?offer=<token>): a used/invalid link shows a notice.
  const [offerError, setOfferError] = useState<'used' | 'invalid' | null>(null);
  // Guest feedback link (?event=<id>&fb=<token>): rate without an account.
  const [feedbackLink, setFeedbackLink] = useState<{ event: string; token: string } | null>(null);
  // Auto feedback POP-UP: when a signed-in customer opens the app after their
  // party, surface the same 3-step feedback wizard as an overlay (no link needed).
  const [autoFeedback, setAutoFeedback] = useState<{ event: string; token: string } | null>(null);
  const fbCheckedRef = useRef(false);

  // Returning from a provider's hosted checkout, opening a booking straight from
  // an email's "Track your booking" button (?event=<id>), the Terms link, or a
  // manual-order payment link (?pay=<id>).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const returned = params.get('order');
    const openEvent = params.get('event');
    const feedbackToken = params.get('fb');
    const openPay = params.get('pay');
    if (openEvent && feedbackToken && params.get('rate')) {
      // Post-party feedback link (?event=&fb=&rate=1) — rate this one event, no
      // login needed. The `rate` intent marker is the only thing distinguishing
      // it from the otherwise-identical "view your booking" link handled below.
      setFeedbackLink({ event: openEvent, token: feedbackToken });
      setScreen('feedback');
      history.replaceState({}, '', location.pathname);
    } else if (openEvent && feedbackToken) {
      // "View your booking" link — opens the booking read-only for a customer
      // WITHOUT an account (the signed token authorises it). Stash the token so
      // My Event can load the event, and so a later login/register can claim it.
      setPendingClaim({ eventId: openEvent, fb: feedbackToken });
      setEventId(openEvent);
      setScreen('myevent');
      history.replaceState({}, '', location.pathname);
    } else if (returned) {
      setOrderId(returned);
      setOrderToken(params.get('t'));
      // The provider return URL is shared by success/cancel/failure. Read any
      // outcome hint it carries: our own `r` (see the server note), Tamara's
      // `paymentStatus`, or a generic `status`.
      const hint = (params.get('r') || params.get('paymentStatus') || params.get('status') || '').toLowerCase();
      setReturnState(
        /cancel/.test(hint) ? 'cancel'
          : /fail|declin|reject|expire/.test(hint) ? 'failure'
          : null,
      );
      setScreen('confirming');
      history.replaceState({}, '', location.pathname);
    } else if (openPay) {
      setPayLink({ orderId: openPay, token: params.get('t') ?? '' });
      setScreen('paylink');
      history.replaceState({}, '', location.pathname);
    } else if (openEvent) {
      setEventId(openEvent);
      setScreen('myevent');
      history.replaceState({}, '', location.pathname);
    } else if (params.get('offer')) {
      // Manual-order link: preload the team's chosen products, then drop the
      // customer into the NORMAL checkout to complete their own details and pay.
      const token = params.get('offer')!;
      history.replaceState({}, '', location.pathname);
      api
        .getOffer(token)
        .then((o) => {
          if (!o) { setOfferError('invalid'); return; }
          if (o.status === 'used') { setOfferError('used'); return; }
          setDraft((d) => ({
            ...emptyDraft,
            celebrationType: o.celebrationType || 'kids',
            celebrationTypeChosen: true,
            buildAnswered: true,
            packageId: o.packageId ?? null,
            services: Object.fromEntries((o.services ?? []).map((s: any) => [s.serviceId, Number(s.quantity) || 1])),
            themeId: o.themeId ?? null,
            offerToken: token,
            offerFullPaymentOnly: o.fullPaymentOnly === true,
          }));
          setScreen('checkout');
        })
        .catch(() => setOfferError('invalid'));
    }
    if (params.get('terms')) {
      setShowTerms(true);
      history.replaceState({}, '', location.pathname);
    }
    if (params.get('privacy')) {
      setShowPrivacy(true);
      history.replaceState({}, '', location.pathname);
    }
  }, []);

  // Auto feedback pop-up: once a signed-in customer is in the app (and didn't
  // arrive on a specific deep link), look for a just-finished, still-unrated
  // party and pop the 3-step feedback wizard for it. Runs once per session; a
  // pop-up the customer closes is remembered so it doesn't nag again.
  useEffect(() => {
    if (fbCheckedRef.current || autoFeedback || feedbackLink) return;
    if (deepLinkIntent) return;
    if (!loadAccount()?.token) return;
    if (!['home', 'profile', 'myevent'].includes(screen)) return;
    fbCheckedRef.current = true;
    api
      .events()
      .then((evs: any[]) => {
        let dismissed: string[] = [];
        try { dismissed = JSON.parse(localStorage.getItem('fbDismissed') || '[]'); } catch { /* ignore */ }
        const ev = (evs || []).find(
          (e) => !e.historical && e.needsFeedback && e.feedbackToken && !dismissed.includes(e.id),
        );
        if (ev) setAutoFeedback({ event: ev.id, token: ev.feedbackToken });
      })
      .catch(() => { /* never block the app on the feedback check */ });
  }, [screen, deepLinkIntent, autoFeedback, feedbackLink]);

  const dismissAutoFeedback = () => {
    if (autoFeedback) {
      try {
        const cur: string[] = JSON.parse(localStorage.getItem('fbDismissed') || '[]');
        if (!cur.includes(autoFeedback.event)) localStorage.setItem('fbDismissed', JSON.stringify([...cur, autoFeedback.event]));
      } catch { /* ignore */ }
    }
    setAutoFeedback(null);
  };

  // A booking opened from the signed email link is linked to the account the
  // moment the customer is signed in — whether they already were, or they just
  // logged in / registered and the app reloaded (the token is kept in
  // sessionStorage, which survives that reload). On success the token is cleared
  // and the now-owned booking is shown; a failed claim never blocks the user.
  useEffect(() => {
    const pending = loadPendingClaim();
    if (!pending || !loadAccount()?.token) return;
    let alive = true;
    api
      .claimBooking(pending.eventId, pending.fb)
      .catch(() => { /* expired/invalid token — keep them signed in regardless */ })
      .finally(() => {
        if (!alive) return;
        clearPendingClaim();
        setEventId(pending.eventId);
        setScreen('myevent');
      });
    return () => { alive = false; };
  }, []);

  // Remember the current flow step for a refresh (see loadScreen), and the order
  // being confirmed. Leaving the confirming screen forgets the order.
  useEffect(() => {
    try {
      if (RESTORABLE.has(screen)) sessionStorage.setItem(SCREEN_KEY, screen);
      else sessionStorage.removeItem(SCREEN_KEY);
      if (screen === 'confirming' && orderId) {
        sessionStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId, token: orderToken }));
      } else if (screen !== 'confirming') {
        sessionStorage.removeItem(PENDING_ORDER_KEY);
      }
    } catch { /* storage blocked */ }
  }, [screen, orderId, orderToken]);

  // Browser history: every screen is its own history entry, so the phone's
  // Back button returns to the previous step instead of leaving the site (see
  // nav.ts). The checkout wizard adds one entry per step on top of this.
  useEffect(() => { syncHistory(screen); }, [screen]);
  // Anonymous page analytics (pageTrack.ts): one page view per landing page /
  // screen. The checkout wizard records its own per-step views.
  const onLandingPage = Boolean(landing) || (isDesktop && !enteredApp && !resetToken && !deepLinkIntent);
  const onboarding = !onLandingPage && !profile && !deepLinkIntent;
  useEffect(() => {
    if (onLandingPage) trackPage(window.location.pathname || '/');
    else if (onboarding) trackPage('/app/onboarding');
    else if (screen !== 'checkout') trackPage(`/app/${screen}`, stepFor(screen));
  }, [screen, onLandingPage, onboarding]);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const s = (e.state as { evS?: unknown } | null)?.evS;
      if (typeof s !== 'string') return; // not one of ours (e.g. a #hash change)
      // Only screens that rebuild from the saved draft/state are re-opened by
      // Back/Forward. A payment confirmation, pay link or feedback link is never
      // re-entered from history: it falls back to the home screen.
      const target: Screen = s === 'home' || s === 'profile' || s === 'myevent' || RESTORABLE.has(s) ? (s as Screen) : 'home';
      if (target !== s) { try { history.replaceState({ evS: target }, ''); } catch { /* ignore */ } }
      setScreen(target);
      document.getElementById('screen-scroll')?.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const update = useCallback((patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  }, []);

  // Keep the in-progress party saved so nothing is lost on refresh/close.
  // Debounce the draft write — on low-end phones, JSON.stringify + localStorage
  // on every keystroke (name/address) is wasteful; 400ms after the last change.
  useEffect(() => { const h = window.setTimeout(() => saveDraft(draft), 400); return () => window.clearTimeout(h); }, [draft]);
  // ...but a refresh inside that 400ms window would drop the last change, so
  // flush immediately when the page is being hidden/unloaded.
  useEffect(() => {
    const flush = () => saveDraft(draftRef.current);
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  // Sign-out wipes personal details (address, pin, guest-of-honour, custom-theme
  // brief) from the in-memory draft too, so the flush above can't write them
  // back to storage. The cart selections themselves are kept.
  useEffect(() => {
    const onSignOut = () => {
      const scrubbed = scrubDraftPersonalData(draftRef.current as unknown as Record<string, unknown>) as unknown as Draft;
      draftRef.current = scrubbed;
      saveDraft(scrubbed);
      setDraft(scrubbed);
    };
    window.addEventListener(SIGNED_OUT_EVENT, onSignOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignOut);
  }, []);
  // Same for the shop basket — it used to live in memory only and vanish on refresh.
  useEffect(() => { saveShopCart(shopCart); }, [shopCart]);

  /**
   * Live total. Debounced, and every response is checked against the
   * request that produced it so a slow earlier reply cannot overwrite a
   * newer one.
   */
  const seq = useRef(0);
  useEffect(() => {
    const cart = toCart(draft);
    if (!cart.packageId && cart.services.length === 0) {
      setQuote(null);
      setQuoteError(false);
      return;
    }
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      api
        .quote(cart, draft.offerToken, draft.provider)
        .then((q) => {
          if (mine === seq.current) { setQuote(q); setQuoteError(false); }
        })
        .catch(() => {
          // Keep the last good total on screen if we have one; only flag the
          // error so the customer can retry. A blank cart already returned above.
          if (mine === seq.current) setQuoteError(true);
        });
    }, 180);
    return () => clearTimeout(timer);
  }, [draft, quoteNonce]);

  // `go` is stable across renders, so it reads the draft through a ref
  // rather than closing over a stale copy.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const catalogueRef = useRef(catalogue);
  catalogueRef.current = catalogue;

  /**
   * Central navigation, and the single place the Build gate is enforced.
   *
   * Build Your Own is priced and filtered by celebration type and child
   * count, so the service list must never open with those unanswered.
   * Routing through here means every entry point — home buttons, the
   * celebration cards, the Explore fallback, the bottom nav, and any
   * added later — is gated automatically rather than by remembering.
   */
  const go = useCallback((next: Screen) => {
    const target = next === 'build' && !draftRef.current.buildAnswered ? 'buildIntake' : next;
    // Going to the screen right under this one in the history (an on-screen
    // Back): step back through the history so the phone's Back stays in sync.
    if (navBack(target)) return;
    setScreen(target);
    document.getElementById('screen-scroll')?.scrollTo({ top: 0 });
  }, []);

  /**
   * The intake's own way into Build.
   *
   * It cannot use `go('build')`: the answers are still queued in a state
   * update at that moment, so the gate would read the pre-answer draft
   * and bounce the customer straight back to the questions. This applies
   * the answers and navigates in the same commit, and takes the answers
   * as its argument rather than trusting state — so it is not a general
   * bypass. Every other caller still goes through the gate.
   */
  const startBuild = useCallback((answers: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...answers, buildAnswered: true }));
    setScreen('build');
    document.getElementById('screen-scroll')?.scrollTo({ top: 0 });
  }, []);

  /**
   * One-tap rebooking: pull the exact selections from a past booking into a
   * fresh draft (new date, re-pin) and drop the customer at review & pay.
   */
  const rebook = useCallback(
    async (eventId: string) => {
      const prior = (await api.rebook(eventId)) as Partial<Draft>;
      // Drop nulls so a missing field falls back to the fresh-draft default
      // instead of overwriting it (e.g. `customization: null` would crash the
      // drawing-items step). A head count of 0 means "not recorded" — use the
      // largest per-child quantity from the old booking, else the default.
      const clean = Object.fromEntries(Object.entries(prior).filter(([, v]) => v != null)) as Partial<Draft>;
      const perChildQty = Math.max(0, ...Object.entries(clean.services ?? {})
        .filter(([id]) => catalogueRef.current?.services.find((x) => x.id === id)?.pricing.kind === 'per_child')
        .map(([, q]) => Number(q) || 0));
      setDraft({
        ...emptyDraft,
        ...clean,
        // Options chosen last time (kiosk colours, mascot, dolls, drawing) are
        // carried over when the server returns them.
        stationColors: clean.stationColors ?? {},
        glamDolls: clean.glamDolls ?? [],
        customization: clean.customization ?? emptyDraft.customization,
        referenceImages: clean.referenceImages ?? [],
        childrenCount: (clean.childrenCount ?? 0) > 0 ? clean.childrenCount! : perChildQty || emptyDraft.childrenCount,
        celebrationTypeChosen: true,
        buildAnswered: true,
        eventDate: defaultDate(),
        startTime: '17:00',
        eventDateChosen: false,
        provider: 'ziina', // audit 11 Dec: card rail, not Tabby (see emptyDraft)
        // Fresh booking: force a re-pin instead of silently carrying the old
        // event's location/address through.
        mapPin: null,
        locationTbd: false,
        address: { area: '', street: '', villa: '', details: '' },
      });
      go('checkout');
    },
    [go],
  );

  /**
   * An add-on or tip payment that came back as an in-page Stripe session (no
   * hosted redirect URL): show it on the normal confirming screen, which mounts
   * Stripe and then polls the order like any other payment.
   */
  const startExtraPayment = useCallback(
    (o: { orderId: string; orderToken: string | null; stripe: { clientSecret: string; publishableKey: string }; kind?: 'addon' | 'tip' }) => {
      setPayKind(o.kind ?? null);
      setOrderId(o.orderId);
      setOrderToken(o.orderToken);
      setPayUrl(null);
      setStripeInfo(o.stripe);
      setReturnState(null);
      go('confirming');
    },
    [go],
  );

  const reset = useCallback(() => {
    setDraft({ ...emptyDraft, eventDate: defaultDate() });
    setQuote(null);
    setOrderId(null);
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    // Drop the checkout wizard's saved step + typed guest details too, so the
    // next booking starts clean.
    try { sessionStorage.removeItem('ev_co_step'); sessionStorage.removeItem('ev_co_reg'); } catch { /* ignore */ }
  }, []);

  const shared = useMemo(
    () => ({
      catalogue: catalogue!,
      draft,
      update,
      quote,
      quoteError,
      retryQuote,
      go,
      reset,
      startBuild,
      customerName: loadAccount()?.name || profile?.name || '',
      lang,
      t,
      social,
      shopCart,
      setShopCart,
    }),
    [catalogue, draft, update, quote, quoteError, retryQuote, go, reset, startBuild, profile?.name, lang, t, social, shopCart],
  );

  // Terms deep link (?terms=1, e.g. from an invoice email): like the policy, it
  // answers before the landing page / onboarding / catalogue load, which used
  // to swallow it (a first-time or desktop visitor never saw the Terms).
  if (showTerms) {
    return (
      <Suspense fallback={<ScreenFallback />}>
        <TermsSheet lang={lang} onClose={() => setShowTerms(false)} />
      </Suspense>
    );
  }

  // The policy answers before every other screen, onboarding included. This
  // URL is what Meta and the app stores are pointed at, and a visitor who
  // followed it came to read the policy — not to be asked their name first.
  if (showPrivacy) {
    return (
      <Suspense fallback={<ScreenFallback />}>
        <PrivacySheet lang={lang} onClose={() => setShowPrivacy(false)} />
      </Suspense>
    );
  }

  if (notFound) return <NotFound lang={lang} />;

  // A search-ad arrival is answered before anything else — ahead of the
  // onboarding questions especially. Someone who clicked "balloon decoration
  // dubai" has not agreed to tell us their name yet; asking first is how a
  // paid click becomes a bounce.
  if (landing) {
    return (
      <Landing
        route={landing}
        lang={lang}
        setLang={setLang}
        social={social}
        onStart={() => enterFromLanding(landing)}
      />
    );
  }

  // Desktop/laptop: a bare home visit (no landing slug, no deep link, not yet
  // entered) shows the full marketing website, not the mobile app in a phone
  // frame. Phones keep the direct app; any deep link opens the app on desktop too.
  if (isDesktop && !enteredApp && !landing && !resetToken && !deepLinkIntent) {
    return (
      <Landing
        route={HOME_LANDING}
        home
        lang={lang}
        setLang={setLang}
        social={social}
        onStart={() => enterFromLanding(HOME_LANDING)}
      />
    );
  }

  // Password reset takes precedence over everything (deep link from email).
  if (resetToken) {
    return (
      <Frame lang={lang}>
        <Suspense fallback={<ScreenFallback />}>
          <ResetPassword token={resetToken} t={t} />
        </Suspense>
      </Frame>
    );
  }

  // First run: ask the customer's name and birthday before anything else — but
  // NOT when they followed a deep link (their booking, a feedback/track/pay/offer
  // link); those open straight to what they clicked, so it doesn't look broken.
  if (!profile && !deepLinkIntent) {
    return (
      <Frame lang={lang}>
        <Onboarding onDone={saveProfile} t={t} lang={lang} setLang={setLang} />
      </Frame>
    );
  }

  if (error) {
    return (
      <Frame lang={lang}>
        <div style={{ padding: '60px 34px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ fontSize: 40, marginBottom: 6 }}>🎈</div>
          <div style={{ ...fredoka(21) }}>{t('error.title')}</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.muted, lineHeight: 1.6, margin: '8px 0 22px' }}>
            {t('error.body')}
          </div>
          <button
            onClick={() => { setError(null); api.catalogue().then(setCatalogue).catch((e) => setError(e.message)); }}
            style={{ background: C.pink, color: '#fff', border: 'none', fontWeight: 700, fontSize: 14, padding: '13px 30px', borderRadius: 18, cursor: 'pointer' }}
          >
            {t('common.tryAgain')}
          </button>
          <a href="https://wa.me/971564500777" style={{ marginTop: 14, fontSize: 12.5, fontWeight: 700, color: C.pinkDeep, textDecoration: 'none' }}>
            {t('common.whatsapp')}
          </a>
        </div>
      </Frame>
    );
  }

  if (!catalogue) {
    return (
      <Frame lang={lang}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '40px 24px' }}>
          <Spinner label={t('load.app')} />
          {slowLoad && (
            <>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, textAlign: 'center', lineHeight: 1.6, maxWidth: 270 }}>
                {lang === 'ar'
                  ? 'التحميل ياخذ وقت أطول من المعتاد. لو ما اكتمل، اضغطي إعادة التحميل.'
                  : 'This is taking longer than usual. If it doesn’t finish, tap reload.'}
              </div>
              <button
                onClick={() => location.reload()}
                style={{ background: C.pink, color: '#fff', border: 'none', fontWeight: 700, fontSize: 13, padding: '11px 26px', borderRadius: 16, cursor: 'pointer' }}
              >
                {t('common.tryAgain')}
              </button>
            </>
          )}
        </div>
      </Frame>
    );
  }

  const tabs: Array<{ id: Screen; label: string; icon: string }> = [
    { id: 'home', label: t('nav.home'), icon: '⌂' },
    { id: 'explore', label: t('nav.explore'), icon: '◎' },
    { id: 'myevent', label: t('nav.myevent'), icon: '✦' },
    { id: 'profile', label: t('nav.profile'), icon: '☺' },
  ];

  const showTabs = screen !== 'confirming' && screen !== 'paylink' && screen !== 'feedback';

  return (
    <Frame lang={lang} setLang={setLang}>
      <div
        id="screen-scroll"
        className="scroll"
        style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}
      >
        <Suspense fallback={<ScreenFallback />}>
        {screen === 'home' && <Home {...shared} />}
        {screen === 'explore' && <Explore {...shared} />}
        {screen === 'package' && <PackageDetail {...shared} />}
        {screen === 'buildIntake' && <BuildIntake {...shared} />}
        {screen === 'build' && <Build {...shared} />}
        {(screen === 'theme' || screen === 'custom') && (
          <Themes {...shared} custom={screen === 'custom'} />
        )}
        {screen === 'assistant' && <Assistant {...shared} />}
        {screen === 'designer' && <Designer {...shared} />}
        {screen === 'lead' && <LeadForm {...shared} />}
        {screen === 'movieselect' && <MovieSelect {...shared} />}
        {screen === 'checkout' && (
          <Checkout {...shared} onOrder={(id, embed, tok, stripe) => { setPayKind(null); setOrderId(id); setOrderToken(tok ?? null); setPayUrl(embed ?? null); setStripeInfo(stripe ?? null); go('confirming'); }} />
        )}
        {screen === 'confirming' && orderId && (
          <PaymentReturn
            orderId={orderId}
            token={orderToken}
            embedUrl={payUrl}
            stripe={stripeInfo}
            returnState={returnState}
            initialKind={payKind ?? undefined}
            lang={lang}
            onConfirmed={(id, kind) => {
              setEventId(id); setPayUrl(null); setStripeInfo(null); setReturnState(null);
              // Only a party booking empties the cart — paying for an add-on or a
              // tip must not wipe a new party the customer is building.
              if (kind === 'booking') reset(); else setOrderId(null);
              go(kind === 'tip' && !loadAccount()?.token && !loadPendingClaim() ? 'home' : 'myevent');
            }}
            onShopDone={(kind) => {
              setPayUrl(null); setStripeInfo(null); setReturnState(null); setOrderId(null);
              if (kind === 'shop') setShopCart({});
              go('home');
            }}
            onRetry={(k) => {
              setPayUrl(null); setStripeInfo(null); setReturnState(null); setOrderId(null);
              go(
                k === 'shop' ? 'shopcheckout'
                  : k === 'addon' ? 'myevent'
                  : k === 'tip' ? (feedbackLink ? 'feedback' : 'myevent')
                  : k === 'invoice_pay' ? (payLink ? 'paylink' : 'home')
                  : 'checkout',
              );
            }}
            t={t}
          />
        )}
        {screen === 'myevent' && <MyEvent eventId={eventId} onPickEvent={setEventId} go={go} t={t} lang={lang} onPay={startExtraPayment} />}
        {screen === 'profile' && <Profile go={go} onRebook={rebook} onOpenEvent={(id) => { setEventId(id); go('myevent'); }} t={t} lang={lang} setLang={setLang} />}
        {screen === 'shop' && <Shop {...shared} />}
        {screen === 'shopcheckout' && (
          <ShopCheckout {...shared} onOrder={(id, embed, tok, stripe) => { setOrderId(id); setOrderToken(tok ?? null); setPayUrl(embed ?? null); setStripeInfo(stripe ?? null); go('confirming'); }} />
        )}
        {screen === 'paylink' && payLink && (
          <PayLink orderId={payLink.orderId} token={payLink.token} mapsKey={catalogue.mapsKey} lang={lang} t={t} />
        )}
        {screen === 'feedback' && feedbackLink && (
          <GuestFeedback event={feedbackLink.event} token={feedbackLink.token} t={t} lang={lang} onPay={startExtraPayment} />
        )}
        </Suspense>
      </div>

      {(showTerms || showPrivacy) && (
        <Suspense fallback={null}>
          {showTerms && <TermsSheet lang={lang} onClose={() => setShowTerms(false)} />}
          {showPrivacy && <PrivacySheet lang={lang} onClose={() => setShowPrivacy(false)} />}
        </Suspense>
      )}

      {/* Auto feedback POP-UP for a signed-in customer whose party just finished. */}
      {autoFeedback && (
        <div
          onClick={dismissAutoFeedback}
          style={{ position: 'fixed', inset: 0, background: 'rgba(60,40,52,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 70, overflowY: 'auto' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ position: 'relative', width: '100%', maxWidth: 440 }}>
            <button
              onClick={dismissAutoFeedback}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              style={{ position: 'absolute', top: 6, insetInlineEnd: 6, zIndex: 2, width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.9)', color: C.muted, fontSize: 20, fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,.15)' }}
            >×</button>
            <Suspense fallback={<ScreenFallback />}>
              <GuestFeedback event={autoFeedback.event} token={autoFeedback.token} t={t} lang={lang} onPay={(o) => { setAutoFeedback(null); startExtraPayment(o); }} />
            </Suspense>
          </div>
        </div>
      )}

      {offerError && (
        <div
          onClick={() => { setOfferError(null); setScreen('home'); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(60,40,52,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 60 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 22, padding: '26px 22px', maxWidth: 360, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div style={{ fontSize: 40 }}>{offerError === 'used' ? '✅' : '🔗'}</div>
            <div style={{ ...fredoka(19), margin: '10px 0 6px', color: C.pinkDeep }}>
              {offerError === 'used'
                ? (lang === 'ar' ? 'تم حجز هذا الرابط' : 'This link is already booked')
                : (lang === 'ar' ? 'رابط غير صالح' : 'Link not available')}
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.muted, lineHeight: 1.6 }}>
              {offerError === 'used'
                ? (lang === 'ar' ? 'هذا الرابط استُخدم لحجز سابق. لأي تعديل تواصلي مع فريق إيفنتانا 💕' : 'This link was already used for a booking. Contact the Eventana team for any change 💕')
                : (lang === 'ar' ? 'الرابط غير صحيح أو منتهي. تواصلي مع فريق إيفنتانا لإرسال رابط جديد.' : 'This link is invalid or expired. Please ask the Eventana team for a new one.')}
            </div>
            <button onClick={() => { setOfferError(null); setScreen('home'); }} style={{ marginTop: 18, background: C.pink, color: '#fff', border: 'none', borderRadius: 16, padding: '12px 26px', fontWeight: 800, fontSize: 13.5, cursor: 'pointer' }}>
              {lang === 'ar' ? 'حسناً' : 'OK'}
            </button>
          </div>
        </div>
      )}

      {showTabs && (
        <div
          style={{
            flex: 'none',
            display: 'flex',
            borderTop: `1px solid ${C.pinkLine}`,
            background: '#fff',
            padding: '8px 0 10px',
          }}
        >
          {tabs.map((t) => {
            const active =
              screen === t.id ||
              (t.id === 'explore' &&
                ['package', 'buildIntake', 'build', 'theme', 'custom', 'checkout'].includes(screen));
            return (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                style={{
                  flex: 1,
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  color: active ? C.pinkDeep : C.muted,
                  fontWeight: 700,
                  fontSize: 10.5,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <span style={{ fontSize: 17 }}>{t.icon}</span>
                {t.label}
              </button>
            );
          })}
        </div>
      )}
    </Frame>
  );
}

/** Centered spinner shown for the brief moment a code-split screen's chunk is
 *  being fetched. Fills the scroll area so the layout doesn't jump. */
function ScreenFallback() {
  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 24px' }}>
      <Spinner />
    </div>
  );
}

/** The phone frame. Full-bleed on a real phone, a device card on desktop. */
function Frame({ children, lang = 'en', setLang }: { children: React.ReactNode; lang?: Lang; setLang?: (l: Lang) => void }) {
  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="ev-shell"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 56,
        padding: 'env(safe-area-inset-top) 0 0',
      }}
    >
      {/* Desktop: a branded backdrop + a welcome panel beside the app, so a
          laptop shows a designed page instead of a small phone on empty space.
          Everything here is hidden on phones (the app fills the screen there). */}
      <style>{`
        .ev-shell{background:
          radial-gradient(900px 520px at 12% 8%, #FDE7F1 0%, rgba(253,231,241,0) 60%),
          radial-gradient(900px 520px at 100% 100%, #FCEFE1 0%, rgba(252,239,225,0) 55%),
          linear-gradient(155deg,#FBEAF2 0%,#FBF3EA 100%);}
        .ev-brand{display:none;}
        @media (min-width:900px){.ev-brand{display:flex;}}
        /* Desktop/laptop: a larger app panel (not a tiny phone) — fills most of
           the window height, with a lighter radius so it reads as an app, not a
           phone device. */
        @media (min-width:760px){.ev-frame{width:460px !important;height:min(960px,94vh) !important;border-radius:30px !important;
          box-shadow:0 30px 80px rgba(214,49,127,.22),0 6px 18px rgba(59,54,65,.12) !important;}}
      `}</style>
      <div className="ev-brand" style={{ flexDirection: 'column', maxWidth: 430, padding: 24 }}>
        <div style={{ fontFamily: "'Sacramento', cursive", fontSize: 58, color: C.pinkDeep, lineHeight: 1 }}>Eventana</div>
        <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: 5, textTransform: 'uppercase', color: C.pink, marginTop: 2 }}>Events</div>
        <div style={{ fontSize: 34, fontWeight: 800, color: C.ink, lineHeight: 1.22, marginTop: 24 }}>
          {lang === 'ar' ? 'حفلات لا تُنسى، جاهزة عند بابك 🎈' : 'Unforgettable parties, delivered to your door 🎈'}
        </div>
        <div style={{ fontSize: 16.5, fontWeight: 600, color: C.muted, lineHeight: 1.7, marginTop: 14 }}>
          {lang === 'ar'
            ? 'اختاري باقتك والثيم، وشوفي السعر كامل قبل ما تدفعين — والباقي علينا.'
            : 'Pick your package and theme, see the full price before you pay — and leave the rest to us.'}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 20 }}>
          {(lang === 'ar'
            ? ['🎨 ديكور وبالونات', '🎪 ألعاب وتسلية', '🍿 أكشاك طعام', '📍 كل الإمارات']
            : ['🎨 Decor & balloons', '🎪 Games & fun', '🍿 Food stations', '📍 All Emirates']
          ).map((chip) => (
            <span key={chip} style={{ background: '#fff', border: `1px solid ${C.pinkSoft}`, borderRadius: 999, padding: '8px 14px', fontSize: 13, fontWeight: 700, color: C.ink, boxShadow: '0 2px 8px rgba(214,49,127,.06)' }}>{chip}</span>
          ))}
        </div>
      </div>
      <div
        className="ev-frame"
        style={{
          width: '100%',
          maxWidth: '100vw',
          height: '100dvh',
          maxHeight: '100dvh',
          background: C.cream,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
          boxShadow: '0 10px 40px rgba(59,54,65,.18)',
        }}
      >
        {/* Just the language toggle — no fake phone status bar (the real device
            already shows the time + signal/battery, and the dummy icons looked
            like a menu that went nowhere). */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            padding: '12px 22px 4px',
            flex: 'none',
          }}
        >
          {setLang && (
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              style={{ border: `1px solid ${C.pinkSoft}`, background: '#fff', color: C.pinkDeep, fontWeight: 800, fontSize: 12, borderRadius: 999, padding: '5px 14px', cursor: 'pointer' }}
            >
              {lang === 'ar' ? 'English' : 'عربي'}
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export interface ScreenProps {
  catalogue: Catalogue;
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  quote: QuoteResult | null;
  /** True when the last live-price fetch failed (network blip). */
  quoteError: boolean;
  /** Re-run the live-price fetch on demand (retry button). */
  retryQuote: () => void;
  go: (s: Screen) => void;
  reset: () => void;
  /** Used only by the Build intake — see App.startBuild. */
  startBuild: (answers: Partial<Draft>) => void;
  /** The name captured at first run, shown in greetings. */
  customerName: string;
  /** Current language and its translator. */
  lang: Lang;
  t: TFn;
  /** Real ratings + testimonials from confirmed events (null until loaded). */
  social: {
    packages: Record<string, { avg: number; count: number }>;
    overall: { avg: number; count: number };
    testimonials: Array<{ stars: number; feedback: string; name: string }>;
  } | null;
  /** Standalone shop cart: service id → quantity. */
  shopCart: Record<string, number>;
  setShopCart: (
    updater: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>),
  ) => void;
}
