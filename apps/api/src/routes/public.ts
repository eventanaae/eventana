/**
 * Customer-facing routes. Nothing here can confirm a booking, change a
 * price, approve a refund or read another customer's event.
 */
import { designParty, designSchema } from '../domain/aiStudio.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import {
  CELEBRATION_TYPES,
  CASTLE_VARIANTS,
  MISSING_SERVICE_NOTES,
  NOTICES,
  START_TIMES,
  THEME_TAGS,
  endsBeforeCutoff,
  formatAed,
  type CartInput,
} from '@eventana/shared';
import { pool } from '../db/pool.js';
import { ensureSiteAnalyticsTables, isBot, recordPageEvents, recordQuote } from '../domain/siteAnalytics.js';
import { clientIp } from '../util/clientIp.js';
import { config } from '../config.js';
import { checkCalendarConnection } from '../integrations/googleCalendar.js';
import { verifyUnsub } from '../domain/marketing.js';
import { loadConfig } from '../domain/settings.js';
import { CheckoutError, PROMO_FULL_PAYMENT_ONLY, PROMO_OFFER_HAS_DISCOUNT, isBnplProvider, createSessionForOrder, previewCheckoutTotal, previewQuote, startCheckout, startShopCheckout, syncInvoicePayBalance } from '../domain/checkout.js';
import { resolveStaffCode } from '../domain/staffReferral.js';
import { getOffer, offerHasDiscount } from '../domain/offers.js';
import { orderViewTokenValid } from '../domain/orders.js';
import { toValidCustomerPhone, titleCaseName } from '../domain/maintenance.js';
import { processDelivery } from '../domain/webhooks.js';
import { customerFromRequest, issueCustomerToken, issueResetToken, verifyResetToken, verifyFeedbackToken, passwordFingerprint } from '../domain/customerAuth.js';
import { recordGoodFeedbackRewards } from '../domain/incentives.js';
import { cancelPendingFeedbackNotifications } from '../domain/feedbackReminders.js';
import { pushToStaff } from '../integrations/push.js';
import { makeReferralCode, personalCodeOwnerByEmail, validatePromo } from '../domain/discounts.js';
import { isImportTicketValid } from '../domain/importTicket.js';
import { importRows } from '../domain/importData.js';
import { sendEmail, emailEnabled } from '../integrations/email.js';
import { signUpload, uploadsEnabled } from '../integrations/cloudinary.js';
import { allProviders } from '../payments/index.js';
import { answerAssistant } from '../domain/assistant.js';

/**
 * Where the visitor came from, as captured by the app on the landing click.
 *
 * Everything here is advertising metadata, never anything the price or the
 * booking depends on — a forged value can only mis-credit an ad, so the
 * fields are simply length-capped and stored. The user agent and IP are
 * deliberately NOT taken from the body; the server reads its own.
 */
const attributionSchema = z
  .object({
    fbc: z.string().max(255).nullable().optional(),
    fbp: z.string().max(255).nullable().optional(),
    // Google's click ids. Stored, not yet reported: importing them back into
    // Google Ads as offline conversions needs a developer token Eventana does
    // not have, and an id that was never banked cannot be imported later.
    gclid: z.string().max(255).nullable().optional(),
    gbraid: z.string().max(255).nullable().optional(),
    wbraid: z.string().max(255).nullable().optional(),
    utmSource: z.string().max(120).nullable().optional(),
    utmMedium: z.string().max(120).nullable().optional(),
    utmCampaign: z.string().max(180).nullable().optional(),
    utmContent: z.string().max(180).nullable().optional(),
    utmTerm: z.string().max(180).nullable().optional(),
    landingUrl: z.string().max(600).nullable().optional(),
  })
  .optional();

/** Merges the app's attribution with the request's own user agent and IP. */
function attributionFrom(
  request: FastifyRequest,
  body: unknown,
): Record<string, unknown> | null {
  const ua = request.headers['user-agent'];
  const merged: Record<string, unknown> = { ...((body as Record<string, unknown> | undefined) ?? {}) };
  if (typeof ua === 'string' && ua) merged.userAgent = ua.slice(0, 400);
  // trustProxy is off, so request.ip is our own edge proxy — use the real client.
  const ip = clientIp(request);
  if (ip) merged.clientIp = ip;
  const meaningful = Object.values(merged).some((v) => typeof v === 'string' && v.length > 0);
  return meaningful ? merged : null;
}

/**
 * Tabby can run in a certification SANDBOX on the live site (TABBY_QA_SANDBOX).
 * The catalogue hides it from real customers, but checkout must refuse it too —
 * otherwise anyone posting provider 'tabby' would get a sandbox "payment" that
 * confirms a real booking without real money. Only the partner's QA, carrying
 * the secret token (?qa= / body qaToken / x-qa-token), may use it.
 */
export function tabbySandboxBlocked(request: FastifyRequest, provider: string): boolean {
  if (provider !== 'tabby') return false;
  if (!config.paymentModeLive || config.providers.tabby.mode !== 'sandbox') return false;
  const q = (request.query as { qa?: unknown } | undefined)?.qa;
  const b = (request.body as { qaToken?: unknown } | undefined)?.qaToken;
  const h = request.headers['x-qa-token'];
  const given = [q, b, h].find((v) => typeof v === 'string' && v.length > 0) as string | undefined;
  return !config.tabbyQaToken || !given || given !== config.tabbyQaToken;
}

const PROVIDER_UNAVAILABLE = { error: 'provider_unavailable', message: 'This payment method is not available right now. Please choose another.' };

/** Dubai (UTC+4, no DST) calendar date, YYYY-MM-DD. */
const dubaiYMD = (ms: number = Date.now()) => new Date(ms + 4 * 3_600_000).toISOString().slice(0, 10);

const cartSchema = z.object({
  celebrationType: z.enum(['kids', 'graduation', 'bride', 'baby', 'gender', 'adult', 'customc']),
  packageId: z.string().nullable().default(null),
  services: z
    .array(z.object({ serviceId: z.string(), quantity: z.number().int().min(0).max(500) }))
    .default([]),
  themeId: z.string().nullable().default(null),
  customTheme: z.boolean().default(false),
  emirate: z.string().nullable().default(null),
  startTime: z.string().nullable().default(null),
  eventDate: z.string().nullable().default(null),
  childrenCount: z.number().int().min(0).max(500).default(0),
  castleVariant: z.string().nullable().optional(),
  address: z
    .object({
      area: z.string().max(200).optional(),
      street: z.string().max(200).optional(),
      villa: z.string().max(200).optional(),
      details: z.string().max(500).optional(),
    })
    .optional(),
  mapPin: z.object({ lat: z.number(), lng: z.number() }).nullable().optional(),
  /** "I'll pin the exact location later": book on emirate + address, pin follows.
   *  Without this key zod stripped the tick, so every such booking was refused
   *  for a missing map pin ("This booking cannot be completed yet"). */
  locationTbd: z.boolean().optional(),
  /** Photos the customer attached for the team (Cloudinary uploads only). */
  referenceImages: z
    .array(z.string().max(500))
    .max(12)
    .optional()
    .transform((a) => a?.filter((u) => u.startsWith('https://res.cloudinary.com/'))),
  /** Who the celebration is for — distinct from the account holder. */
  eventFor: z.string().max(120).optional(),
  /** Exact age of the guest of honour (e.g. "6" or "Adult"). */
  ageBand: z.string().max(20).nullable().optional(),
  /** Movie Night film choice — so the team preps the right title. */
  movie: z.string().max(60).nullable().optional(),
  /** Custom-theme brief — reaches the design team instead of being lost. */
  themeBrief: z
    .object({
      theme: z.string().max(200).optional(),
      concept: z.string().max(200).optional(),
      colors: z.string().max(200).optional(),
      child: z.string().max(120).optional(),
      age: z.string().max(20).optional(),
      notes: z.string().max(1000).optional(),
      /** Optional reference images the customer uploads for the design team. */
      refImages: z.array(z.string().url().max(500)).max(8).optional(),
    })
    .nullable()
    .optional(),
  /** Chosen kiosk colour per food/games station service id. */
  stationColors: z.record(z.string().max(20)).optional(),
  mascotChoice: z.string().max(40).optional(),
  /** Per-doll look for Glam Dolls — skin tone + dress colour, one per booked doll. */
  glamDolls: z
    .array(z.object({ skin: z.string().max(10), dress: z.string().max(20) }))
    .max(2)
    .optional(),
  customization: z
    .object({
      refImages: z.array(z.string().url().max(500).startsWith('https://res.cloudinary.com/')).max(3).optional(),
      wantDraw: z.boolean().optional(),
    })
    .optional(),
});

/** MET Norway symbol code (e.g. "clearsky_day") → label, emoji, outdoor note. */
function describeWeather(symbol: string): { label: string; emoji: string; outdoorNote: string } {
  const perfect = 'Perfect for an outdoor celebration! ☀️';
  const s = symbol.replace(/_(day|night|polartwilight)$/, '');
  const map: Record<string, [string, string, string]> = {
    clearsky: ['Clear sky', '☀️', perfect],
    fair: ['Mostly sunny', '🌤️', perfect],
    partlycloudy: ['Partly cloudy', '⛅', perfect],
    cloudy: ['Cloudy', '☁️', 'Comfortable and cool — great for outdoors.'],
    fog: ['Foggy', '🌫️', 'Foggy — should clear up during the day.'],
  };
  if (map[s]) return { label: map[s][0], emoji: map[s][1], outdoorNote: map[s][2] };
  if (/thunder/.test(s)) return { label: 'Thunderstorm', emoji: '⛈️', outdoorNote: 'Storms possible — please plan for indoors.' };
  if (/snow|sleet/.test(s)) return { label: 'Snow', emoji: '🌨️', outdoorNote: 'Snow/sleet expected — indoors recommended.' };
  if (/heavyrain/.test(s)) return { label: 'Heavy rain', emoji: '🌧️', outdoorNote: 'Heavy rain likely — an indoor or covered setup is safer.' };
  if (/rain|drizzle|showers/.test(s)) return { label: 'Rain likely', emoji: '🌦️', outdoorNote: 'Some rain possible — consider a covered spot.' };
  return { label: 'Mild', emoji: '🌤️', outdoorNote: perfect };
}

/** Small in-memory cache so repeated lookups don't hammer the weather API. */
const weatherCache = new Map<string, { at: number; value: unknown }>();

/**
 * The Tabby promo snippet's config: the PUBLIC key, merchant code and whether Tabby
 * is live. Never the secret key. Null when Tabby is not shown on this request.
 */
export function tabbyPromoConfig(qaTabby: boolean): { publicKey: string; merchantCode: string; live: boolean } | null {
  const cfg = config.providers.tabby;
  const shown = cfg.mode === 'live' || (cfg.mode === 'sandbox' && qaTabby);
  const publicKey = (cfg.publicKey ?? '').trim();
  // A public key is pk_...; anything else (e.g. a secret pasted in the wrong var) is never sent.
  if (!shown || !/^pk_/i.test(publicKey)) return null;
  return { publicKey, merchantCode: (cfg.merchantCode ?? '').trim() || 'EEUAE', live: cfg.mode === 'live' };
}

/** How long a status poll's provider re-verify of one order is reused. */
export const ORDER_REVERIFY_TTL_MS = 10_000;
const lastReverify = new Map<string, number>();
/**
 * True when this order may be re-verified with the provider now (and records it);
 * false within ORDER_REVERIFY_TTL_MS of the last one. In-memory per instance.
 */
export function claimOrderReverify(orderId: string, now = Date.now()): boolean {
  const last = lastReverify.get(orderId);
  if (last !== undefined && now - last < ORDER_REVERIFY_TTL_MS) return false;
  lastReverify.set(orderId, now);
  if (lastReverify.size > 5000) {
    for (const [k, t] of lastReverify) if (now - t >= ORDER_REVERIFY_TTL_MS) lastReverify.delete(k);
  }
  return true;
}

export async function publicRoutes(app: FastifyInstance) {
  // ---- Lightweight in-memory rate limiting (single instance) ----
  // Protects the unauthenticated, abuse-prone endpoints: checkout (inventory-
  // hold DoS), registration (referral farming), login/forgot (mailbomb /
  // credential spray), promo (code brute-force) and the Cloudinary upload
  // signer. Keyed by the real client IP behind the proxy.
  const rlBuckets = new Map<string, { count: number; reset: number }>();
  const RL_RULES: Array<{ test: RegExp; max: number; windowMs: number }> = [
    { test: /^\/api\/(checkout|shop\/checkout)$/, max: 15, windowMs: 60_000 },
    { test: /^\/api\/customers\/(register|forgot|login|reset)$/, max: 8, windowMs: 60_000 },
    { test: /^\/api\/lead$/, max: 6, windowMs: 60_000 },
    // Each call is a paid Claude request — keep it tight per IP.
    { test: /^\/api\/design$/, max: 5, windowMs: 60_000 },
    { test: /^\/api\/promo\/check$/, max: 25, windowMs: 60_000 },
    { test: /^\/api\/customers\/uploads\/sign$/, max: 25, windowMs: 60_000 },
  ];
  app.addHook('onRequest', async (request, reply) => {
    // Decode %xx first (the router does) — otherwise "/api/%63heckout" skips the limit.
    let path = request.url.split('?')[0];
    try { path = decodeURIComponent(path); } catch { return reply.status(400).send({ error: 'bad_path' }); }
    const rule = RL_RULES.find((r) => r.test.test(path));
    if (!rule) return;
    // Key on an IP the client CANNOT forge: cf-connecting-ip is trusted only when
    // the request actually transited Cloudflare (the real peer is a Cloudflare IP),
    // else the un-forgeable last XFF hop / socket IP. See util/clientIp.
    const ip = clientIp(request);
    const key = `${ip}:${path}`;
    const now = Date.now();
    let b = rlBuckets.get(key);
    if (!b || b.reset <= now) {
      b = { count: 0, reset: now + rule.windowMs };
      rlBuckets.set(key, b);
    }
    b.count += 1;
    if (b.count > rule.max) {
      reply.header('retry-after', Math.ceil((b.reset - now) / 1000));
      return reply.status(429).send({ error: 'rate_limited', message: 'Too many requests — please wait a moment.' });
    }
  });
  setInterval(() => {
    const now = Date.now();
    for (const [k, b] of rlBuckets) if (b.reset <= now) rlBuckets.delete(k);
  }, 300_000).unref();

  /**
   * One-time data migration sink. The owner's QuickBooks browser tab scrapes
   * customers / invoices and POSTs them straight here (as a simple text/plain
   * request, so it works cross-origin from qbo.intuit.com) carrying a
   * short-lived ticket minted by the authenticated dashboard. This keeps the
   * staff token off the QuickBooks page and routes the data directly into the
   * owner's own database. Idempotent: re-sending updates by dedupe key.
   */
  const safeJson = (s: string): any => { try { return JSON.parse(s); } catch { return undefined; } };
  app.post('/api/import/:kind', async (request, reply) => {
    const kind = (request.params as { kind: string }).kind;
    const body = (typeof request.body === 'string' ? safeJson(request.body) : request.body) as
      | { ticket?: string; rows?: any[] }
      | undefined;
    if (!body || !isImportTicketValid(body.ticket)) {
      return reply.status(403).send({ error: 'invalid_ticket' });
    }
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length > 5000) return reply.status(413).send({ error: 'too_many_rows' });
    try {
      return await importRows(kind, rows);
    } catch {
      return reply.status(404).send({ error: 'unknown_kind' });
    }
  });

  /** Ops probe: is the Google Calendar link actually working? Status only. */
  app.get('/api/calendar/check', async () => checkCalendarConnection());

  /**
   * Weather forecast for an event's day + location, via Open-Meteo (free, no
   * key). Forecast reaches ~16 days out; beyond that we say so. Used by the
   * customer app once a date and a map pin are chosen.
   */
  app.get('/api/weather', async (request) => {
    const q = request.query as { lat?: string; lng?: string; date?: string };
    const lat = Number(q.lat);
    const lng = Number(q.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !/^\d{4}-\d{2}-\d{2}$/.test(q.date ?? '')) {
      return { available: false, reason: 'invalid' };
    }
    // "Today" is the Dubai calendar day, not UTC's (they differ 00:00–04:00 Dubai).
    const daysOut = Math.round(
      (new Date(`${q.date}T00:00:00Z`).getTime() - new Date(dubaiYMD() + 'T00:00:00Z').getTime()) /
        86_400_000,
    );
    if (daysOut < 0) return { available: false, reason: 'past' };
    if (daysOut > 9) return { available: false, reason: 'too_far' };

    const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)},${q.date}`;
    const cached = weatherCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 3 * 3600_000) return cached.value as object;

    try {
      // MET Norway (Norwegian Meteorological Institute) — free, keyless; a
      // descriptive User-Agent is required by their terms.
      const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;
      const res = await fetch(url, { headers: { 'user-agent': 'EventanaEvents/1.0 hello@eventanauae.com' } });
      if (!res.ok) {
        request.log.warn({ status: res.status }, 'met.no non-ok');
        return { available: false, reason: 'unavailable' };
      }
      const d = (await res.json()) as {
        properties?: { timeseries?: Array<{ time: string; data: any }> };
      };
      // met.no times are UTC; bucket them by the DUBAI local day/hour (UTC+4) so
      // "the event day" and "noon" mean Dubai's, not Greenwich's.
      const dubaiIso = (t: string) => { const ms = Date.parse(t); return Number.isFinite(ms) ? new Date(ms + 4 * 3_600_000).toISOString() : t; };
      const series = (d.properties?.timeseries ?? []).filter((t) => dubaiIso(t.time).slice(0, 10) === q.date);
      if (series.length === 0) return { available: false, reason: 'too_far' };

      const temps = series.map((t) => t.data?.instant?.details?.air_temperature).filter((n) => typeof n === 'number');
      const winds = series.map((t) => t.data?.instant?.details?.wind_speed).filter((n) => typeof n === 'number');
      // Guard the same way windMax already does (Math.max(...winds, 0)): with no
      // temperature points, Math.max(...[]) is -Infinity → serialises to null and
      // the weather card shows a blank high/low. Treat it as unavailable instead.
      if (temps.length === 0) return { available: false, reason: 'unavailable' };
      // Sum NON-overlapping rainfall. next_6_hours covers the next six hours, so
      // adding it once per hourly step counted each hour of rain ~6×. Prefer the
      // per-hour next_1_hours figure; for the coarse tail that only has a 6-hour
      // block, add a per-hour share (÷6) so windows don't overlap.
      let precip = 0;
      for (const t of series) {
        const oneHour = t.data?.next_1_hours?.details?.precipitation_amount;
        if (typeof oneHour === 'number') precip += oneHour;
        else {
          const sixHour = t.data?.next_6_hours?.details?.precipitation_amount;
          if (typeof sixHour === 'number') precip += sixHour / 6;
        }
      }
      // Pick the symbol from around midday for a representative condition.
      const noon = series.find((t) => dubaiIso(t.time).slice(11, 13) === '12') ?? series[Math.floor(series.length / 2)];
      const symbol: string =
        noon?.data?.next_6_hours?.summary?.symbol_code ?? noon?.data?.next_1_hours?.summary?.symbol_code ?? 'fair_day';
      const w = describeWeather(symbol);

      const value = {
        available: true,
        date: q.date,
        tempMax: Math.round(Math.max(...temps)),
        tempMin: Math.round(Math.min(...temps)),
        precipMm: Math.round(precip * 10) / 10,
        windMax: Math.round(Math.max(...winds, 0) * 3.6), // m/s → km/h
        symbol,
        emoji: w.emoji,
        label: w.label,
        outdoorNote: w.outdoorNote,
      };
      weatherCache.set(cacheKey, { at: Date.now(), value });
      return value;
    } catch (err) {
      request.log.warn({ err: (err as Error).message }, 'weather fetch threw');
      return { available: false, reason: 'unavailable' };
    }
  });

  /** One-click email unsubscribe (token-verified). Returns a small page. */
  app.get('/api/unsubscribe', async (request, reply) => {
    const { c, t, k } = request.query as { c?: string; t?: string; k?: string };
    const page = (msg: string) =>
      reply.type('text/html').send(
        `<!doctype html><html><body style="font-family:sans-serif;background:#faf6f2;color:#3B3641;text-align:center;padding:60px 20px">
          <div style="font-size:22px;font-weight:800;color:#E94F9C">Eventana</div>
          <p style="font-size:15px;margin-top:16px">${msg}</p>
        </body></html>`,
      );
    if (!c || !t || !verifyUnsub(c, t)) return page('This unsubscribe link is invalid or expired.');
    if (k === 'corp') await pool.query(`UPDATE corporate_leads SET email_opt_out = TRUE WHERE id = $1`, [c]);
    else await pool.query(`UPDATE customers SET email_opt_out = TRUE WHERE id = $1`, [c]);
    return page('You’ve been unsubscribed from Eventana emails. We’re sorry to see you go! 🎈');
  });

  /**
   * QuickBooks OAuth redirect target. Intuit sends the owner's browser here with
   * ?code&realmId&state after they consent. Public (no staff token — it's a
   * browser redirect), protected by the signed `state` we set on connect. On
   * success it stores the tokens and bounces back to the dashboard.
   */
  app.get('/api/quickbooks/callback', async (request, reply) => {
    const q = request.query as { code?: string; realmId?: string; state?: string; error?: string };
    const dash = config.publicDashboardUrl.replace(/\/$/, '');
    const { verifyState, exchangeCode } = await import('../domain/quickbooks.js');
    if (q.error) return reply.redirect(`${dash}/?qb=denied`);
    if (!q.code || !q.realmId || !verifyState(q.state)) return reply.redirect(`${dash}/?qb=error`);
    try {
      await exchangeCode(q.code, q.realmId, 'owner');
      return reply.redirect(`${dash}/?qb=connected`);
    } catch (err) {
      request.log.error({ err }, 'quickbooks callback failed');
      return reply.redirect(`${dash}/?qb=error`);
    }
  });

  /**
   * Google Business Profile OAuth redirect target. Google sends the owner's
   * browser here with ?code&scope&state after they consent. Public (no staff
   * token — it's a browser redirect), protected by the signed `state`. On
   * success it stores the tokens and bounces back to the dashboard's Reviews view.
   */
  app.get('/api/google/callback', async (request, reply) => {
    const q = request.query as { code?: string; state?: string; error?: string };
    const dash = config.publicDashboardUrl.replace(/\/$/, '');
    const { verifyState, exchangeCode } = await import('../domain/googleReviews.js');
    if (q.error) return reply.redirect(`${dash}/?view=reviews&google=denied`);
    if (!q.code || !verifyState(q.state)) return reply.redirect(`${dash}/?view=reviews&google=error`);
    try {
      await exchangeCode(q.code, 'owner');
      return reply.redirect(`${dash}/?view=reviews&google=connected`);
    } catch (err) {
      request.log.error({ err }, 'google callback failed');
      return reply.redirect(`${dash}/?view=reviews&google=error`);
    }
  });

  /** Everything the apps need to render the catalogue. */
  /**
   * A manual-order offer, opened from the unique link the team sent. Returns the
   * products the team chose + their price so the app can preload them into the
   * normal checkout. `status: 'used'` means the link was already booked.
   */
  app.get('/api/offer/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const offer = await getOffer(token);
    if (!offer) return reply.status(404).send({ error: 'not_found' });
    return offer;
  });

  app.get('/api/catalogue', async (request) => {
    const cfg = await loadConfig();
    // Tabby (QA sandbox) is hidden from real customers: only listed when it is
    // genuinely live, or when the request carries the secret QA token.
    const qaTabby = Boolean(config.tabbyQaToken) && (request.query as { qa?: string } | undefined)?.qa === config.tabbyQaToken;
    const [themes, categories, inspo] = await Promise.all([
      pool.query(`SELECT * FROM themes WHERE active ORDER BY celebration_type, sort_order`),
      pool.query(`SELECT * FROM service_categories ORDER BY sort_order`),
      pool.query<{ theme_id: string; image_url: string }>(
        `SELECT theme_id, image_url FROM theme_inspiration ORDER BY id`,
      ),
    ]);
    // Group the inspiration photos into a gallery per theme (first = cover).
    const galleryByTheme = new Map<string, string[]>();
    for (const row of inspo.rows) {
      const list = galleryByTheme.get(row.theme_id) ?? [];
      list.push(row.image_url);
      galleryByTheme.set(row.theme_id, list);
    }

    return {
      celebrationTypes: CELEBRATION_TYPES,
      categories: categories.rows.map((c) => ({
        id: c.id,
        name: c.name,
        note: c.note,
        celebrationTypes: c.celebration_types,
        sortOrder: c.sort_order,
      })),
      services: [...cfg.services.values()],
      packages: [...cfg.packages.values()],
      themes: themes.rows.map((t) => ({
        id: t.id,
        name: t.name,
        tags: t.tags,
        colors: t.colors,
        gradient: t.gradient,
        coverImageUrl: t.cover_image_url,
        gallery: galleryByTheme.get(t.id) ?? [],
        popular: t.popular,
        featured: t.featured,
        celebrationType: t.celebration_type,
      })),
      themeTags: THEME_TAGS,
      castleVariants: CASTLE_VARIANTS,
      deliveryZones: cfg.zones,
      rules: cfg.rules,
      startTimes: START_TIMES,
      notices: NOTICES,
      missingServiceNotes: MISSING_SERVICE_NOTES,
      paymentMethods: allProviders()
        .filter((p) => p.name !== 'tabby' || p.mode === 'live' || qaTabby)
        .map((p) => ({
          name: p.name,
          label: p.label,
          tagline: p.tagline,
          mode: p.mode,
        })),
      // Tabby on-site messaging (the promo snippet under a price). PUBLIC key +
      // merchant code only, and only when Tabby is offered on this request (live,
      // or the QA token): the same rule as the payment method list above.
      tabbyPromo: tabbyPromoConfig(qaTabby),
      // Browser-side Google Maps key (client-exposed by design; restrict by
      // referrer/bundle in Google Cloud). Served from the API so it lives only
      // in the API's environment — never committed to the repo.
      mapsKey: config.googleMapsApiKey ?? null,
    };
  });

  /**
   * A live total for the app to display. The same function runs at
   * checkout, where its result — not this one — is what gets charged.
   */
  app.post('/api/quote', async (request, reply) => {
    const parsed = cartSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_cart', details: parsed.error.flatten() });
    }
    // The cart schema strips unknown keys, so read the optional offer token off
    // the raw body — it layers the manual-order pieces onto the live total.
    const offerToken = typeof (request.body as any)?.offerToken === 'string' ? (request.body as any).offerToken : null;
    // Optional payment provider: Tabby/Tamara don't get the 15% BYO discount, so
    // the live total updates the moment the customer picks one of them.
    const provider = typeof (request.body as any)?.provider === 'string' ? (request.body as any).provider : null;
    const result = await previewQuote(parsed.data as unknown as CartInput, offerToken, provider);
    // Anonymous price log (site-funnel report). Fire-and-forget: a logging
    // failure must never fail or slow the quote.
    void recordQuote((request.body as any)?.vid, parsed.data as any, result.totalFils).catch(() => {});
    return {
      ...result,
      totalDisplay: formatAed(result.totalFils),
    };
  });

  /** Which start times still finish before midnight for this event. Accepts an
   *  optional ?hours= so a 6-hour Build-Your-Own cart isn't shown late slots that
   *  overrun midnight (the picker was hours-blind and defaulted to 4h). */
  app.get('/api/start-times', async (request) => {
    const cfg = await loadConfig();
    const raw = Number((request.query as { hours?: string })?.hours);
    const baseHours = Number.isFinite(raw) && raw > 0 ? Math.min(24, raw) : cfg.rules.standardEventHours;
    return START_TIMES.map((t) => ({
      value: t,
      allowed: endsBeforeCutoff(t, cfg.rules, 0, baseHours),
    }));
  });

  app.post('/api/checkout', async (request, reply) => {
    const schema = z.object({
      cart: cartSchema,
      // The customer is taken from the signed token, not the body — a client
      // can no longer check out as someone else by sending their id.
      customerId: z.string().optional(),
      provider: z.enum(['tabby', 'tamara', 'stripe', 'ziina']),
      lang: z.enum(['en', 'ar']).optional(),
      idempotencyKey: z.string().optional(),
      termsAccepted: z.boolean().optional(),
      // Present when the customer arrived from a manual-order link.
      offerToken: z.string().max(64).optional(),
      // Guest checkout: contact details when the customer is not signed in.
      guest: z
        .object({
          name: z.string().trim().min(2).max(120),
          phone: z.string().trim().min(6).max(30),
          // Backup phone is optional — most customers have one number, and
          // requiring a second one was the top reason guest checkout stalled.
          backupPhone: z.string().trim().max(30).optional(),
          email: z.string().trim().email(),
        })
        .optional(),
      discounts: z
        .object({
          promoCode: z.string().max(40).nullable().optional(),
          useCredit: z.boolean().optional(),
          redeemPoints: z.boolean().optional(),
        })
        .optional(),
      attribution: attributionSchema,
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      // Field paths + zod codes only (no values, so no personal data in the log):
      // tells us which field the app sent wrong when customers hit this.
      request.log.warn(
        { badFields: parsed.error.issues.map((i) => `${i.path.join('.')}:${i.code}`) },
        'checkout invalid_request',
      );
      return reply.status(400).send({
        error: 'invalid_request',
        message: 'Some booking details are missing or not valid. Please check your details and try again.',
        details: parsed.error.flatten(),
      });
    }

    const customerId = customerFromRequest(request);
    if (!customerId && !parsed.data.guest) {
      return reply.status(401).send({ error: 'auth_required', message: 'Please sign in or enter your details to complete your booking.' });
    }
    if (tabbySandboxBlocked(request, parsed.data.provider)) return reply.status(400).send(PROVIDER_UNAVAILABLE);

    try {
      const result = await startCheckout({
        cart: parsed.data.cart as unknown as CheckoutCart,
        // customerFromRequest returns '' (not null) when unauthenticated, and
        // '' is not nullish — so `?? null` would leak '' downstream and break
        // the guest branch. Normalize the empty string to null.
        customerId: customerId || null,
        guest: parsed.data.guest,
        provider: parsed.data.provider,
        lang: parsed.data.lang,
        idempotencyKey: parsed.data.idempotencyKey,
        termsAccepted: parsed.data.termsAccepted,
        discounts: parsed.data.discounts,
        attribution: attributionFrom(request, parsed.data.attribution),
        offerToken: parsed.data.offerToken ?? null,
      });
      return result;
    } catch (err) {
      if (err instanceof CheckoutError) {
        const status = err.code === 'unavailable' ? 409 : err.code === 'not_found' ? 404 : 422;
        const problems = (err.details as { problems?: { code: string; message: string; refId?: string }[] } | undefined)?.problems;
        request.log.warn(
          { checkoutError: err.code, problems: problems?.map((p) => `${p.code}${p.refId ? `:${p.refId}` : ''}`) },
          'checkout refused',
        );
        // Tell the customer WHAT is blocking the booking (e.g. the map pin, a
        // sold-out item), not just that it can't be completed.
        const message = problems?.length ? problems.map((p) => p.message).join(' ') : err.message;
        return reply.status(status).send({ error: err.code, message, details: err.details });
      }
      request.log.error({ err }, 'checkout failed');
      return reply.status(500).send({ error: 'checkout_failed' });
    }
  });

  /**
   * Standalone shop checkout — custom printed/digital goods with no party.
   * Guests allowed (same as /api/checkout). No date/time/venue/map pin.
   */
  app.post('/api/shop/checkout', async (request, reply) => {
    const schema = z.object({
      items: z
        .array(z.object({ serviceId: z.string().max(40), quantity: z.number().int().min(0).max(9999) }))
        .min(1),
      emirate: z.string().max(40).nullable().optional(),
      address: z
        .object({
          area: z.string().max(120).optional(),
          street: z.string().max(120).optional(),
          villa: z.string().max(120).optional(),
          details: z.string().max(300).optional(),
        })
        .nullable()
        .optional(),
      customization: z
        .object({
          // Only our own Cloudinary uploads — never an arbitrary URL the team
          // would open from the dashboard.
          refImages: z
            .array(z.string().url().max(500).startsWith('https://res.cloudinary.com/'))
            .max(3)
            .optional(),
          wantDraw: z.boolean().optional(),
        })
        .nullable()
        .optional(),
      provider: z.enum(['tabby', 'tamara', 'stripe', 'ziina']),
      lang: z.enum(['en', 'ar']).optional(),
      termsAccepted: z.boolean().optional(),
      guest: z
        .object({
          name: z.string().trim().min(2).max(120),
          phone: z.string().trim().min(6).max(30),
          // Backup phone is optional — most customers have one number, and
          // requiring a second one was the top reason guest checkout stalled.
          backupPhone: z.string().trim().max(30).optional(),
          email: z.string().trim().email(),
        })
        .optional(),
      attribution: attributionSchema,
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    }
    const customerId = customerFromRequest(request);
    if (!customerId && !parsed.data.guest) {
      return reply.status(401).send({ error: 'auth_required', message: 'Please sign in or enter your details.' });
    }
    if (tabbySandboxBlocked(request, parsed.data.provider)) return reply.status(400).send(PROVIDER_UNAVAILABLE);
    try {
      const result = await startShopCheckout({
        items: parsed.data.items,
        emirate: parsed.data.emirate ?? null,
        address: parsed.data.address ?? null,
        customization: parsed.data.customization ?? null,
        customerId: customerId || null,
        guest: parsed.data.guest,
        provider: parsed.data.provider,
        lang: parsed.data.lang,
        termsAccepted: parsed.data.termsAccepted,
        attribution: attributionFrom(request, parsed.data.attribution),
      });
      return result;
    } catch (err) {
      if (err instanceof CheckoutError) {
        const status = err.code === 'unavailable' ? 409 : 422;
        return reply.status(status).send({ error: err.code, message: err.message, details: err.details });
      }
      request.log.error({ err }, 'shop checkout failed');
      return reply.status(500).send({ error: 'checkout_failed' });
    }
  });

  /**
   * What the "confirming your payment" screen polls. It reports the
   * server's own view — it never asks the app what happened, and the
   * redirect back from the provider proves nothing on its own (§4.7).
   */
  app.get('/api/orders/:orderId', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    // Order ids are a visible sequence, so require the unguessable view token
    // (issued in the provider return URL) — otherwise anyone could enumerate
    // orders and read their status/amount.
    const { t } = request.query as { t?: string };
    if (!orderViewTokenValid(orderId, t)) {
      return reply.status(404).send({ error: 'not_found' });
    }
    const selectOrder = `SELECT o.id, o.status, o.total_fils, o.event_id, o.kind,
              p.provider, p.provider_payment_id, p.status AS payment_status, p.checkout_url
         FROM orders o
         LEFT JOIN LATERAL (
           SELECT * FROM payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
         ) p ON TRUE
        WHERE o.id = $1`;
    const { rows } = await pool.query(selectOrder, [orderId]);
    let order = rows[0];
    if (!order) return reply.status(404).send({ error: 'not_found' });

    // If the payment is still settling, re-verify with the provider right now —
    // an authenticated API call + amount check through the SAME confirmation
    // path as a webhook. This confirms the order within seconds of the customer
    // returning even when the provider webhook was missed or rejected, instead
    // of waiting for the 10-minute reconcile sweep. Failures are swallowed: the
    // order stays 'processing' and reconcile will still chase it.
    // 'awaiting_payment' with a provider payment id is included so a card whose
    // success webhook was lost (Stripe jumps awaiting_payment→paid, no
    // 'processing' step) is still confirmed the moment the customer lands here.
    // At most once per ~10 s per order: the screen polls every ~2 s per waiting
    // customer, and each re-verify is a provider API call.
    if ((order.status === 'processing' || order.status === 'awaiting_payment') && order.provider && order.provider_payment_id
        && claimOrderReverify(order.id)) {
      try {
        await processDelivery(null, order.provider, order.provider_payment_id);
        const refreshed = await pool.query(selectOrder, [orderId]);
        if (refreshed.rows[0]) order = refreshed.rows[0];
      } catch {
        /* leave as-is; the reconcile sweep is the backstop */
      }
    }

    // Customer-facing booking reference = EV-<sales-receipt number>, the SAME
    // number shown on My Event, the receipt and every email/WhatsApp. Never show
    // the raw internal event id on the "you're booked" screen.
    let reference: string | null = order.event_id ?? null;
    if (order.event_id || order.id) {
      const rr = await pool.query<{ number: string }>(
        `SELECT number FROM finance_receipts
          WHERE event_id = $1 OR order_id = $2
          ORDER BY (event_id = $1) DESC NULLS LAST, id LIMIT 1`,
        [order.event_id ?? null, order.id],
      );
      if (rr.rows[0]?.number) reference = `EV-${rr.rows[0].number}`;
    }

    return {
      orderId: order.id,
      status: order.status,
      kind: order.kind,
      paymentStatus: order.payment_status,
      provider: order.provider,
      eventId: order.event_id,
      reference,
      totalFils: Number(order.total_fils),
      totalDisplay: formatAed(Number(order.total_fils)),
      // The app shows a neutral waiting state until this flips. A booking is
      // confirmed once its event exists; a shop order (no event) is confirmed
      // as soon as it is paid.
      // An invoice-balance payment settles an invoice (no event), so 'paid' alone
      // is confirmation there too.
      confirmed: order.status === 'paid' && (order.kind === 'shop' || order.kind === 'invoice_pay' || Boolean(order.event_id)),
    };
  });

  /**
   * Manual-order payment link. A Manager creates the order (priced items +
   * date/time/emirate); the customer opens this to complete their details and
   * pay. All three routes require the unguessable order-view token.
   */
  app.get('/api/orders/:orderId/paylink', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const { t } = request.query as { t?: string };
    if (!orderViewTokenValid(orderId, t)) return reply.status(404).send({ error: 'not_found' });
    const { rows } = await pool.query(
      `SELECT o.id, o.status, o.total_fils, o.cart, o.quote, o.event_id, o.source, o.kind,
              c.name AS customer_name, c.phone, c.email
         FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.id = $1`,
      [orderId],
    );
    const o = rows[0];
    if (!o || o.source !== 'manual') return reply.status(404).send({ error: 'not_found' });
    // An invoice-balance link shows (and later charges) the invoice's CURRENT
    // balance, not the figure frozen when the link was first made. A refusal
    // (nothing due / balance changed mid-payment) surfaces at Pay instead.
    if (o.kind === 'invoice_pay' && o.status !== 'paid') {
      try {
        const balance = await syncInvoicePayBalance(orderId);
        if (balance != null) o.total_fils = balance;
      } catch { /* shown when the customer taps Pay */ }
    }
    const cart = (o.cart ?? {}) as any;
    const quote = (o.quote ?? {}) as any;
    return {
      orderId: o.id,
      status: o.status,
      kind: o.kind,
      // A booking is confirmed once its event exists; an add-on attaches to an
      // existing event, so 'paid' alone is confirmation.
      confirmed: o.status === 'paid' && (o.kind === 'addon' || o.kind === 'invoice_pay' || Boolean(o.event_id)),
      totalFils: Number(o.total_fils),
      totalDisplay: formatAed(Number(o.total_fils)),
      items: (quote.lines ?? [])
        .filter((l: any) => l.kind !== 'discount')
        .map((l: any) => ({ label: l.label, quantity: l.quantity, amountDisplay: formatAed(Number(l.amountFils)) })),
      event: { celebrationType: cart.celebrationType ?? null, eventDate: cart.eventDate ?? null, startTime: cart.startTime ?? null, emirate: cart.emirate ?? null },
      customer: { name: o.customer_name, phone: o.phone, email: o.email },
      prefill: { eventFor: cart.eventFor ?? '', address: cart.address ?? null, mapPin: cart.mapPin ?? null },
    };
  });

  app.patch('/api/orders/:orderId/paylink', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const { t } = request.query as { t?: string };
    if (!orderViewTokenValid(orderId, t)) return reply.status(404).send({ error: 'not_found' });
    const schema = z.object({
      eventFor: z.string().min(1).max(80),
      fullName: z.string().min(1).max(120).optional(),
      email: z.string().email().optional(),
      phone: z.string().min(3).max(40).optional(),
      address: z.object({ area: z.string().optional(), street: z.string().optional(), villa: z.string().optional(), details: z.string().optional() }).optional(),
      // A pin, or "I'll pin the exact location later" (locationTbd) when the
      // map cannot load: the same path as the main checkout, so a pay link
      // never falls back to an invented Downtown Dubai pin.
      mapPin: z.object({ lat: z.number(), lng: z.number() }).nullable().optional(),
      locationTbd: z.boolean().optional(),
      termsAccepted: z.literal(true),
    }).refine((b) => Boolean(b.mapPin) || b.locationTbd === true, { message: 'map pin required', path: ['mapPin'] });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    const d = parsed.data;
    let phone = '';
    if (d.phone && d.phone.trim()) {
      const valid = toValidCustomerPhone(d.phone);
      if (!valid) return reply.status(400).send({ error: 'invalid_phone', message: 'Please enter your phone number with its country code, e.g. +971 50 123 4567.' });
      phone = valid;
    }
    const { rows } = await pool.query(
      `SELECT o.customer_id, o.status, o.cart, o.source, o.kind, (c.password_hash IS NOT NULL) AS registered
         FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`,
      [orderId],
    );
    const o = rows[0];
    if (!o || o.source !== 'manual') return reply.status(404).send({ error: 'not_found' });
    if (o.status !== 'awaiting_payment') return reply.status(409).send({ error: 'not_editable' });
    const cart = {
      ...(o.cart ?? {}),
      eventFor: d.eventFor,
      address: d.address ?? (o.cart ?? {}).address ?? null,
      mapPin: d.mapPin ?? null,
      locationTbd: !d.mapPin,
    };
    await pool.query(`UPDATE orders SET cart = $2, updated_at = now() WHERE id = $1`, [orderId, JSON.stringify(cart)]);
    // The pay link is a bearer link (forwardable). It may fill in a GUEST's
    // contact details for a booking, but must never rewrite the login email /
    // phone of a registered account, nor touch contacts via an add-on or
    // invoice-balance link (those attach to an existing customer).
    const contactLocked = Boolean(o.registered) || o.kind === 'addon' || o.kind === 'invoice_pay';
    await pool.query(
      `UPDATE customers SET
          name  = COALESCE(NULLIF($2,''), name),
          email = COALESCE(NULLIF($3,''), email),
          phone = COALESCE(NULLIF($4,''), phone)
        WHERE id = $1`,
      [o.customer_id, d.fullName ?? '', contactLocked ? '' : (d.email ?? ''), contactLocked ? '' : phone],
    );
    return { ok: true };
  });

  app.post('/api/orders/:orderId/paylink/pay', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const { t } = request.query as { t?: string };
    if (!orderViewTokenValid(orderId, t)) return reply.status(404).send({ error: 'not_found' });
    const { rows } = await pool.query(`SELECT status, cart, source, kind FROM orders WHERE id = $1`, [orderId]);
    const o = rows[0];
    if (!o || o.source !== 'manual') return reply.status(404).send({ error: 'not_found' });
    if (o.status === 'paid') return { alreadyPaid: true };
    const cart = (o.cart ?? {}) as any;
    // An add-on attaches to an existing event, so it needs no customer details —
    // only a full manual BOOKING must have its guest/location completed first.
    // An invoice balance (kind invoice_pay) is the same: no guest/location to fill.
    const pinned = Boolean(cart.mapPin && typeof cart.mapPin.lat === 'number');
    if (o.kind !== 'addon' && o.kind !== 'invoice_pay' && (!cart.eventFor || (!pinned && cart.locationTbd !== true))) {
      return reply.status(422).send({ error: 'incomplete', message: 'Please complete your details before paying.' });
    }
    try {
      const s = await createSessionForOrder(orderId);
      return { clientSecret: s.clientSecret, publishableKey: s.publishableKey, eligible: s.eligible };
    } catch (e) {
      if (e instanceof CheckoutError) return reply.status(422).send({ error: e.code, message: e.message });
      return reply.status(500).send({ error: 'pay_failed' });
    }
  });

  /**
   * The Eventana assistant. Answers only from Eventana's own catalogue,
   * and escalates refunds, complaints and price changes to a human
   * rather than answering them.
   */
  app.post('/api/assistant', async (request, reply) => {
    const schema = z.object({
      question: z.string().min(1).max(1000),
      celebrationType: z.string().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return answerAssistant(parsed.data.question, parsed.data.celebrationType);
  });

  /**
   * Real social proof from confirmed events: average rating per package, an
   * overall average, and recent written testimonials (first name only). Public
   * and anonymous — no customer detail beyond a first name leaks.
   */
  app.get('/api/social-proof', async () => {
    const [perPkg, overall, testi] = await Promise.all([
      pool.query(
        `SELECT e.package_id, round(avg(r.stars)::numeric, 1) AS avg, count(*)::int AS count
           FROM event_ratings r JOIN events e ON e.id = r.event_id
          WHERE e.package_id IS NOT NULL
          GROUP BY e.package_id`,
      ),
      pool.query(`SELECT round(avg(stars)::numeric, 1) AS avg, count(*)::int AS count FROM event_ratings`),
      pool.query(
        // PUBLIC testimonials: ONLY happy 4–5★ reviews. Low ratings (1–3★) carry
        // the customer's private complaint text and are INTERNAL ONLY — they must
        // never surface on the public site. (This filter was missing, which leaked
        // negative internal feedback onto the landing page.)
        `SELECT r.stars, r.feedback, c.name
           FROM event_ratings r
           JOIN events e ON e.id = r.event_id
           LEFT JOIN customers c ON c.id = e.customer_id
          WHERE r.stars >= 4 AND r.feedback IS NOT NULL AND length(trim(r.feedback)) > 0
          ORDER BY r.created_at DESC LIMIT 8`,
      ),
    ]);
    return {
      packages: Object.fromEntries(
        perPkg.rows.map((p) => [p.package_id, { avg: Number(p.avg), count: p.count }]),
      ),
      overall: { avg: Number(overall.rows[0]?.avg ?? 0), count: overall.rows[0]?.count ?? 0 },
      testimonials: testi.rows.map((x) => ({
        stars: x.stars,
        feedback: x.feedback,
        name: String(x.name ?? '').trim().split(' ')[0] || 'Guest',
      })),
    };
  });

  /** Anonymous visit ping — the site calls this once per session on load. Stores
   *  only a hashed random browser id per day (no personal data), for the
   *  visitors → registered → booked funnel. Always 204, never errors the page. */
  app.post('/api/track', async (request, reply) => {
    try {
      // sendBeacon posts text/plain (a "simple" request: no CORS preflight), so
      // the body may arrive as a JSON string.
      let raw: unknown = request.body ?? {};
      if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = {}; } }
      const b = (raw && typeof raw === 'object' ? raw : {}) as { vid?: string; sid?: string; events?: unknown };
      // Page-level analytics (time on page, exit page, booking step). A call with
      // `events` is a page event, not the once-per-session visit ping.
      if (Array.isArray(b.events)) {
        await recordPageEvents(b, request.headers['user-agent']);
        return reply.status(204).send();
      }
      // Owner, 11 Dec: count real visitors only. Bots and link-preview fetchers
      // are skipped here; the site sends `engaged: true` only once the visitor
      // has kept the page open (tab visible) for a few seconds, so someone who
      // closes it within a second is not counted as a visitor.
      if (isBot(request.headers['user-agent'])) return reply.status(204).send();
      const vid = String(b.vid ?? '').trim();
      if (vid && vid.length <= 200) {
        const hash = createHash('sha256').update(vid).digest('hex').slice(0, 32);
        const engaged = (b as { engaged?: unknown }).engaged === true;
        await ensureSiteAnalyticsTables();
        await pool.query(
          `INSERT INTO site_visits (visitor_hash, day, engaged) VALUES ($1, $2::date, $3)
           ON CONFLICT (visitor_hash, day) DO UPDATE
             SET hits = site_visits.hits + 1, engaged = site_visits.engaged OR EXCLUDED.engaged`,
          [hash, dubaiYMD(), engaged],
        );
      }
    } catch { /* analytics must never break the page */ }
    return reply.status(204).send();
  });

  /* ------------------------ Website lead capture -------------------------- */
  // A visitor who isn't ready to book can leave their number here; it becomes a
  // lead in the owner's Leads screen (same table as WhatsApp) and alerts the team.
  app.post('/api/lead', async (request, reply) => {
    const p = z.object({
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().min(7).max(20)
        .refine((v) => v.replace(/\D/g, '').length >= 9, 'invalid phone'),
      email: z.string().email().max(160).optional(),
      message: z.string().max(1000).optional(),
      eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      emirate: z.string().max(40).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    try {
      const { captureWebsiteLead } = await import('../domain/whatsappLeads.js');
      const r = await captureWebsiteLead(p.data);
      return { ok: true, code: r.welcomeCode };
    } catch {
      return reply.status(500).send({ error: 'lead_failed' });
    }
  });

  /* --------------- Guest feedback (no account, signed link) --------------- */
  // A customer without an app account can still rate their event: the feedback
  // link carries a signed, event-scoped token (issueFeedbackToken) that grants
  // rating of exactly that one event. Nothing else is reachable with it.

  /** Guest feedback page context — verifies the token, returns the event + any
   *  existing rating so the page can prefill. */
  app.get('/api/public/feedback', async (request, reply) => {
    const { event, t } = request.query as { event?: string; t?: string };
    if (!event || verifyFeedbackToken(t) !== event) return reply.status(403).send({ error: 'invalid_link' });
    const { rows } = await pool.query(
      `SELECT e.id, to_char(e.event_date,'YYYY-MM-DD') AS event_date, e.phase, o.cart,
              (SELECT json_build_object('stars', stars, 'feedback', feedback) FROM event_ratings WHERE event_id = e.id) AS rating
         FROM events e LEFT JOIN orders o ON o.id = e.order_id WHERE e.id = $1`,
      [event],
    );
    const ev = rows[0];
    if (!ev) return reply.status(404).send({ error: 'not_found' });
    return {
      eventId: ev.id,
      eventDate: ev.event_date,
      honour: (ev.cart?.eventFor ?? '').trim() || null,
      rating: ev.rating?.stars ? ev.rating : null,
    };
  });

  /** Guest feedback submit — same effect as the in-app rating, keyed by the
   *  signed token instead of a session. */
  app.post('/api/public/feedback', async (request, reply) => {
    const p = z.object({
      event: z.string(),
      t: z.string(),
      stars: z.number().int().min(1).max(5),
      feedback: z.string().max(2000).optional(),
    }).safeParse(request.body);
    if (!p.success) return reply.status(400).send({ error: 'invalid_request' });
    const { event, t, stars, feedback } = p.data;
    if (verifyFeedbackToken(t) !== event) return reply.status(403).send({ error: 'invalid_link' });
    if (stars < 4 && !(feedback ?? '').trim()) {
      return reply.status(400).send({ error: 'feedback_required', message: 'Please tell us what could have been better so we can improve.' });
    }
    const { rows } = await pool.query(`SELECT customer_id, phase FROM events WHERE id = $1`, [event]);
    const ev = rows[0];
    if (!ev) return reply.status(404).send({ error: 'not_found' });
    if (String(ev.phase).toLowerCase().includes('cancel')) return reply.status(409).send({ error: 'event_cancelled' });
    // Only ratable once the party has actually started/finished — the feedback
    // link is sent after the event, so this just guards against an early rating
    // (and its early crew reward) if the link is opened ahead of time.
    if (!['Party Started', 'Event Completed'].includes(ev.phase)) {
      return reply.status(409).send({ error: 'event_not_started' });
    }
    const inserted = await pool.query(
      `INSERT INTO event_ratings (event_id, customer_id, stars, feedback)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id) DO UPDATE
         SET stars = EXCLUDED.stars, feedback = EXCLUDED.feedback, created_at = now()
       RETURNING id`,
      [event, ev.customer_id ?? null, stars, feedback ?? null],
    );
    await pool.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       VALUES ($1,'push','rating_received', now(), $2)`,
      [event, JSON.stringify({ eventId: event, stars })],
    ).catch(() => {});
    void import('../domain/eventContext.js')
      .then(({ staffEventBrief }) => staffEventBrief(event))
      .then(async (b) => (await import('../integrations/push.js')).pushToEventCrew(event, 'New rating ⭐', `${stars}/5 · ${b.line}`, { eventId: event }))
      .catch(() => {});
    void recordGoodFeedbackRewards({ eventId: event, ratingId: inserted.rows[0].id, stars, feedback: feedback ?? null }).catch(() => {});
    // They gave feedback — stop any pending feedback reminder (email + WhatsApp).
    void cancelPendingFeedbackNotifications(event);
    return { ok: true, stars };
  });

  /**
   * AI party planner — a real, deterministic recommender over the live
   * catalogue (same philosophy as the assistant: never invents a price). Given
   * a celebration, head count and budget it returns a concrete proposal the
   * app can drop straight into the cart: a package when one fits, otherwise a
   * budget-fitted Build-Your-Own bundle that reaches the 15% threshold when it
   * can. A matching theme is included.
   */
  /** AI Event Designer: theme + budget → a party concept priced from the live catalogue. */
  app.post('/api/design', async (request, reply) => {
    const parsed = designSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    return designParty(parsed.data);
  });

  app.post('/api/plan', async (request, reply) => {
    const schema = z.object({
      celebrationType: z.enum(['kids', 'graduation', 'bride', 'baby', 'gender', 'adult', 'customc']).default('kids'),
      childrenCount: z.number().int().min(1).max(500).default(20),
      budgetFils: z.number().int().min(0).nullable().optional(),
      age: z.string().max(20).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { celebrationType, childrenCount, budgetFils, age } = parsed.data;
    const cfg = await loadConfig();
    const budget = budgetFils && budgetFils > 0 ? budgetFils : Number.MAX_SAFE_INTEGER;

    const costOf = (s: any) =>
      s.pricing?.kind === 'per_child'
        ? s.priceFils * Math.max(childrenCount, s.pricing.minChildren ?? 1)
        : s.pricing?.kind === 'per_piece'
          ? s.priceFils * (s.pricing.minQuantity ?? 1)
          : s.priceFils;
    const qtyOf = (s: any) =>
      s.pricing?.kind === 'per_child' ? Math.max(childrenCount, s.pricing.minChildren ?? 1) : (s.pricing?.minQuantity ?? 1);

    const { rows: themeRows } = await pool.query(
      `SELECT id, name FROM themes WHERE active AND celebration_type = $1 ORDER BY popular DESC, sort_order LIMIT 1`,
      [celebrationType],
    );
    const theme = themeRows[0] ?? null;

    // 1) A ready-made package for THIS celebration that fits — the fullest
    //    within budget. Must filter by celebrationType or a kids plan could be
    //    handed a gender package (and vice-versa).
    const pkg = [...cfg.packages.values()]
      .filter((p) => p.celebrationType === celebrationType && p.priceFils <= budget)
      .sort((a, b) => b.priceFils - a.priceFils)[0];
    if ((celebrationType === 'kids' || celebrationType === 'gender') && pkg) {
      return {
        kind: 'package',
        celebrationType,
        packageId: pkg.id,
        services: {},
        themeId: theme?.id ?? null,
        themeName: theme?.name ?? null,
        estTotalFils: pkg.priceFils,
        summary: `${pkg.name} — ${pkg.capacity}, ${pkg.durationHours}h, setup handled by Eventana. Fits your budget with room for extras.`,
      };
    }

    // 2) Build-Your-Own bundle, greedy within budget.
    const eligible = [...cfg.services.values()]
      .filter((s) => !s.needsAdminReview)
      .filter((s) => !s.celebrationTypes || s.celebrationTypes.includes(celebrationType));
    const chosen: Record<string, number> = {};
    let total = 0;
    const tryAdd = (pred: (s: any) => boolean) => {
      const cand = eligible.filter((s) => pred(s) && !chosen[s.id]).sort((a, b) => costOf(a) - costOf(b));
      for (const s of cand) {
        if (total + costOf(s) <= budget) { chosen[s.id] = qtyOf(s); total += costOf(s); return true; }
      }
      return false;
    };
    tryAdd((s) => /backdrop/i.test(s.name));
    tryAdd((s) => s.pricing?.kind === 'per_child'); // an activity
    tryAdd((s) => s.isFoodStation);
    const threshold = (cfg.rules as any).byoDiscountThresholdFils ?? 250_000;
    let guard = 0;
    while (total < Math.min(budget, threshold) && guard++ < 10) {
      if (!tryAdd(() => true)) break;
    }

    return {
      kind: 'byo',
      celebrationType,
      packageId: null,
      services: chosen,
      themeId: theme?.id ?? null,
      themeName: theme?.name ?? null,
      estTotalFils: total,
      summary:
        Object.keys(chosen).length > 0
          ? `A custom ${childrenCount}-child celebration${age ? ` for age ${age}` : ''} — ${Object.keys(chosen).length} services${total >= threshold ? ', which unlocks 15% off' : ''}.`
          : 'Tell me a little more budget and I’ll put a party together.',
    };
  });

  /* --------------------------- customer accounts ------------------------ */
  // Simple, additive self-service accounts. These do not change the checkout
  // contract: checkout still takes a customerId — registration just creates a
  // real one instead of the demo customer.

  const hashPassword = (password: string): string => {
    const salt = randomBytes(16).toString('hex');
    return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  };
  const verifyPassword = (password: string, stored: string | null): boolean => {
    if (!stored || !stored.includes(':')) return false;
    const [salt, hash] = stored.split(':');
    const check = scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(check, 'hex');
    const b = Buffer.from(hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  };

  /**
   * Email a signed, single-use "set your password" link. kind 'reset' is the
   * forgot-password flow; kind 'claim' finishes setting up an account on an
   * existing guest record (proves the registrant owns the email). Both land on
   * the app's ?reset= screen and complete via POST /api/customers/reset.
   */
  const sendPasswordLinkEmail = async (
    c: { id: string; name: string | null; password_hash: string | null },
    to: string,
    kind: 'reset' | 'claim',
  ): Promise<void> => {
    if (!emailEnabled()) return;
    const link = `${config.publicAppUrl}/?reset=${issueResetToken(c.id, c.password_hash, kind)}`;
    const first = String(c.name ?? 'there').split(' ')[0].replace(/[<>&"]/g, '');
    const intro = kind === 'claim'
      ? 'Someone (hopefully you!) asked to create an Eventana account with this email. We found your past bookings — tap below to choose your password and finish setting up your account. This link expires in 24 hours. If this wasn\'t you, you can ignore this email.'
      : 'Tap below to set a new password. This link expires in 30 minutes. If you didn\'t ask for this, you can ignore this email.';
    const cta = kind === 'claim' ? 'Finish setting up my account →' : 'Reset my password →';
    await sendEmail({
      to,
      subject: kind === 'claim' ? 'Finish setting up your Eventana account' : 'Reset your Eventana password',
      html: `<!doctype html><html><body style="margin:0;background:#faf6f2;font-family:'Segoe UI',Arial,sans-serif;color:#3B3641">
          <div style="max-width:520px;margin:0 auto;padding:24px">
            <div style="text-align:center;padding:14px 0 18px"><span style="font-size:22px;font-weight:800;color:#E94F9C">Eventana</span></div>
            <div style="background:#fff;border-radius:18px;padding:26px 24px;line-height:1.6;font-size:15px">
              <p style="margin:0 0 14px">Hi ${first} 👋</p>
              <p style="margin:0 0 18px">${intro}</p>
              <a href="${link}" style="display:inline-block;background:#E94F9C;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:12px">${cta}</a>
            </div>
          </div></body></html>`,
    }).catch(() => null);
  };

  const blankToUndef = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
  app.post('/api/customers/register', async (request, reply) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      phone: z.string().trim().min(6).max(30),
      // The checkout form sends an empty backup phone / DOB when left blank:
      // treat "" as "not given" instead of refusing the whole registration.
      backupPhone: z.preprocess(blankToUndef, z.string().trim().min(6).max(30).optional()),
      password: z.string().min(6).max(200),
      referralCode: z.preprocess(blankToUndef, z.string().trim().max(40).optional()),
      dateOfBirth: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      // Ad attribution the app captured on landing (fbc/fbp/utm…), passed through
      // so the CompleteRegistration reported to Meta is credited to the right ad.
      attribution: z.record(z.string()).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_request', details: parsed.error.flatten() });
    }
    const { email, phone, backupPhone, password, referralCode, dateOfBirth } = parsed.data;
    const name = titleCaseName(parsed.data.name);
    // A phone must carry a dialling key (country code). UAE 05X/5X is accepted and
    // stored as +9715XXXXXXXX; anything without a usable key is rejected.
    const validPhone = toValidCustomerPhone(phone);
    if (!validPhone) {
      return reply.status(400).send({ error: 'invalid_phone', message: 'Please enter your phone number with its country code, e.g. +971 50 123 4567.' });
    }
    let validBackup: string | null = null;
    if (backupPhone) {
      validBackup = toValidCustomerPhone(backupPhone);
      if (!validBackup) {
        return reply.status(400).send({ error: 'invalid_backup_phone', message: 'Please enter the backup number with its country code, e.g. +971 50 123 4567.' });
      }
    }
    // A valid referral code links the new customer to the referrer (who is
    // rewarded on this customer's FIRST confirmed booking, in confirm.ts — never
    // instantly, so throwaway accounts can't mint credit).
    let referredBy: string | null = null;
    const welcomeCredit = 0;
    if (referralCode) {
      const norm = referralCode.toUpperCase();
      const { rows } = await pool.query(`SELECT id FROM customers WHERE referral_code = $1`, [norm]);
      if (rows[0]) referredBy = norm;
    }

    // A unique personal referral code for this customer (retry on a rare clash).
    let myCode = makeReferralCode(name);
    for (let attempt = 0; attempt < 3; attempt++) {
      const clash = await pool.query(`SELECT 1 FROM customers WHERE referral_code = $1`, [myCode]);
      if (!clash.rowCount) break;
      myCode = makeReferralCode(name);
    }

    // Is there already a customer record for this email?
    //  - WITH a password → a real account; ask them to sign in (409).
    //  - WITHOUT a password → a guest / QuickBooks-migrated record carrying their
    //    PAST bookings and points. SECURITY: typing an email proves nothing, so we
    //    must NOT set a password on (or sign anyone into) that record here — that
    //    was an account takeover of every guest. Instead we email a signed,
    //    single-use "claim your account" link to that address; only opening it
    //    (POST /api/customers/reset) sets the password. The record is never lost.
    const existing = await pool.query(
      'SELECT id, name, password_hash FROM customers WHERE lower(email) = lower($1) LIMIT 1', [email]);
    if (existing.rowCount) {
      const row = existing.rows[0] as { id: string; name: string | null; password_hash: string | null };
      if (row.password_hash) {
        return reply.status(409).send({ error: 'email_taken', message: 'An account with this email already exists — please sign in.' });
      }
      await sendPasswordLinkEmail(row, email, 'claim');
      return reply.status(202).send({
        claimEmailSent: true,
        message: 'We emailed you a link to finish setting up your account. Open it to choose your password — your past bookings will be waiting.',
      });
    }

    const id = `CUST-${randomBytes(4).toString('hex').toUpperCase()}`;
    await pool.query(
      `INSERT INTO customers (id, name, phone, backup_phone, email, password_hash, referral_code, referred_by, referral_credit_fils, date_of_birth)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, name, validPhone, validBackup, email, hashPassword(password), myCode, referredBy, welcomeCredit, dateOfBirth ?? null],
    );
    // Report the sign-up to Meta (CompleteRegistration) so ads can optimise for
    // registrations, not only purchases. Best-effort — never blocks the response.
    void import('../domain/attribution.js').then(({ reportRegistrationToMeta }) =>
      reportRegistrationToMeta(
        { id, name, phone, email },
        { ...(parsed.data.attribution ?? {}), clientIp: clientIp(request), userAgent: request.headers['user-agent'] ?? null } as any,
      ),
    ).catch(() => {});
    return {
      customerId: id, name, email, phone, token: issueCustomerToken(id),
      referralCode: myCode, welcomeCreditFils: welcomeCredit,
    };
  });

  /** The signed-in customer's own profile, for the edit-profile screen. */
  app.get('/api/customers/me', async (request, reply) => {
    const customerId = customerFromRequest(request);
    if (!customerId) return reply.status(401).send({ error: 'auth_required' });
    const { rows } = await pool.query(
      `SELECT name, email, phone, backup_phone,
              to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth
         FROM customers WHERE id = $1`,
      [customerId],
    );
    if (!rows[0]) return reply.status(404).send({ error: 'not_found' });
    const c = rows[0];
    return { name: c.name, email: c.email, phone: c.phone, backupPhone: c.backup_phone, dateOfBirth: c.date_of_birth };
  });

  /** Update the signed-in customer's editable profile fields. */
  app.patch('/api/customers/me', async (request, reply) => {
    const customerId = customerFromRequest(request);
    if (!customerId) return reply.status(401).send({ error: 'auth_required' });
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().min(6).max(30).optional(),
      backupPhone: z.string().trim().min(6).max(30).optional(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = parsed.data;
    let phone: string | null = null;
    let backupPhone: string | null = null;
    if (d.phone) {
      phone = toValidCustomerPhone(d.phone);
      if (!phone) return reply.status(400).send({ error: 'invalid_phone', message: 'Please enter your phone number with its country code, e.g. +971 50 123 4567.' });
    }
    if (d.backupPhone) {
      backupPhone = toValidCustomerPhone(d.backupPhone);
      if (!backupPhone) return reply.status(400).send({ error: 'invalid_backup_phone', message: 'Please enter the backup number with its country code, e.g. +971 50 123 4567.' });
    }
    await pool.query(
      `UPDATE customers SET
         name = COALESCE($2, name),
         phone = COALESCE($3, phone),
         backup_phone = COALESCE($4, backup_phone),
         date_of_birth = COALESCE($5::date, date_of_birth)
       WHERE id = $1`,
      [customerId, d.name ?? null, phone, backupPhone, d.dateOfBirth ?? null],
    );
    return { ok: true };
  });

  /**
   * Live promo-code check for the signed-in customer at a given subtotal, so
   * the app can show the exact saving before paying.
   */
  app.post('/api/promo/check', async (request, reply) => {
    // `code` alone keeps the original contract. With a `cart`, the response also
    // carries `final`: the amount checkout will REALLY charge for this cart and
    // these discount choices, computed by the same server code as checkout (incl.
    // the no-stacking rule). `code` may then be omitted (credit / points only).
    const schema = z.object({
      code: z.string().trim().min(1).max(40).optional(),
      subtotalFils: z.number().int().min(0).optional(),
      cart: cartSchema.optional(),
      provider: z.string().max(20).nullable().optional(),
      offerToken: z.string().max(64).nullable().optional(),
      useCredit: z.boolean().optional(),
      redeemPoints: z.boolean().optional(),
      /** Guest checkout: the email typed in the contact details. */
      email: z.string().trim().max(200).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success || (!parsed.data.code && !parsed.data.cart)) {
      return reply.status(400).send({ error: 'invalid_request' });
    }
    // Anyone can check a general code (guest checkout included). A personal
    // voucher is still scoped to its owner inside validatePromo; a guest is
    // matched to it only by booking with the email the code was sent to. That
    // match unlocks the code alone, never the owner's points or store credit.
    const signedIn = customerFromRequest(request);
    const byEmail = signedIn ? null : await personalCodeOwnerByEmail(pool, parsed.data.code, parsed.data.email);
    const customerId = signedIn || byEmail;
    if (byEmail) {
      parsed.data.useCredit = false;
      parsed.data.redeemPoints = false;
    }
    let final: Awaited<ReturnType<typeof previewCheckoutTotal>> | null = null;
    if (parsed.data.cart) {
      final = await previewCheckoutTotal({
        cart: parsed.data.cart as unknown as CartInput,
        provider: parsed.data.provider ?? null,
        offerToken: parsed.data.offerToken ?? null,
        customerId: customerId || null,
        discounts: {
          promoCode: parsed.data.code ?? null,
          useCredit: parsed.data.useCredit,
          redeemPoints: parsed.data.redeemPoints,
        },
      }).catch(() => null);
    }
    if (!parsed.data.code) return { ok: true, final };
    // A manual-order link that already carries a team discount: no codes on top.
    if (parsed.data.offerToken && (await offerHasDiscount(parsed.data.offerToken).catch(() => false))) {
      return { ok: false, reason: PROMO_OFFER_HAS_DISCOUNT, final };
    }
    // Codes apply to full payment only (owner rule 19 Nov): with Tabby / Tamara selected the code is refused.
    if (isBnplProvider(parsed.data.provider) && !(await resolveStaffCode(pool, parsed.data.code).catch(() => null))) {
      return { ok: false, reason: PROMO_FULL_PAYMENT_ONLY, fullPaymentOnly: true, final };
    }
    // Judge the code on the same bases checkout uses (pre-BYO price for min spend,
    // party value for percent codes) so the preview never disagrees with the charge.
    const v = await validatePromo(
      pool,
      parsed.data.code,
      customerId,
      final?.minSpendBaseFils ?? final?.subtotalFils ?? parsed.data.subtotalFils ?? 0,
      final?.percentBaseFils ?? final?.minSpendBaseFils ?? parsed.data.subtotalFils ?? 0,
    );
    return v.ok
      ? { ok: true, code: v.code, amountFils: v.amountFils, freeDelivery: v.freeDelivery, final }
      : { ok: false, reason: v.reason, final };
  });

  /**
   * Signs a direct Cloudinary upload for custom-theme reference images. The
   * customer may attach these before an order exists, so this isn't event- or
   * account-scoped; it only ever returns a short-lived signature for the
   * `eventana/themes` folder (image bytes go straight to Cloudinary).
   */
  app.post('/api/customers/uploads/sign', async (_request, reply) => {
    if (!uploadsEnabled()) return reply.status(503).send({ error: 'uploads_unavailable' });
    const signed = signUpload('eventana/themes', { imagesOnly: true }); // audit 11 Dec: photos only
    if (!signed) return reply.status(503).send({ error: 'uploads_unavailable' });
    return signed;
  });

  app.post('/api/customers/login', async (request, reply) => {
    const schema = z.object({ email: z.string().trim().email(), password: z.string().min(1) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { email, password } = parsed.data;
    const { rows } = await pool.query(
      'SELECT id, name, phone, email, password_hash, referral_code FROM customers WHERE lower(email) = lower($1) LIMIT 1',
      [email],
    );
    const c = rows[0];
    if (!c || !verifyPassword(password, c.password_hash)) {
      return reply.status(401).send({ error: 'invalid_credentials', message: 'Wrong email or password.' });
    }
    return {
      customerId: c.id, name: c.name, email: c.email, phone: c.phone,
      token: issueCustomerToken(c.id), referralCode: c.referral_code ?? null,
    };
  });

  /**
   * Request a password reset. Always returns ok — it never reveals whether an
   * email is registered. When it is, a short-lived signed link is emailed.
   */
  app.post('/api/customers/forgot', async (request, reply) => {
    const schema = z.object({ email: z.string().trim().email() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid_request' });
    const { rows } = await pool.query(
      'SELECT id, name, password_hash FROM customers WHERE lower(email) = lower($1) LIMIT 1',
      [parsed.data.email],
    );
    const c = rows[0];
    if (c) await sendPasswordLinkEmail(c, parsed.data.email, 'reset');
    return { ok: true };
  });

  /** Complete a password reset with a valid token. */
  app.post('/api/customers/reset', async (request, reply) => {
    const schema = z.object({ token: z.string().min(10), password: z.string().min(6).max(200) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'invalid_request', message: 'Your new password needs at least 6 characters.' });
    }
    const tok = verifyResetToken(parsed.data.token);
    const invalid = { error: 'invalid_token', message: 'This link is invalid, expired or has already been used. Please request a new one.' };
    if (!tok) return reply.status(401).send(invalid);
    const cid = tok.customerId;
    const { rows } = await pool.query('SELECT id, name, email, phone, password_hash FROM customers WHERE id = $1', [cid]);
    const c = rows[0];
    if (!c) return reply.status(404).send({ error: 'not_found' });
    // Single-use: the token is bound to the password hash it was issued against.
    // A claim link is also only for a record that still has no password.
    if (tok.fp !== passwordFingerprint(c.password_hash)) return reply.status(401).send(invalid);
    if (tok.kind === 'claim' && c.password_hash) return reply.status(401).send(invalid);
    // Compare-and-set so two concurrent uses of one link can't both succeed.
    const upd = await pool.query(
      'UPDATE customers SET password_hash = $2 WHERE id = $1 AND password_hash IS NOT DISTINCT FROM $3',
      [cid, hashPassword(parsed.data.password), c.password_hash],
    );
    if (!upd.rowCount) return reply.status(401).send(invalid);
    // Sign them straight in.
    return { customerId: c.id, name: c.name, email: c.email, phone: c.phone, token: issueCustomerToken(c.id) };
  });
}

type CheckoutCart = Parameters<typeof startCheckout>[0]['cart'];
