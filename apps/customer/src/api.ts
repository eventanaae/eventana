/**
 * API client.
 *
 * The app displays totals but never decides them: `quote` is for showing
 * a live figure, and `checkout` sends the CART, not a price. Whatever the
 * server recomputes is what gets charged.
 */
import type { CartInput, Quote } from '@eventana/shared';
import { currentCustomerId, currentFb, currentToken } from './account';
import { attributionPayload, trackCompleteRegistration } from './attribution';

/**
 * Render blueprints can only inject another service's HOST, not a full
 * URL, so accept either and add the scheme when it is missing.
 */
function apiBase(): string {
  const raw = String(
    import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_HOST ?? '',
  ).trim().replace(/\/+$/, '');
  if (!raw) return 'http://localhost:4000';
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

const BASE = apiBase();
export const API_BASE = BASE;

/**
 * Certification helper: a `?qa=<token>` in the page URL reveals the Tabby
 * sandbox method at checkout (for the payment partner's QA). Persisted for the
 * session so it survives navigation. Real customers never have this token.
 */
function qaToken(): string {
  try {
    const fromUrl = new URLSearchParams(location.search).get('qa');
    if (fromUrl) sessionStorage.setItem('ev_qa', fromUrl);
    return sessionStorage.getItem('ev_qa') ?? '';
  } catch { return ''; }
}

/** `?qa=<token>` suffix for checkout calls (Tabby certification only; empty for customers). */
function qaQs(): string {
  const t = qaToken();
  return t ? `?qa=${encodeURIComponent(t)}` : '';
}

/**
 * True in a browser driven by automation (Playwright, Puppeteer, Selenium all
 * set `navigator.webdriver`). Our own CI E2E suite walks the whole booking
 * flow against the live site on every push; its mobile user agent looks like a
 * real phone, so the server's user-agent bot filter cannot see it. On 7-9 Dec
 * those runs were ~95% of all recorded page views and quotes, which made the
 * booking funnel unreadable. Analytics skips them here instead.
 */
export function isAutomatedBrowser(): boolean {
  try { return typeof navigator !== 'undefined' && navigator.webdriver === true; } catch { return false; }
}

/** The random per-browser analytics id (hashed server-side); null when storage
 *  is blocked or the browser is automated (so no visit, page view or quote is
 *  attributed to a test run). */
export function visitorId(): string | null {
  if (isAutomatedBrowser()) return null;
  try {
    let vid = localStorage.getItem('ev_vid');
    if (!vid) {
      vid = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem('ev_vid', vid);
    }
    return vid;
  } catch { return null; }
}

/** Owner, 11 Dec: a visitor counts only after keeping the page open this long
 *  (tab visible). Someone who opens a link and closes it within a second, or a
 *  link-preview fetch, is not a visitor. Matches REAL_VISIT_SECONDS in the API. */
const REAL_VISIT_MS = 3000;

/**
 * Anonymous visit ping for the website funnel: a random per-browser id (kept
 * in localStorage, hashed server-side), once per session, sent only after
 * REAL_VISIT_MS of visible time. Never throws. No personal data, no cookies.
 */
export function trackVisit(): void {
  try {
    const vid = visitorId();
    if (!vid) return;
    if (sessionStorage.getItem('ev_tracked')) return; // one ping per session
    let visibleMs = 0;
    let since: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ping = () => {
      try {
        document.removeEventListener('visibilitychange', onVis);
        if (sessionStorage.getItem('ev_tracked')) return;
        sessionStorage.setItem('ev_tracked', '1');
        void fetch(`${BASE}/api/track`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ vid, engaged: true }),
          keepalive: true,
        }).catch(() => {});
      } catch { /* ignore */ }
    };
    const start = () => {
      since = Date.now();
      timer = setTimeout(ping, Math.max(0, REAL_VISIT_MS - visibleMs));
    };
    const pause = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (since != null) { visibleMs += Date.now() - since; since = null; }
    };
    // Only time with the tab on screen counts (a tab opened in the background
    // and never looked at is not a visit).
    const onVis = () => { if (document.visibilityState === 'hidden') pause(); else if (since == null) start(); };
    document.addEventListener('visibilitychange', onVis);
    if (document.visibilityState !== 'hidden') start();
  } catch { /* private mode / storage blocked — ignore */ }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// The free-tier API sleeps after ~15 min idle and cold-starts on the next
// request (~50s). Retry through that window so the app reconnects on its own
// instead of showing "Can't reach Eventana". A thrown fetch reached nothing
// (safe to retry); a gateway 5xx is only retried for idempotent GETs.
const COLD_START_BACKOFF_MS = [2000, 4000, 6000, 8000, 10000, 12000];

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = currentToken();
  const idempotent = (init.method ?? 'GET').toUpperCase() === 'GET';
  const opts: RequestInit = {
    ...init,
    headers: {
      'content-type': 'application/json',
      // The signed token identifies the customer. (The old x-customer-id header
      // is gone: the server never read it for scoping, and sending it tripped
      // CORS preflight because it isn't in the API's allowed-headers list.)
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  };
  let res: Response;
  let attempt = 0;
  for (;;) {
    try {
      res = await fetch(`${BASE}${path}`, opts);
      const gateway = res.status === 502 || res.status === 503 || res.status === 504;
      if (gateway && idempotent && attempt < COLD_START_BACKOFF_MS.length) {
        await sleep(COLD_START_BACKOFF_MS[attempt++]);
        continue;
      }
      break;
    } catch (err) {
      // Only retry idempotent (GET) requests — a thrown fetch on a POST may have
      // reached the server and been applied, so re-sending could double-book.
      if (idempotent && attempt < COLD_START_BACKOFF_MS.length) { await sleep(COLD_START_BACKOFF_MS[attempt++]); continue; }
      throw err;
    }
  }
  const text = await res.text();
  // A non-JSON body (proxy/WAF HTML error page) must not crash with a raw
  // SyntaxError — fall back to null and let the status drive the message.
  let body: any = null;
  if (text) { try { body = JSON.parse(text); } catch { body = null; } }
  if (!res.ok) {
    const err = new Error(body?.message ?? body?.error ?? `Request failed (${res.status})`);
    Object.assign(err, { status: res.status, body });
    throw err;
  }
  return body as T;
}

export interface Catalogue {
  celebrationTypes: Array<{ id: string; label: string; sub: string; labelAr?: string; subAr?: string; gradient: string; route: 'explore' | 'build' }>;
  categories: Array<{ id: string; name: string; note: string; celebrationTypes: string[]; sortOrder: number }>;
  services: Array<{
    id: string; name: string; categoryId: string; priceFils: number;
    shortDescription: string; detail: string | null;
    pricing: { kind: string; minChildren?: number; minQuantity?: number };
    isInflatable: boolean; isFoodStation: boolean; needsAdminReview: boolean;
    celebrationTypes: string[]; badge: string | null; gradient: string;
    extraServingFils: number | null; requiresAssets: string[];
  }>;
  packages: Array<{
    id: string; name: string; priceFils: number; capacity: string; durationHours: number;
    tag: string; gradient: string; hasCastleChoice: boolean; celebrationType: string;
    coverImageUrl: string | null; gallery: string[];
    items: Array<{ name: string; detail: string; assets: string[] }>;
  }>;
  themes: Array<{
    id: string; name: string; tags: string[]; colors: string[]; gradient: string;
    coverImageUrl: string | null; gallery: string[]; popular: boolean; featured: boolean; celebrationType: string;
  }>;
  themeTags: string[];
  castleVariants: Array<{ code: string; name: string; swatch: string }>;
  deliveryZones: Array<{ zoneName: string; emirate: string; feeFils: number | null; available: boolean; specialConditions: string | null }>;
  rules: Record<string, number | boolean>;
  startTimes: string[];
  notices: Record<string, string>;
  missingServiceNotes: Record<string, string>;
  paymentMethods: Array<{ name: string; label: string; tagline: string; mode: string }>;
  /** Tabby promo snippet config (PUBLIC key + merchant code); null when Tabby is not offered. */
  tabbyPromo?: { publicKey: string; merchantCode: string; live: boolean } | null;
  mapsKey: string | null;
}

export interface QuoteResult extends Quote {
  unavailable: string[];
  totalDisplay: string;
}

/** Server-computed checkout total for the current cart + discount choices. */
export interface CheckoutTotalPreview {
  subtotalFils: number;
  totalFils: number;
  promoFils: number;
  freeDeliveryFils: number;
  creditFils: number;
  pointsFils: number;
  byoDiscountFils: number;
  /** The Build-Your-Own discount was replaced by a bigger single discount. */
  droppedByo: boolean;
  allowStacking: boolean;
}

export const api = {
  catalogue:() => request<Catalogue>('/api/catalogue' + (qaToken() ? `?qa=${encodeURIComponent(qaToken())}` : '')),

  socialProof: () =>
    request<{
      packages: Record<string, { avg: number; count: number }>;
      overall: { avg: number; count: number };
      testimonials: Array<{ stars: number; feedback: string; name: string }>;
    }>('/api/social-proof'),

  /**
   * The guest feedback link (?event=<id>&fb=<token>). No login: the signed
   * token itself authorises rating exactly this one event, so a customer who
   * booked without an account can still leave feedback.
   */
  guestFeedbackInfo: (event: string, token: string) =>
    request<{ eventId: string; eventDate: string | null; honour: string | null; rating: { stars: number; feedback: string | null } | null }>(
      `/api/public/feedback?event=${encodeURIComponent(event)}&t=${encodeURIComponent(token)}`,
    ),
  submitGuestFeedback: (event: string, token: string, stars: number, feedback?: string) =>
    request<{ ok: true; stars: number }>('/api/public/feedback', {
      method: 'POST',
      body: JSON.stringify({ event, t: token, stars, feedback }),
    }),

  weather: (lat: number, lng: number, date: string) =>
    request<{
      available: boolean; reason?: string; date?: string;
      tempMax?: number; tempMin?: number; precipMm?: number; windMax?: number;
      emoji?: string; label?: string; outdoorNote?: string;
    }>(`/api/weather?lat=${lat}&lng=${lng}&date=${date}`),

  quote: (cart: CartInput, offerToken?: string | null, provider?: string | null, opts: { probe?: boolean } = {}) => {
    // `vid` (the anonymous analytics id) lets the server log the price this
    // visitor was shown; it never changes the price. A `probe` (checkout
    // looking for the first free date) is not shown to anyone, so it is sent
    // without one and never lands in the price log.
    const vid = opts.probe ? null : visitorId();
    return request<QuoteResult>('/api/quote', { method: 'POST', body: JSON.stringify({ ...cart, ...(offerToken ? { offerToken } : {}), ...(provider ? { provider } : {}), ...(vid ? { vid } : {}) }) });
  },

  /** A manual-order offer link — the products the team pre-selected. */
  getOffer: (token: string) =>
    request<{
      status: 'open' | 'used';
      celebrationType: string;
      packageId: string | null;
      services: Array<{ serviceId: string; quantity: number }>;
      themeId: string | null;
      items: Array<{ label: string; quantity: number; amountDisplay: string }>;
      subtotalDisplay: string;
      /** Owner, 9 Dec: a discounted offer takes full payment only (card / Apple Pay), no Tabby or Tamara. */
      fullPaymentOnly?: boolean;
    }>(`/api/offer/${encodeURIComponent(token)}`),

  startTimes: (hours?: number) =>
    request<Array<{ value: string; allowed: boolean }>>(`/api/start-times${hours && hours > 0 ? `?hours=${hours}` : ''}`),

  checkout: (
    cart: unknown,
    provider: string,
    discounts?: { promoCode?: string | null; useCredit?: boolean; redeemPoints?: boolean },
    termsAccepted?: boolean,
    guest?: { name: string; phone: string; backupPhone: string; email: string },
    offerToken?: string | null,
    /** Stable per checkout attempt: a re-submit of the same attempt (double tap,
     *  lost response) is answered with the existing order, never a second one. */
    idempotencyKey?: string,
    lang?: 'en' | 'ar',
  ) =>
    request<{
      orderId: string; orderToken: string; checkoutUrl: string | null; embeddedUrl?: string | null;
      clientSecret?: string | null; publishableKey?: string | null; eligible: boolean;
      totalFils: number; holdExpiresAt: string;
    }>('/api/checkout' + qaQs(), {
      method: 'POST',
      body: JSON.stringify({
        cart, customerId: currentCustomerId(), provider, discounts, termsAccepted, guest,
        offerToken: offerToken || undefined,
        idempotencyKey: idempotencyKey || undefined,
        lang: lang || undefined,
        // Which ad brought them here, if any — the server reports the paid
        // booking back to Meta against it.
        attribution: attributionPayload(),
      }),
    }),

  /** Standalone shop checkout — custom printed & digital goods, no party. */
  shopCheckout: (body: {
    items: Array<{ serviceId: string; quantity: number }>;
    emirate: string | null;
    address?: { area?: string; street?: string; villa?: string; details?: string } | null;
    customization?: { refImages?: string[]; wantDraw?: boolean } | null;
    provider: string;
    termsAccepted: boolean;
    guest?: { name: string; phone: string; backupPhone: string; email: string };
  }) =>
    request<{
      orderId: string; orderToken: string; checkoutUrl: string | null; embeddedUrl?: string | null;
      clientSecret?: string | null; publishableKey?: string | null;
      eligible: boolean; totalFils: number; readyBy: string;
    }>('/api/shop/checkout' + qaQs(), {
      method: 'POST',
      body: JSON.stringify({ ...body, attribution: attributionPayload() }),
    }),

  /** `email`: a guest's contact email, so a personal code sent to it applies without signing in. */
  checkPromo: (code: string, subtotalFils: number, email?: string, ctx?: { cart: unknown; provider?: string | null; offerToken?: string | null }) =>
    request<{ ok: boolean; code?: string; amountFils?: number; freeDelivery?: boolean; reason?: string }>(
      '/api/promo/check',
      {
        method: 'POST',
        // With the cart, the server judges the code on the same bases checkout uses
        // (pre-BYO price for min spend, party value for percent codes).
        body: JSON.stringify({
          code,
          subtotalFils,
          email: email || undefined,
          cart: ctx?.cart,
          provider: ctx?.provider || undefined,
          offerToken: ctx?.offerToken || undefined,
        }),
      },
    ),

  /**
   * What checkout will REALLY charge for this cart + discount choices — the
   * server runs the same pricing and no-stacking discount rule as checkout.
   * `final` is null if the server could not price the cart.
   */
  previewTotal: (args: {
    cart: unknown;
    provider?: string | null;
    offerToken?: string | null;
    promoCode?: string | null;
    useCredit?: boolean;
    redeemPoints?: boolean;
    email?: string;
  }) =>
    request<{ ok: boolean; code?: string; reason?: string; final: CheckoutTotalPreview | null }>('/api/promo/check', {
      method: 'POST',
      body: JSON.stringify({
        code: args.promoCode || undefined,
        email: args.email || undefined,
        cart: args.cart,
        provider: args.provider || undefined,
        offerToken: args.offerToken || undefined,
        useCredit: args.useCredit ?? false,
        redeemPoints: args.redeemPoints ?? false,
      }),
    }),

  register: async (body: { name: string; email: string; phone: string; backupPhone?: string; password: string; referralCode?: string; dateOfBirth?: string }) => {
    const res = await request<{ customerId: string; name: string; email: string; phone: string; token: string; referralCode: string; welcomeCreditFils: number; claimEmailSent?: boolean; message?: string }>(
      '/api/customers/register',
      { method: 'POST', body: JSON.stringify({ ...body, attribution: attributionPayload() }) },
    );
    // The email already holds past (guest) bookings: no account is created here.
    // The server emailed a "finish setting up your account" link instead, so
    // surface that as a typed outcome the callers can show — never sign in.
    if (res?.claimEmailSent) {
      const err = new Error(res.message ?? 'We emailed you a link to finish setting up your account.');
      Object.assign(err, { status: 202, body: { error: 'claim_email_sent', message: res.message } });
      throw err;
    }
    // Middle-of-funnel conversion → Meta (pixel; the server mirrors it via CAPI).
    trackCompleteRegistration(res.customerId);
    return res;
  },

  me: () =>
    request<{ name: string; email: string; phone: string; backupPhone: string | null; dateOfBirth: string | null }>(
      '/api/customers/me',
    ),

  updateMe: (body: { name?: string; phone?: string; backupPhone?: string; dateOfBirth?: string }) =>
    request<{ ok: boolean }>('/api/customers/me', { method: 'PATCH', body: JSON.stringify(body) }),

  login: (body: { email: string; password: string }) =>
    request<{ customerId: string; name: string; email: string; phone: string; token: string; referralCode: string | null }>(
      '/api/customers/login',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  forgotPassword: (email: string) =>
    request<{ ok: boolean }>('/api/customers/forgot', { method: 'POST', body: JSON.stringify({ email }) }),

  resetPassword: (token: string, password: string) =>
    request<{ customerId: string; name: string; email: string; phone: string; token: string }>(
      '/api/customers/reset',
      { method: 'POST', body: JSON.stringify({ token, password }) },
    ),

  order: (orderId: string, token?: string) =>
    request<{
      orderId: string; status: string; kind: string; paymentStatus: string; eventId: string | null;
      confirmed: boolean; totalDisplay: string; totalFils: number;
    }>(`/api/orders/${orderId}${token ? `?t=${encodeURIComponent(token)}` : ''}`),

  // Manual-order payment link (opened from a Manager-sent WhatsApp link).
  payLinkLoad: (orderId: string, t: string) =>
    request<any>(`/api/orders/${orderId}/paylink?t=${encodeURIComponent(t)}`),
  payLinkSave: (orderId: string, t: string, body: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/orders/${orderId}/paylink?t=${encodeURIComponent(t)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  payLinkPay: (orderId: string, t: string) =>
    request<{ clientSecret?: string | null; publishableKey?: string | null; eligible?: boolean; alreadyPaid?: boolean }>(
      `/api/orders/${orderId}/paylink/pay?t=${encodeURIComponent(t)}`,
      { method: 'POST' },
    ),

  events: () => request<any[]>('/api/events'),
  // When the booking was opened from the signed email link, pass its token so an
  // account-less viewer is authorised read-only (the server also accepts it for
  // a logged-in owner). A signed-in owner with no pending token loads normally.
  event: (eventId: string) => {
    const fb = currentFb();
    return request<any>(`/api/events/${eventId}${fb ? `?fb=${encodeURIComponent(fb)}` : ''}`);
  },

  /** Link a booking opened from the signed email link onto the signed-in
   *  account (uses the normal auth headers). Called right after login/register. */
  claimBooking: (eventId: string, fb: string) =>
    request<{ ok: true }>(`/api/events/${eventId}/claim`, {
      method: 'POST',
      body: JSON.stringify({ fb }),
    }),

  rebook: (eventId: string) => request<Record<string, unknown>>(`/api/events/${eventId}/rebook`),

  cancellationQuote: (eventId: string) =>
    request<any>(`/api/events/${eventId}/cancellation-quote`),

  cancelEvent: (eventId: string, reason?: string) =>
    request<any>(`/api/events/${eventId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    }),

  reschedule: (eventId: string, date: string, startTime: string) =>
    request<{ ok: boolean; date: string; startTime: string; endTime: string }>(
      `/api/events/${eventId}/reschedule`,
      { method: 'POST', body: JSON.stringify({ date, startTime }) },
    ),

  rewards: () =>
    request<{
      points: number; redeemableFils: number; referralCode: string | null; creditFils: number;
      lifetimeEarned: number; tier: string;
      nextTier: string | null; pointsToNextTier: number; progressPct: number;
      vouchers: Array<{ code: string; amountFils: number; minSpendFils: number; expiresAt: string | null }>;
      history: Array<{ points: number; reason: string; at: string | null }>;
    }>('/api/rewards'),

  addonQuote: (eventId: string, body: unknown) =>
    request<any>(`/api/events/${eventId}/addons/quote`, { method: 'POST', body: JSON.stringify(body) }),

  addonCheckout: (eventId: string, body: unknown) =>
    request<{ orderId: string; orderToken?: string; checkoutUrl: string | null; embeddedUrl?: string | null; clientSecret?: string | null; publishableKey?: string | null }>(
      `/api/events/${eventId}/addons/checkout` + qaQs(),
      { method: 'POST', body: JSON.stringify(body) },
    ),

  sendMessage: (eventId: string, body: string) =>
    request<any>(`/api/events/${eventId}/messages`, { method: 'POST', body: JSON.stringify({ body }) }),

  designDecision: (eventId: string, version: number, decision: 'approve' | 'request_changes', note?: string) =>
    request<any>(`/api/events/${eventId}/designs/${version}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  setupPhoto: (eventId: string, itemKey: string, description: string, photoUrl?: string) =>
    request<{ id: number; url: string | null; note: string | null }>(`/api/events/${eventId}/setup-photos`, {
      method: 'POST',
      body: JSON.stringify({ itemKey, description, photoUrl }),
    }),

  deleteSetupPhoto: (eventId: string, id: number) =>
    request<{ ok: true }>(`/api/events/${eventId}/setup-photos/${id}`, { method: 'DELETE' }),

  /** Sign + upload an event photo straight to Cloudinary; returns its URL. */
  uploadEventImage: async (eventId: string, file: File): Promise<string> => {
    const s = await request<any>(`/api/events/${eventId}/uploads/sign`, { method: 'POST', body: JSON.stringify({}) });
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', s.apiKey);
    form.append('timestamp', String(s.timestamp));
    form.append('signature', s.signature);
    form.append('folder', s.folder);
    if (s.allowedFormats) form.append('allowed_formats', s.allowedFormats); // signed (audit 11 Dec)
    const res = await fetch(s.uploadUrl, { method: 'POST', body: form });
    const j = await res.json();
    if (!res.ok) throw new Error(j?.error?.message ?? 'Upload failed');
    return j.secure_url as string;
  },

  /** Upload a custom-theme reference image (pre-booking) → returns its URL. */
  uploadThemeRef: async (file: File): Promise<string> => {
    const s = await request<any>('/api/customers/uploads/sign', { method: 'POST', body: JSON.stringify({}) });
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', s.apiKey);
    form.append('timestamp', String(s.timestamp));
    form.append('signature', s.signature);
    form.append('folder', s.folder);
    if (s.allowedFormats) form.append('allowed_formats', s.allowedFormats); // signed (audit 11 Dec)
    const res = await fetch(s.uploadUrl, { method: 'POST', body: form });
    const j = await res.json();
    if (!res.ok) throw new Error(j?.error?.message ?? 'Upload failed');
    return j.secure_url as string;
  },

  /** Fetch the signed Apple Wallet pass and return a blob URL to open it. */
  walletPass: async (eventId: string): Promise<string> => {
    const token = currentToken();
    const res = await fetch(`${BASE}/api/events/${eventId}/pass`, {
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) throw new Error('Pass not available yet.');
    return URL.createObjectURL(await res.blob());
  },

  rateEvent: (eventId: string, stars: number, feedback?: string) =>
    request<{ stars: number; feedback: string | null }>(`/api/events/${eventId}/rating`, {
      method: 'POST',
      body: JSON.stringify({ stars, feedback }),
    }),

  tipCheckout: (eventId: string, amountFils: number, memberId: string | null, fb?: string | null) =>
    request<{ orderId: string; orderToken?: string; checkoutUrl: string | null; embeddedUrl?: string | null; clientSecret?: string | null; publishableKey?: string | null }>(
      `/api/events/${eventId}/tip/checkout` + qaQs(),
      // Pass the signed feedback token so an account-less customer can still tip.
      { method: 'POST', body: JSON.stringify({ amountFils, memberId, provider: 'stripe', t: fb ?? currentFb() ?? undefined }) },
    ),

  assistant: (question: string, celebrationType: string) =>
    request<{ reply: string; escalated: boolean; references: Array<{ kind: string; id: string; name: string }> }>(
      '/api/assistant',
      { method: 'POST', body: JSON.stringify({ question, celebrationType }) },
    ),

  /** Website lead capture — a visitor leaves their number for a callback. */
  lead: (input: { name: string; phone: string; email?: string; message?: string; emirate?: string }) =>
    request<{ ok: true; code: string | null }>('/api/lead', { method: 'POST', body: JSON.stringify(input) }),

  plan: (body: { celebrationType: string; childrenCount: number; budgetFils?: number | null; age?: string }) =>
    request<{
      kind: string; celebrationType: string; packageId: string | null;
      services: Record<string, number>; themeId: string | null; themeName: string | null;
      estTotalFils: number; summary: string;
    }>('/api/plan', { method: 'POST', body: JSON.stringify(body) }),

  /** AI Event Designer: theme + budget → party concept priced from the live catalogue. */
  design: (body: {
    celebrationType: string; themeId?: string | null; themeText?: string | null; budgetAed?: number | null;
    childrenCount: number; age?: string | null; notes?: string | null; lang?: 'en' | 'ar';
  }) => request<any>('/api/design', { method: 'POST', body: JSON.stringify(body) }),
};
