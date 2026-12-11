/**
 * Anonymous website analytics: page views (time on page, exit page, booking
 * step) and the prices visitors were quoted.
 *
 * No personal data: the visitor is a random id the browser keeps, hashed here
 * (the same hash `site_visits` uses); the session is a random per-tab id; the
 * referrer is reduced to its host; the device is a coarse mobile/tablet/desktop
 * label derived from the user agent (the user agent itself is not stored).
 *
 * Every write here is best-effort: callers swallow errors, so analytics can
 * never break a page or a quote.
 */
import { createHash } from 'node:crypto';
import { pool } from '../db/pool.js';

const dubaiYMD = (ms: number = Date.now()) => new Date(ms + 4 * 3_600_000).toISOString().slice(0, 10);

export const MAX_PAGE_SECONDS = 3600;
/** Owner, 11 Dec: a visit counts as a real visitor once the page stayed open this long (the site's visit ping waits for it). */
export const REAL_VISIT_SECONDS = 3;
const MAX_PATH = 200;

/** Booking-flow steps in funnel order. The customer app sends these names. */
export const BOOKING_STEPS = [
  'packages',          // Explore: the ready-made package list
  'package',           // PackageDetail: one package (castle colour)
  'theme',             // Themes: theme picker
  'build_intake',      // BuildIntake: build-your-own questions
  'build',             // Build: pick items
  'checkout_1_honoree',
  'checkout_2_location',
  'checkout_3_date',
  'checkout_4_contact',
  'checkout_5_addons',
  'checkout_6_review_pay',
  'payment_return',    // back from the payment provider (paid or not)
] as const;
const STEP_SET = new Set<string>(BOOKING_STEPS);

export function visitorHash(vid: unknown): string | null {
  const v = typeof vid === 'string' ? vid.trim() : '';
  if (!v || v.length > 200) return null;
  return createHash('sha256').update(v).digest('hex').slice(0, 32);
}

const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python-requests|axios|node-fetch|go-http|monitor|pingdom|uptime/i;
export function isBot(ua: string | undefined): boolean {
  return !ua || BOT_RE.test(ua);
}

export function deviceOf(ua: string | undefined): 'mobile' | 'tablet' | 'desktop' {
  const s = ua ?? '';
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(s)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(s)) return 'mobile';
  return 'desktop';
}

export function referrerHost(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let host = raw.trim().toLowerCase();
  try { if (/^https?:\/\//.test(host)) host = new URL(host).hostname; } catch { return null; }
  host = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 100);
  return host || null;
}

function cleanPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Paths only: drop any query/hash (could carry tokens or ids) and control chars.
  const p = raw.split(/[?#]/)[0].replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_PATH);
  return p || null;
}

const cleanId = (raw: unknown): string | null =>
  typeof raw === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(raw) ? raw : null;

export function clampSeconds(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_PAGE_SECONDS, n);
}

let ready: Promise<void> | null = null;
export function ensureSiteAnalyticsTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS site_pageviews (
        id            TEXT PRIMARY KEY,
        visitor_hash  TEXT NOT NULL,
        session_id    TEXT NOT NULL,
        day           DATE NOT NULL,
        path          TEXT NOT NULL,
        step          TEXT,
        entered_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        seconds       INT NOT NULL DEFAULT 0,
        is_exit       BOOLEAN NOT NULL DEFAULT true,
        referrer_host TEXT,
        device        TEXT
      )`);
      await pool.query(`CREATE INDEX IF NOT EXISTS site_pageviews_day_idx ON site_pageviews (day)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS site_pageviews_session_idx ON site_pageviews (session_id, entered_at)`);
      await pool.query(`CREATE TABLE IF NOT EXISTS site_quotes (
        id            BIGSERIAL PRIMARY KEY,
        visitor_hash  TEXT,
        cart_key      TEXT NOT NULL,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        day           DATE NOT NULL,
        theme_id      TEXT,
        package_id    TEXT,
        addons        JSONB NOT NULL DEFAULT '[]'::jsonb,
        event_date    TEXT,
        kids          INT,
        emirate       TEXT,
        total_fils    BIGINT NOT NULL
      )`);
      await pool.query(`CREATE INDEX IF NOT EXISTS site_quotes_day_idx ON site_quotes (day)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS site_quotes_dedupe_idx ON site_quotes (visitor_hash, cart_key, created_at)`);
      // Owner, 11 Dec: a visit counts as a real visitor only when the site says
      // the page stayed open a few seconds (see /api/track). Rows from before
      // this column existed stay false: they include bots and 1-second bounces.
      await pool.query(`ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS engaged BOOLEAN NOT NULL DEFAULT false`).catch(() => {}); // table comes from schema.sql
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

export interface PageEvent {
  type?: unknown;   // 'view' | 'leave'
  pvid?: unknown;   // client-made page-view id
  path?: unknown;
  step?: unknown;
  seconds?: unknown;
  ref?: unknown;
}

/**
 * Record page events from one /api/track call.
 *  - view:  a new page view; the session's earlier views stop being the exit page.
 *  - leave: time on page so far (cumulative visible seconds; the latest wins).
 */
export async function recordPageEvents(
  input: { vid?: unknown; sid?: unknown; events?: unknown },
  userAgent: string | undefined,
): Promise<number> {
  if (isBot(userAgent)) return 0;
  const vh = visitorHash(input.vid);
  const sid = cleanId(input.sid);
  if (!vh || !sid || !Array.isArray(input.events)) return 0;
  const events = (input.events as PageEvent[]).slice(0, 10);
  if (!events.length) return 0;
  await ensureSiteAnalyticsTables();
  const device = deviceOf(userAgent);
  let n = 0;
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    const pvid = cleanId(e.pvid);
    if (!pvid) continue;
    if (e.type === 'view') {
      const path = cleanPath(e.path);
      if (!path) continue;
      const step = typeof e.step === 'string' && STEP_SET.has(e.step) ? e.step : null;
      await pool.query(
        `UPDATE site_pageviews SET is_exit = false WHERE session_id = $1 AND visitor_hash = $2 AND is_exit AND id <> $3`,
        [sid, vh, pvid],
      );
      const r = await pool.query(
        `INSERT INTO site_pageviews (id, visitor_hash, session_id, day, path, step, referrer_host, device)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
        [pvid, vh, sid, dubaiYMD(), path, step, referrerHost(e.ref), device],
      );
      n += r.rowCount ?? 0;
    } else if (e.type === 'leave') {
      const r = await pool.query(
        `UPDATE site_pageviews SET seconds = GREATEST(seconds, $3) WHERE id = $1 AND visitor_hash = $2`,
        [pvid, vh, clampSeconds(e.seconds)],
      );
      n += r.rowCount ?? 0;
    }
  }
  return n;
}

/** Window (minutes) in which the same visitor + same cart counts as one quote. */
export const QUOTE_DEDUPE_MINUTES = 10;

export async function recordQuote(
  vid: unknown,
  cart: {
    themeId?: string | null; packageId?: string | null; services?: Array<{ serviceId: string; quantity: number }>;
    eventDate?: string | null; childrenCount?: number | null; emirate?: string | null;
  },
  totalFils: number,
): Promise<boolean> {
  await ensureSiteAnalyticsTables();
  const vh = visitorHash(vid);
  const addons = [...(cart.services ?? [])]
    .map((s) => ({ id: String(s.serviceId).slice(0, 60), qty: Number(s.quantity) || 0 }))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, 60);
  const fields = {
    theme: cart.themeId ?? null,
    pkg: cart.packageId ?? null,
    addons,
    date: cart.eventDate ?? null,
    kids: cart.childrenCount ?? null,
    emirate: cart.emirate ?? null,
    total: totalFils,
  };
  const cartKey = createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 32);
  // Quotes for the same cart can arrive together (fire-and-forget logging): take a lock on that
  // visitor+cart so the "already logged" check and the insert are one step, never two rows.
  const client = await pool.connect();
  try {
  await client.query('BEGIN');
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`site_quote:${vh ?? ''}:${cartKey}`]);
  const r = await client.query(
    `INSERT INTO site_quotes (visitor_hash, cart_key, day, theme_id, package_id, addons, event_date, kids, emirate, total_fils)
     SELECT $1::text, $2::text, $3::date, $4::text, $5::text, $6::jsonb, $7::text, $8::int, $9::text, $10::bigint
      WHERE NOT EXISTS (
        SELECT 1 FROM site_quotes
         WHERE visitor_hash IS NOT DISTINCT FROM $1::text AND cart_key = $2::text
           AND created_at > now() - make_interval(mins => $11::int))`,
    [vh, cartKey, dubaiYMD(), fields.theme, fields.pkg, JSON.stringify(addons), fields.date,
      fields.kids == null ? null : Math.max(0, Math.min(100000, Math.round(Number(fields.kids)) || 0)),
      fields.emirate ? String(fields.emirate).slice(0, 60) : null, Math.round(totalFils), QUOTE_DEDUPE_MINUTES],
  );
  await client.query('COMMIT');
  return (r.rowCount ?? 0) > 0;
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

const num = (v: unknown) => Number(v ?? 0);
const round1 = (v: unknown) => Math.round(num(v) * 10) / 10;

/** The team's site-funnel report for the last `days` days (Dubai calendar days). */
export async function siteFunnelReport(daysRaw: unknown) {
  const days = Math.max(1, Math.min(365, Math.round(Number(daysRaw)) || 30));
  await ensureSiteAnalyticsTables();
  const since = dubaiYMD(Date.now() - (days - 1) * 86_400_000);
  const q = <T = any>(sql: string, params: unknown[] = []) => pool.query<T & Record<string, any>>(sql, [since, ...params]).then((r) => r.rows);

  const [summary, pages, exits, stepRows, devices, referrers, quoteTotals, byPackage, quoteOrders] = await Promise.all([
    q(`WITH s AS (
         SELECT session_id, min(visitor_hash) vh, count(*) views, sum(seconds) secs
           FROM site_pageviews WHERE day >= $1::date GROUP BY session_id)
       SELECT count(DISTINCT vh)::int visitors, count(*)::int sessions,
              coalesce(avg(secs), 0) avg_session_seconds, coalesce(avg(views), 0) pages_per_session,
              coalesce(sum(views), 0)::int pageviews,
              count(*) FILTER (WHERE views = 1)::int single_page_sessions,
              count(*) FILTER (WHERE secs >= ${REAL_VISIT_SECONDS})::int real_sessions,
              count(DISTINCT vh) FILTER (WHERE secs >= ${REAL_VISIT_SECONDS})::int real_visitors
         FROM s`),
    q(`SELECT path, count(*)::int views, round(avg(seconds)::numeric, 1) avg_seconds,
              count(*) FILTER (WHERE is_exit)::int exits
         FROM site_pageviews WHERE day >= $1::date
        GROUP BY path ORDER BY views DESC LIMIT 25`),
    q(`SELECT path, count(*)::int exits
         FROM site_pageviews WHERE day >= $1::date AND is_exit
        GROUP BY path ORDER BY exits DESC LIMIT 15`),
    // Per session: every step reached, and the furthest one (by funnel order).
    q(`SELECT session_id, array_agg(DISTINCT step) steps
         FROM site_pageviews WHERE day >= $1::date AND step IS NOT NULL
        GROUP BY session_id`),
    q(`SELECT coalesce(device, 'unknown') device, count(DISTINCT session_id)::int sessions
         FROM site_pageviews WHERE day >= $1::date GROUP BY 1 ORDER BY 2 DESC`),
    // The session's first page view carries the referrer.
    q(`WITH f AS (
         SELECT DISTINCT ON (session_id) session_id, referrer_host
           FROM site_pageviews WHERE day >= $1::date ORDER BY session_id, entered_at)
       SELECT coalesce(referrer_host, '(direct / none)') referrer, count(*)::int sessions
         FROM f GROUP BY 1 ORDER BY 2 DESC LIMIT 15`),
    q(`SELECT count(*) FILTER (WHERE visitor_hash IS NOT NULL)::int quotes,
              count(DISTINCT visitor_hash)::int visitors,
              count(*) FILTER (WHERE visitor_hash IS NULL)::int quotes_without_visitor_id,
              coalesce(round(avg(total_fils) FILTER (WHERE visitor_hash IS NOT NULL)), 0) avg_total_fils
         FROM site_quotes WHERE day >= $1::date`),
    q(`SELECT coalesce(package_id, '(build your own)') package, count(*)::int quotes,
              count(DISTINCT visitor_hash)::int visitors,
              round(avg(total_fils))::bigint avg_total_fils, min(total_fils)::bigint min_total_fils, max(total_fils)::bigint max_total_fils
         FROM site_quotes WHERE day >= $1::date AND visitor_hash IS NOT NULL
        GROUP BY 1 ORDER BY quotes DESC`),
    // No direct link between a quote and an order (quotes are anonymous), so a
    // quoting visitor is matched to a website booking order created within 24 h
    // after one of their quotes for the SAME package (or none), event date and emirate.
    q(`SELECT count(DISTINCT sq.visitor_hash)::int started,
              count(DISTINCT sq.visitor_hash) FILTER (WHERE o.status IN ('paid','refunded','partially_refunded'))::int paid
         FROM site_quotes sq
         JOIN orders o ON o.kind = 'booking' AND o.source IS NULL
          AND o.created_at >= sq.created_at AND o.created_at < sq.created_at + interval '24 hours'
          AND coalesce(o.cart->>'packageId', '') = coalesce(sq.package_id, '')
          AND o.cart->>'eventDate' = sq.event_date
          AND o.cart->>'emirate' = sq.emirate
        WHERE sq.day >= $1::date AND sq.visitor_hash IS NOT NULL`),
  ]);

  const s = summary[0] ?? {};
  const sessions = num(s.sessions);

  // Funnel: sessions that reached each step, and sessions whose furthest step it was.
  const order = new Map<string, number>(BOOKING_STEPS.map((st, i) => [st, i]));
  const reached = new Map<string, number>();
  const furthest = new Map<string, number>();
  for (const r of stepRows) {
    const steps: string[] = (r.steps ?? []).filter((x: string) => order.has(x));
    if (!steps.length) continue;
    for (const st of steps) reached.set(st, (reached.get(st) ?? 0) + 1);
    const far = steps.reduce((a, b) => (order.get(b)! > order.get(a)! ? b : a));
    furthest.set(far, (furthest.get(far) ?? 0) + 1);
  }
  const bookingFunnel = BOOKING_STEPS.map((step) => ({
    step,
    sessionsReached: reached.get(step) ?? 0,
    sessionsStoppedHere: furthest.get(step) ?? 0,
    pctOfAllSessions: sessions ? round1(((reached.get(step) ?? 0) * 100) / sessions) : 0,
  }));

  const qt = quoteTotals[0] ?? {};
  const qo = quoteOrders[0] ?? {};
  return {
    days,
    since,
    note: 'Anonymous: hashed random browser id, per-tab session id, no personal data. Booking steps are counted per session; "stoppedHere" = the furthest booking step that session reached.',
    visitors: num(s.visitors),
    sessions,
    pageviews: num(s.pageviews),
    avgSessionSeconds: round1(s.avg_session_seconds),
    pagesPerSession: round1(s.pages_per_session),
    singlePageSessions: num(s.single_page_sessions),
    // Owner, 11 Dec: real visitors = stayed at least REAL_VISIT_SECONDS (bots already skipped).
    realVisitors: num(s.real_visitors),
    realSessions: num(s.real_sessions),
    realVisitSeconds: REAL_VISIT_SECONDS,
    topPages: pages.map((p) => ({
      path: p.path, views: p.views, avgSeconds: Number(p.avg_seconds), exits: p.exits,
      exitRatePct: p.views ? round1((p.exits * 100) / p.views) : 0,
    })),
    topExitPages: exits.map((p) => ({ path: p.path, exits: p.exits, pctOfSessions: sessions ? round1((p.exits * 100) / sessions) : 0 })),
    bookingFunnel,
    devices: devices.map((d) => ({ device: d.device, sessions: d.sessions })),
    referrers: referrers.map((r) => ({ referrer: r.referrer, sessions: r.sessions })),
    quotes: {
      quotesViewed: num(qt.quotes),
      visitorsQuoted: num(qt.visitors),
      avgQuotedTotalFils: num(qt.avg_total_fils),
      quotesWithoutVisitorId: num(qt.quotes_without_visitor_id),
      dedupeWindowMinutes: QUOTE_DEDUPE_MINUTES,
      byPackage: byPackage.map((p) => ({
        package: p.package, quotes: p.quotes, visitors: p.visitors,
        avgTotalFils: num(p.avg_total_fils), minTotalFils: num(p.min_total_fils), maxTotalFils: num(p.max_total_fils),
      })),
      quotedVisitorsWithMatchingCheckoutEstimate: num(qo.started),
      quotedVisitorsWithMatchingPaidOrderEstimate: num(qo.paid),
      matchingMethod: 'Estimate, not a direct link: a website booking order created within 24 h after the visitor\'s quote, with the same package (or none), event date and emirate.',
    },
  };
}
