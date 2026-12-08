/**
 * Runtime configuration.
 *
 * Every provider secret is read from the process environment and nowhere
 * else. Nothing here is ever written to the database, returned by an API
 * route, logged, or shipped to the mobile app (Tabby spec §1.4).
 *
 * A provider whose secret is absent runs in SIMULATED mode: the checkout
 * flow, webhook handling, state machine and inventory rules all execute
 * for real against a local fake of the provider, so the engine is fully
 * testable before Eventana holds any merchant account. Simulated mode is
 * reported honestly through /api/admin/integrations and refuses to start
 * in production.
 */
import 'dotenv/config';

const env = process.env;

export type ProviderMode = 'live' | 'sandbox' | 'simulated' | 'disabled';

export interface ProviderConfig {
  name: 'tabby' | 'tamara' | 'ziina' | 'stripe';
  mode: ProviderMode;
  publicKey: string | null;
  secretKey: string | null;
  merchantCode: string | null;
  webhookSecret: string | null;
  baseUrl: string;
  /** Human-readable list of what is still missing to go live. */
  missing: string[];
}

function providerConfig(
  name: ProviderConfig['name'],
  opts: {
    publicKey?: string;
    secretKey?: string;
    merchantCode?: string;
    webhookSecret?: string;
    sandboxUrl: string;
    liveUrl: string;
    requires: Array<'publicKey' | 'secretKey' | 'merchantCode' | 'webhookSecret'>;
    /** Retire a provider: never offered for new payments (historical orders
     *  can still be refunded/reconciled via getProvider). */
    disabled?: boolean;
    /** QA override: run this provider against its SANDBOX (with non-live test
     *  credentials) even in a live deployment, so a payment partner can certify
     *  the integration without flipping the whole store off live. Visibility is
     *  gated separately (a secret QA token) so real customers never see it. */
    forceSandbox?: boolean;
  },
): ProviderConfig {
  const values = {
    publicKey: opts.publicKey ?? null,
    secretKey: opts.secretKey ?? null,
    merchantCode: opts.merchantCode ?? null,
    webhookSecret: opts.webhookSecret ?? null,
  };
  const missing = opts.requires.filter((k) => !values[k]);
  const declared = (env.EVENTANA_PAYMENT_MODE ?? 'sandbox').toLowerCase();

  // A provider only ever handles REAL money with a complete set of
  // NON-TEST credentials. Tabby issues sk_test_/pk_test_ keys; those must
  // never run in a live deployment.
  const looksTest = [values.publicKey, values.secretKey, values.merchantCode].some(
    (v) => typeof v === 'string' && /^(sk|pk)_test_/i.test(v),
  );

  let mode: ProviderMode;
  if (opts.disabled) {
    // Retired provider — always off for new payments.
    mode = 'disabled';
  } else if (opts.forceSandbox && missing.length === 0) {
    // QA sandbox override (see forceSandbox): treat as sandbox even in a live
    // deployment. Requires a complete set of (test) credentials.
    mode = 'sandbox';
  } else if (declared === 'live') {
    // Live deployment: activate providers that are genuinely
    // production-ready; disable the rest rather than blocking the whole app.
    mode = missing.length > 0 || looksTest ? 'disabled' : 'live';
  } else {
    // Sandbox / development: a provider with no secrets runs simulated.
    mode = missing.length > 0 ? 'simulated' : 'sandbox';
  }

  return {
    name,
    mode,
    ...values,
    baseUrl: mode === 'live' ? opts.liveUrl : opts.sandboxUrl,
    missing,
  };
}

/**
 * Accepts either a full URL or a bare hostname.
 *
 * Render blueprints can only pass another service's `host`
 * (`eventana-api.onrender.com`), not a full URL, so the scheme is added
 * here. Taking the host rather than hardcoding a URL matters: if a
 * subdomain is already taken Render appends a suffix, and a hardcoded
 * URL would then point at nothing.
 */
function toUrl(value: string | undefined, fallback: string): string {
  const raw = (value ?? '').trim().replace(/\/+$/, '');
  if (!raw) return fallback;
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

/** Cloudinary creds from CLOUDINARY_URL or the three separate vars. */
function parseCloudinary(): { cloudName: string | null; apiKey: string | null; apiSecret: string | null } {
  const url = env.CLOUDINARY_URL;
  if (url) {
    const m = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(url.trim());
    if (m && !m[1].startsWith('<') && !m[2].startsWith('<')) {
      return { apiKey: m[1], apiSecret: m[2], cloudName: m[3] };
    }
  }
  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME ?? null,
    apiKey: env.CLOUDINARY_API_KEY ?? null,
    apiSecret: env.CLOUDINARY_API_SECRET ?? null,
  };
}

export const config = {
  port: Number(env.PORT ?? 4000),
  host: env.HOST ?? '0.0.0.0',
  nodeEnv: env.NODE_ENV ?? 'development',
  databaseUrl:
    env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/eventana',

  /** Public base URL of this API — used for provider return/webhook URLs. */
  publicApiUrl: toUrl(env.PUBLIC_API_URL ?? env.PUBLIC_API_HOST, 'http://localhost:4000'),
  /** Public base URL of the customer app — used for provider redirects. */
  publicAppUrl: toUrl(env.PUBLIC_APP_URL ?? env.PUBLIC_APP_HOST, 'http://localhost:5173'),
  /**
   * Hosted Eventana logo shown at the top of customer emails. Defaults to the
   * file the customer app serves from apps/customer/public/email-logo.png;
   * override with EMAIL_LOGO_URL. Empty string disables it (text wordmark).
   */
  emailLogoUrl:
    env.EMAIL_LOGO_URL ??
    `${toUrl(env.PUBLIC_APP_URL ?? env.PUBLIC_APP_HOST, 'http://localhost:5173').replace(/\/$/, '')}/email-logo.png`,
  /** Public base URL of the internal dashboard. */
  publicDashboardUrl: toUrl(
    env.PUBLIC_DASHBOARD_URL ?? env.PUBLIC_DASHBOARD_HOST,
    'http://localhost:5174',
  ),

  /** Public contact number shown to customers/businesses in marketing emails. */
  contact: {
    whatsapp: env.CONTACT_WHATSAPP ?? '971564500777', // E.164 digits for wa.me
    phoneDisplay: env.CONTACT_PHONE_DISPLAY ?? '056 450 0777',
  },

  /**
   * Allowed browser origins. The two app URLs are always allowed (a
   * deployment where the API rejects its own front ends is never what is
   * wanted), plus anything listed explicitly in CORS_ORIGINS.
   */
  corsOrigins: [
    ...new Set(
      [
        // The production customer app is served from the custom brand domain,
        // but a Render blueprint can only inject the *.onrender.com host into
        // PUBLIC_APP_HOST — so the brand domain would never reach this allowlist
        // and every API call from eventanauae.com fails CORS preflight, leaving
        // the site stuck on "Loading Eventana…". Bake the brand domains in so
        // CORS never silently depends on an env var that can be dropped.
        'https://eventanauae.com',
        'https://www.eventanauae.com',
        // The raw Render deploy URLs, so opening the app/dashboard directly at
        // *.onrender.com (e.g. for a quick test) isn't silently CORS-blocked.
        'https://eventana-customer.onrender.com',
        'https://eventana-dashboard.onrender.com',
        toUrl(env.PUBLIC_APP_URL ?? env.PUBLIC_APP_HOST, 'http://localhost:5173'),
        toUrl(env.PUBLIC_DASHBOARD_URL ?? env.PUBLIC_DASHBOARD_HOST, 'http://localhost:5174'),
        ...(env.CORS_ORIGINS ?? '').split(',').map((s) => toUrl(s, '')),
      ]
        .map((s) => s.trim().replace(/\/$/, ''))
        .filter(Boolean),
    ),
  ],

  /** Staff token for dashboard/admin routes. Replace with real SSO. */
  staffToken: env.STAFF_TOKEN ?? 'dev-staff-token',

  /** Secret token that reveals the Tabby sandbox method at checkout for the
   *  payment partner's QA (via ?qa=<token>). Absent → Tabby is never listed
   *  unless it is genuinely live. */
  tabbyQaToken: env.TABBY_QA_TOKEN ?? null,

  /** True when this deployment declares it takes real money. */
  paymentModeLive: (env.EVENTANA_PAYMENT_MODE ?? '').toLowerCase() === 'live',

  /** Svix signing secret ("whsec_…") for the Resend webhook. Absent → the
   *  webhook rejects every delivery (fail closed). */
  resendWebhookSecret: env.RESEND_WEBHOOK_SECRET ?? null,

  /** How often the reconciliation sweep runs, ms. */
  reconcileIntervalMs: Number(env.RECONCILE_INTERVAL_MS ?? 5 * 60_000),
  /** An order Processing longer than this is chased via retrieve-payment. */
  reconcileStuckAfterMs: Number(env.RECONCILE_STUCK_AFTER_MS ?? 10 * 60_000),
  /** Unresolved beyond this and operations is alerted. */
  reconcileAlertAfterMs: Number(env.RECONCILE_ALERT_AFTER_MS ?? 30 * 60_000),

  googleMapsApiKey: env.GOOGLE_MAPS_API_KEY ?? null,

  /**
   * Where the team / driver departs from (Eventana's base / warehouse) — the
   * ORIGIN for auto-ETA. Either an address string or "lat,lng". Absent → ETA
   * auto-calculation reports unavailable and the manual field still works.
   */
  eventanaBase: env.EVENTANA_BASE_LOCATION ?? null,

  /**
   * Google Calendar sync (service-account model). Paste the whole service
   * account JSON key into GOOGLE_SERVICE_ACCOUNT_JSON and share the target
   * calendar with that account's email; GOOGLE_CALENDAR_ID is the calendar
   * every confirmed booking is written to. Absent → sync is a silent no-op.
   */
  googleCalendar: {
    // Accept the raw JSON, or (preferred) a base64 of it — base64 is a single
    // clean token with no quotes/newlines to corrupt in an env var.
    serviceAccountJson:
      env.GOOGLE_SERVICE_ACCOUNT_JSON ??
      (env.GOOGLE_SERVICE_ACCOUNT_B64
        ? Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_B64, 'base64').toString('utf8')
        : null),
    calendarId: env.GOOGLE_CALENDAR_ID ?? null,
  },

  /**
   * Transactional/marketing email (Resend). RESEND_API_KEY enables real
   * sending; EMAIL_FROM is the verified sender. Absent → campaigns can be
   * composed and queued but sending is a no-op (mode 'disabled').
   */
  email: {
    resendApiKey: env.RESEND_API_KEY ?? null,
    from: env.EMAIL_FROM ?? 'Eventana <onboarding@resend.dev>',
    // Where marketing replies go so a customer/company reply reaches a real inbox.
    replyTo: env.EMAIL_REPLY_TO ?? 'hello@eventanauae.com',
    publicBaseUrl: toUrl(env.PUBLIC_API_URL ?? env.PUBLIC_API_HOST, 'http://localhost:4000'),
    // Extra recipients for the monthly finance report, comma-separated. Owner
    // and manager team members with an email on file also receive it.
    financeReportTo: (env.FINANCE_REPORT_TO ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    // Silent monitor: every customer email is BCC'd here so a manager (Marsha)
    // sees exactly what was sent and whether it bounced. Comma-separated.
    monitorBcc: (env.EMAIL_MONITOR_BCC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  },

  /**
   * Cloudinary image storage. Accepts a single CLOUDINARY_URL
   * (cloudinary://key:secret@cloud) or the three parts separately. The API
   * secret stays server-side; clients upload directly with a signed request.
   */
  cloudinary: parseCloudinary(),

  /**
   * Apple Wallet passes. Signing material (base64 PEMs) + the Pass Type ID
   * and Team ID. Absent → the pass endpoint reports unavailable.
   */
  wallet: {
    certPem: env.PASS_CERT_B64 ? Buffer.from(env.PASS_CERT_B64, 'base64').toString('utf8') : null,
    keyPem: env.PASS_KEY_B64 ? Buffer.from(env.PASS_KEY_B64, 'base64').toString('utf8') : null,
    wwdrPem: env.PASS_WWDR_B64 ? Buffer.from(env.PASS_WWDR_B64, 'base64').toString('utf8') : null,
    typeId: env.PASS_TYPE_ID ?? null,
    teamId: env.PASS_TEAM_ID ?? null,
  },

  /**
   * Push notifications via Firebase Cloud Messaging (HTTP v1). A Firebase
   * service-account JSON (raw or base64) + the project id enable real pushes;
   * absent → registration works but sends are a no-op.
   */
  fcm: {
    serviceAccountJson:
      env.FCM_SERVICE_ACCOUNT_JSON ??
      (env.FCM_SERVICE_ACCOUNT_B64
        ? Buffer.from(env.FCM_SERVICE_ACCOUNT_B64, 'base64').toString('utf8')
        : null),
    projectId: env.FCM_PROJECT_ID ?? null,
  },

  // Web Push (VAPID) — browser/PWA notifications for staff. See integrations/webpush.ts.
  vapid: {
    publicKey: env.VAPID_PUBLIC_KEY ?? null,
    privateKey: env.VAPID_PRIVATE_KEY ?? null,
    subject: env.VAPID_SUBJECT ?? 'mailto:bank@eventanauae.com',
  },

  /**
   * Meta Conversions API — the server half of ad attribution.
   *
   * Every ad Eventana runs is click-to-WhatsApp, so Ads Manager can only
   * ever report "a conversation started"; it has never known which ad
   * produced a BOOKING. Posting a server-side Purchase closes that gap:
   * the ad account starts optimising for paid bookings and reporting a
   * real ROAS instead of a chat count.
   *
   * META_PIXEL_ID is the dataset (Events Manager → Data sources) and
   * META_CAPI_ACCESS_TOKEN the token generated against it. Either absent
   * → sending is a silent no-op, exactly like email and calendar sync.
   * META_TEST_EVENT_CODE routes events to the Test Events tab instead of
   * production; set it only while verifying, never in a live deployment.
   */
  meta: {
    pixelId: env.META_PIXEL_ID ?? null,
    capiAccessToken: env.META_CAPI_ACCESS_TOKEN ?? null,
    testEventCode: env.META_TEST_EVENT_CODE ?? null,
    /** Graph API version the CAPI endpoint is called on. */
    graphVersion: env.META_GRAPH_VERSION ?? 'v21.0',
    /**
     * Reading AD PERFORMANCE (spend/results per ad) from the Marketing API —
     * separate from CAPI (which only SENDS events). The ad account is Eventana's
     * (act_638060898452533); the read token needs `ads_read`. We try a dedicated
     * META_ADS_READ_TOKEN first, then fall back to the CAPI token (which works only
     * if its system user also has ads_read on the ad account). Absent/unauthorised
     * → ad-insights features are a silent no-op and the expenses-based spend stands.
     */
    adAccountId: (env.META_AD_ACCOUNT_ID ?? '638060898452533').replace(/^act_/, ''),
    adsReadToken: env.META_ADS_READ_TOKEN ?? env.META_CAPI_ACCESS_TOKEN ?? null,
  },

  /**
   * WhatsApp Cloud API — the business number the ads point at.
   *
   * WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN come from the Meta
   * app's WhatsApp product; WHATSAPP_VERIFY_TOKEN is a string of your own
   * choosing that Meta echoes back when it registers the webhook, and
   * WHATSAPP_APP_SECRET is what proves an inbound payload really came from
   * Meta. Absent → the webhook rejects everything and nothing is sent.
   *
   * agentMode is the safety switch, and it defaults to OFF: with no value
   * the agent reads and records leads but never messages a customer.
   *   off   — silent (default)
   *   greet — one automatic reply to a first-time enquiry
   *   full  — also answers catalogue questions
   */
  whatsapp: {
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? null,
    accessToken: env.WHATSAPP_ACCESS_TOKEN ?? null,
    verifyToken: env.WHATSAPP_VERIFY_TOKEN ?? null,
    appSecret: env.WHATSAPP_APP_SECRET ?? null,
    agentMode: env.WHATSAPP_AGENT_MODE ?? 'off',
    // Master switch for customer-facing transactional WhatsApp (confirmation,
    // reminders, live status, feedback). OFF by default so the pipeline can ship
    // without messaging real customers until the owner deliberately turns it on.
    customerNotify: String(env.WHATSAPP_CUSTOMER_NOTIFY ?? '').toLowerCase() === 'true',
    // Master switch for the driver's operational WhatsApp (new order, change,
    // cancellation). Separate from customerNotify so the driver pipeline can go
    // live independently. OFF by default.
    driverNotify: String(env.WHATSAPP_DRIVER_NOTIFY ?? '').toLowerCase() === 'true',
    // Master switch for TEAM WhatsApp — mirrors the in-app staff notifications
    // (new booking, rating, tip, message, birthday…) to each member's WhatsApp,
    // because iOS push isn't reliable. English, via the staff_alert template.
    // OFF by default.
    staffNotify: String(env.WHATSAPP_STAFF_NOTIFY ?? '').toLowerCase() === 'true',
  },

  /**
   * QuickBooks Online integration (OAuth 2.0 authorization_code). CLIENT_ID and
   * CLIENT_SECRET come from the Intuit app's Keys page — the secret is read from
   * the environment only, never committed or logged. QUICKBOOKS_ENV selects the
   * sandbox (fake company) or production (real company) API host. The redirect
   * URI must be registered on the Intuit app exactly.
   */
  quickbooks: {
    clientId: env.QUICKBOOKS_CLIENT_ID ?? null,
    clientSecret: env.QUICKBOOKS_CLIENT_SECRET ?? null,
    environment: (env.QUICKBOOKS_ENV ?? 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox',
    redirectUri:
      env.QUICKBOOKS_REDIRECT_URI ??
      `${toUrl(env.PUBLIC_API_URL ?? env.PUBLIC_API_HOST, 'http://localhost:4000').replace(/\/$/, '')}/api/quickbooks/callback`,
  },

  /**
   * Zoho Books — the bridge that auto-feeds Eventana's OWN bank transactions
   * (RAKBANK via Yodlee + Wio as a direct partner feed) into our Bank Inbox.
   *
   * Zoho pulls every real bank movement automatically — including charges that
   * never trigger an SMS — and, unlike QuickBooks, its API returns even the
   * uncategorized feed lines. A scheduled job reads them and queues each
   * money-OUT as a pending expense the owner approves (source='zoho').
   *
   * OAuth 2.0 with a permanent refresh token (generated once from a Zoho
   * Self Client at api-console.zoho.com, scope ZohoBooks.banking.READ). Data
   * center hosts default to the global/US DC (books.zoho.com → accounts.zoho.com
   * + www.zohoapis.com); override with ZOHO_ACCOUNTS_HOST / ZOHO_API_HOST if the
   * org lives in another DC (e.g. .ae/.eu/.in). Any of orgId/clientId/
   * clientSecret/refreshToken absent → the whole bridge is a silent no-op.
   */
  zoho: {
    organizationId: env.ZOHO_ORG_ID ?? null,
    clientId: env.ZOHO_CLIENT_ID ?? null,
    clientSecret: env.ZOHO_CLIENT_SECRET ?? null,
    refreshToken: env.ZOHO_REFRESH_TOKEN ?? null,
    accountsHost: env.ZOHO_ACCOUNTS_HOST ?? 'accounts.zoho.com',
    apiHost: env.ZOHO_API_HOST ?? 'www.zohoapis.com',
    // Optional allow-list of Zoho bank account_ids to sync (comma-separated).
    // Empty → every active bank / credit-card account in the org.
    bankAccountIds: (env.ZOHO_BANK_ACCOUNT_IDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  },

  /**
   * Google Business Profile — automatic replies to the Eventana listing's
   * reviews (OAuth 2.0 authorization_code, `business.manage` scope). CLIENT_ID
   * and CLIENT_SECRET come from a Google Cloud OAuth client; the redirect URI
   * must be registered on that client exactly. businessLocation pins which
   * listing to manage as `accounts/{id}/locations/{id}` (run GOOGLE_REVIEWS=
   * discover to find it). Absent → the whole feature is a silent no-op, and no
   * reply is ever published until the owner connects and GOOGLE_REVIEWS=poll.
   */
  google: {
    clientId: env.GOOGLE_OAUTH_CLIENT_ID ?? null,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? null,
    redirectUri:
      env.GOOGLE_OAUTH_REDIRECT_URI ??
      `${toUrl(env.PUBLIC_API_URL ?? env.PUBLIC_API_HOST, 'http://localhost:4000').replace(/\/$/, '')}/api/google/callback`,
    businessLocation: env.GOOGLE_BUSINESS_LOCATION ?? null,
  },

  /**
   * Anthropic (Claude) — used to write personalised, on-brand replies to Google
   * reviews that actually respond to what each customer wrote (not canned
   * templates). ANTHROPIC_API_KEY enables it; absent → the review feature falls
   * back to warm fixed templates so it still works. ANTHROPIC_MODEL overrides the
   * model (defaults to the latest Opus; a cheaper model like claude-sonnet-5 or
   * claude-haiku-4-5 can be set to trim cost — replies are short and low-volume).
   */
  anthropic: {
    apiKey: env.ANTHROPIC_API_KEY ?? null,
    model: env.ANTHROPIC_MODEL ?? 'claude-opus-5',
    /** Owner, 29 Nov: WhatsApp replies must come at once, so chats use the fast model. */
    chatModel: env.ANTHROPIC_CHAT_MODEL ?? 'claude-sonnet-5-5',
    /** Owner, 3 Dec («يصرفون وايد فلوس ابا بديل ارخص»): Sheikha and Shamma run on Claude Haiku 5.5
     *  (about 20× cheaper than Sonnet 5.5). ANTHROPIC_ASSISTANT_MODEL can switch it back. */
    assistantModel: env.ANTHROPIC_ASSISTANT_MODEL ?? 'claude-haiku-5-5',
    /** Owner, 7 Dec («حط شيخة أعلى باقة، وحط شمة سونت»): Sheikha (Marsha's assistant, and the one who will
     *  sell when Marsha is away) runs on the top model; Shamma (the owner's secretary) on Sonnet. Short
     *  rewrites and translations stay on the cheap assistant model. */
    sheikhaModel: env.ANTHROPIC_SHEIKHA_MODEL ?? 'claude-opus-5-5',
    shammaModel: env.ANTHROPIC_SHAMMA_MODEL ?? 'claude-sonnet-5-5',
  },

  providers: {
    tabby: providerConfig('tabby', {
      publicKey: env.TABBY_PUBLIC_KEY,
      secretKey: env.TABBY_SECRET_KEY,
      merchantCode: env.TABBY_MERCHANT_CODE,
      webhookSecret: env.TABBY_WEBHOOK_SECRET,
      sandboxUrl: 'https://api.tabby.ai/api',
      liveUrl: 'https://api.tabby.ai/api',
      requires: ['secretKey', 'merchantCode', 'webhookSecret'],
      // Certification-only: with test keys + TABBY_QA_SANDBOX=true, run Tabby in
      // sandbox at checkout (behind the secret TABBY_QA_TOKEN) while the store
      // stays live on Stripe/Tamara. Removed once Tabby issues live keys.
      forceSandbox: env.TABBY_QA_SANDBOX === 'true',
    }),
    tamara: providerConfig('tamara', {
      publicKey: env.TAMARA_PUBLIC_KEY,
      secretKey: env.TAMARA_API_TOKEN,
      webhookSecret: env.TAMARA_NOTIFICATION_TOKEN,
      sandboxUrl: 'https://api-sandbox.tamara.co',
      liveUrl: 'https://api.tamara.co',
      requires: ['secretKey', 'webhookSecret'],
    }),
    // Owner, 8 Dec («افضل لنك زينا الحين لان الفلوس تنزل نفس الوقت… لين اقول لك استخدم ستريب»):
    // Ziina is the card / Apple Pay rail for bookings again; Stripe stays for the shop, tips and pay-links.
    ziina: providerConfig('ziina', {
      secretKey: env.ZIINA_API_KEY,
      webhookSecret: env.ZIINA_WEBHOOK_SECRET,
      sandboxUrl: 'https://api-v2.ziina.com/api',
      liveUrl: 'https://api-v2.ziina.com/api',
      requires: ['secretKey'],
    }),
    stripe: providerConfig('stripe', {
      publicKey: env.STRIPE_PUBLISHABLE_KEY,
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      // Stripe uses one base URL for both test and live — the key decides.
      sandboxUrl: 'https://api.stripe.com',
      liveUrl: 'https://api.stripe.com',
      requires: ['secretKey', 'webhookSecret'],
    }),
  },
} as const;

export type ProviderName = keyof typeof config.providers;

/**
 * Whether this deployment is allowed to run with simulated payments.
 *
 * Deliberately opt-in and deliberately loud. It exists so Eventana can
 * put a real, reviewable deployment in front of stakeholders before the
 * merchant accounts exist — NOT so real customers can be taken through a
 * checkout that cannot charge them. The customer app labels every method
 * as sandbox, /health reports it, and the dashboard shows it.
 */
export const allowSimulatedPayments =
  (env.ALLOW_SIMULATED_PAYMENTS ?? '').toLowerCase() === 'true';

/** True when this deployment can actually take a customer's money. */
export function acceptsRealPayments(): boolean {
  // Real money can move as soon as at least one provider is live. Providers
  // that are not production-ready are 'disabled', never 'live'.
  return Object.values(config.providers).some((p) => p.mode === 'live');
}

/** Summary for /health and the dashboard — never includes any secret. */
export function readinessSummary() {
  return {
    environment: config.nodeEnv,
    acceptsRealPayments: acceptsRealPayments(),
    simulatedPaymentsAllowed: allowSimulatedPayments,
    providers: Object.values(config.providers).map((p) => ({ name: p.name, mode: p.mode })),
    mapsConfigured: Boolean(config.googleMapsApiKey),
    calendarConfigured: Boolean(
      config.googleCalendar.serviceAccountJson && config.googleCalendar.calendarId,
    ),
    emailConfigured: Boolean(config.email.resendApiKey),
    uploadsConfigured: Boolean(
      config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret,
    ),
    pushConfigured: Boolean(config.fcm.serviceAccountJson && config.fcm.projectId),
    walletConfigured: Boolean(
      config.wallet.certPem && config.wallet.keyPem && config.wallet.wwdrPem &&
      config.wallet.typeId && config.wallet.teamId,
    ),
  };
}

/**
 * Guard rail: a simulated provider must never quietly serve real
 * customers. Called at boot so the mistake surfaces at deploy time
 * rather than at someone's checkout.
 */
export function assertProductionReady(): void {
  if (config.nodeEnv !== 'production') return;

  // STAFF_TOKEN is the single HMAC/trust anchor for admin auth AND customer
  // session/reset/order-view tokens. The default is public knowledge, so a
  // production deploy that ships it is fully compromised — refuse to start.
  if (!env.STAFF_TOKEN || env.STAFF_TOKEN === 'dev-staff-token') {
    throw new Error(
      'Refusing to start: STAFF_TOKEN is unset or the public default. ' +
        'Set a strong, random STAFF_TOKEN in the environment.',
    );
  }

  const providers = Object.values(config.providers);
  const declaredLive = (env.EVENTANA_PAYMENT_MODE ?? '').toLowerCase() === 'live';

  // Live deployment: at least one provider must be genuinely production-ready.
  // Providers without complete, non-test credentials are 'disabled' (not
  // offered) rather than blocking the whole app.
  if (declaredLive) {
    const live = providers.filter((p) => p.mode === 'live');
    const disabled = providers.filter((p) => p.mode === 'disabled');
    if (live.length === 0) {
      throw new Error(
        'Refusing to start: EVENTANA_PAYMENT_MODE=live but no provider has complete, ' +
          'non-test production credentials. Provide real keys for at least one provider, ' +
          'or set EVENTANA_PAYMENT_MODE=sandbox.',
      );
    }
    console.warn(
      `\n${'='.repeat(72)}\n` +
        `  LIVE PAYMENTS ENABLED — REAL MONEY WILL MOVE\n` +
        `  Live:     ${live.map((p) => p.name).join(', ')}\n` +
        `  Disabled: ${
          disabled
            .map((p) => `${p.name} (${p.missing.join(', ') || 'test credentials'})`)
            .join('; ') || '(none)'
        }\n` +
        `${'='.repeat(72)}\n`,
    );
    return;
  }

  const simulated = providers.filter((p) => p.mode === 'simulated');
  if (simulated.length === 0) return;

  const detail = simulated
    .map((p) => `${p.name} is missing ${p.missing.join(', ')}`)
    .join('; ');

  if (allowSimulatedPayments) {
    // Allowed, but never silent.
    console.warn(
      `\n${'='.repeat(72)}\n` +
        `  PREVIEW DEPLOYMENT — PAYMENTS ARE SIMULATED, NO MONEY MOVES\n` +
        `  ${detail}\n` +
        `  Bookings made here are NOT real. Do not send paying customers to\n` +
        `  this deployment. Set the provider secrets and remove\n` +
        `  ALLOW_SIMULATED_PAYMENTS to go truly live.\n` +
        `${'='.repeat(72)}\n`,
    );
    return;
  }

  throw new Error(
    `Refusing to start in production: ${detail}. Set the provider secrets in the ` +
      `server environment, or set ALLOW_SIMULATED_PAYMENTS=true to run a clearly ` +
      `labelled preview deployment that cannot take real money.`,
  );
}
