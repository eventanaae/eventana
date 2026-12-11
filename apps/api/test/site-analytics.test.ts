/**
 * Anonymous website analytics: page views via /api/track, quote logging in
 * /api/quote, and the office-key protected /api/team/site-funnel report.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '../src/db/pool.js';
import { clampSeconds, deviceOf, isBot, referrerHost, visitorHash } from '../src/domain/siteAnalytics.js';
import { cart, uniqueDate } from './helpers.js';

const KEY = 'test-report-key-0123456789abcdef';
const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36';

let a: any;
beforeAll(async () => {
  process.env.MARKETING_REPORT_KEY = KEY;
  const Fastify = (await import('fastify')).default;
  const { publicRoutes } = await import('../src/routes/public.js');
  const { teamStatusRoutes } = await import('../src/routes/teamStatus.js');
  a = Fastify();
  await a.register(publicRoutes);
  await a.register(teamStatusRoutes);
});
afterAll(async () => {
  await a?.close();
  await closePool();
});

const id = () => randomUUID().replace(/-/g, '').slice(0, 20);
const track = (body: unknown, ua = UA_PHONE, contentType = 'application/json') =>
  a.inject({
    method: 'POST', url: '/api/track',
    headers: { 'user-agent': ua, 'content-type': contentType },
    payload: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('helpers', () => {
  it('clamps seconds to 0..3600', () => {
    expect(clampSeconds(-5)).toBe(0);
    expect(clampSeconds('abc')).toBe(0);
    expect(clampSeconds(12.4)).toBe(12);
    expect(clampSeconds(99999)).toBe(3600);
  });
  it('spots bots, devices and referrer hosts', () => {
    expect(isBot('Googlebot/2.1')).toBe(true);
    expect(isBot(undefined)).toBe(true);
    expect(isBot(UA_PHONE)).toBe(false);
    expect(deviceOf(UA_PHONE)).toBe('mobile');
    expect(deviceOf(UA_DESKTOP)).toBe('desktop');
    expect(referrerHost('https://www.Google.com/search?q=party')).toBe('google.com');
    expect(referrerHost('')).toBeNull();
  });
});

describe('POST /api/track page events', () => {
  it('keeps the old visit ping working', async () => {
    const vid = `qa-${id()}`;
    const res = await track({ vid });
    expect(res.statusCode).toBe(204);
    const r = await pool.query(`SELECT hits FROM site_visits WHERE visitor_hash = $1`, [visitorHash(vid)]);
    expect(r.rows[0]?.hits).toBe(1);
  });

  it('stores views, time on page (clamped), exit flag and step; accepts a text/plain beacon', async () => {
    const vid = `qa-${id()}`; const sid = id();
    const p1 = id(); const p2 = id();
    expect((await track({ vid, sid, events: [{ type: 'view', pvid: p1, path: '/app/explore?token=secret', step: 'packages', ref: 'https://www.instagram.com/x' }] })).statusCode).toBe(204);
    expect((await track({ vid, sid, events: [
      { type: 'leave', pvid: p1, seconds: 42 },
      { type: 'view', pvid: p2, path: '/app/checkout', step: 'checkout_3_date' },
    ] })).statusCode).toBe(204);
    // sendBeacon arrives as text/plain
    expect((await track(JSON.stringify({ vid, sid, events: [{ type: 'leave', pvid: p2, seconds: 99999 }] }), UA_PHONE, 'text/plain;charset=UTF-8')).statusCode).toBe(204);

    const r = await pool.query(`SELECT id, path, step, seconds, is_exit, referrer_host, device FROM site_pageviews WHERE session_id = $1 ORDER BY entered_at`, [sid]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ id: p1, path: '/app/explore', step: 'packages', seconds: 42, is_exit: false, referrer_host: 'instagram.com', device: 'mobile' });
    expect(r.rows[1]).toMatchObject({ id: p2, step: 'checkout_3_date', seconds: 3600, is_exit: true });
  });

  it('counts a real visitor only with engaged:true, and never a bot (owner, 11 Dec)', async () => {
    const quick = `qa-${id()}`;
    const real = `qa-${id()}`;
    const bot = `qa-${id()}`;
    expect((await track({ vid: quick })).statusCode).toBe(204);
    expect((await track({ vid: real, engaged: true })).statusCode).toBe(204);
    expect((await track({ vid: bot, engaged: true }, 'facebookexternalhit/1.1')).statusCode).toBe(204);
    const rows = await pool.query(
      `SELECT visitor_hash, engaged FROM site_visits WHERE visitor_hash = ANY($1)`,
      [[visitorHash(quick), visitorHash(real), visitorHash(bot)]],
    );
    const by = new Map(rows.rows.map((r) => [r.visitor_hash, r.engaged]));
    expect(by.get(visitorHash(quick))).toBe(false);
    expect(by.get(visitorHash(real))).toBe(true);
    expect(by.has(visitorHash(bot)!)).toBe(false);
    // A later quick ping the same day never un-counts a real visit.
    await track({ vid: real });
    const again = await pool.query(`SELECT engaged, hits FROM site_visits WHERE visitor_hash = $1`, [visitorHash(real)]);
    expect(again.rows[0]).toEqual({ engaged: true, hits: 2 });
  });

  it('ignores bots and garbage but still answers 204', async () => {
    const sid = id();
    expect((await track({ vid: 'v', sid, events: [{ type: 'view', pvid: id(), path: '/' }] }, 'Googlebot/2.1')).statusCode).toBe(204);
    expect((await track('not json', UA_PHONE, 'text/plain')).statusCode).toBe(204);
    expect((await track({ vid: 'v', sid, events: [{ type: 'view', pvid: 'x', path: '/' }, { type: 'view', pvid: id(), path: '/', step: 'made-up' }] })).statusCode).toBe(204);
    const r = await pool.query(`SELECT step FROM site_pageviews WHERE session_id = $1`, [sid]);
    expect(r.rows).toEqual([{ step: null }]); // bot skipped, bad pvid skipped, unknown step dropped
  });

  it('caps the path length', async () => {
    const sid = id();
    await track({ vid: 'v2', sid, events: [{ type: 'view', pvid: id(), path: `/${'a'.repeat(5000)}` }] });
    const r = await pool.query(`SELECT length(path) n FROM site_pageviews WHERE session_id = $1`, [sid]);
    expect(r.rows[0].n).toBe(200);
  });
});

describe('POST /api/quote logging', () => {
  it('saves one anonymous row per visitor + cart within the dedupe window', async () => {
    const vid = `qa-${id()}`;
    const c = { ...cart({ eventDate: uniqueDate() }), packageId: 'bronze', services: [] };
    let firstTotal = 0;
    for (let i = 0; i < 3; i++) {
      const res = await a.inject({ method: 'POST', url: '/api/quote', payload: { ...c, vid } });
      expect(res.statusCode).toBe(200);
      firstTotal ||= res.json().totalFils;
    }
    const other = await a.inject({ method: 'POST', url: '/api/quote', payload: { ...c, childrenCount: 30, vid } });
    expect(other.statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 200)); // logging is fire-and-forget
    const r = await pool.query(`SELECT package_id, kids, emirate, event_date, total_fils FROM site_quotes WHERE visitor_hash = $1 ORDER BY id`, [visitorHash(vid)]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ package_id: 'bronze', emirate: 'Dubai', event_date: c.eventDate });
    expect(Number(r.rows[0].total_fils)).toBe(firstTotal);
    expect(Number(r.rows[1].total_fils)).toBe(other.json().totalFils);
  });
  it('still returns the quote (and logs it without a visitor) when the visitor id is unusable', async () => {
    const res = await a.inject({ method: 'POST', url: '/api/quote', payload: { ...cart({ eventDate: uniqueDate() }), vid: 'x'.repeat(5000) } });
    expect(res.statusCode).toBe(200);
    expect(res.json().totalFils).toBeGreaterThan(0);
  });
});

describe('GET /api/team/site-funnel', () => {
  it('refuses without the office key', async () => {
    const res = await a.inject({ method: 'GET', url: '/api/team/site-funnel' });
    expect(res.statusCode).toBe(401);
  });
  it('reports sessions, pages, exits, booking funnel, devices, referrers and quotes', async () => {
    const vid = `qa-${id()}`; const sid = id(); const p1 = id(); const p2 = id();
    await track({ vid, sid, events: [{ type: 'view', pvid: p1, path: '/app/package', step: 'package', ref: 'google.com' }] }, UA_DESKTOP);
    await track({ vid, sid, events: [{ type: 'leave', pvid: p1, seconds: 30 }, { type: 'view', pvid: p2, path: '/app/checkout', step: 'checkout_6_review_pay' }] }, UA_DESKTOP);
    await track({ vid, sid, events: [{ type: 'leave', pvid: p2, seconds: 10 }] }, UA_DESKTOP);

    const res = await a.inject({ method: 'GET', url: '/api/team/site-funnel?days=7', headers: { 'x-office-key': KEY } });
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.days).toBe(7);
    expect(b.sessions).toBeGreaterThan(0);
    expect(b.visitors).toBeGreaterThan(0);
    expect(b.avgSessionSeconds).toBeGreaterThan(0);
    expect(b.topPages.find((p: any) => p.path === '/app/checkout')).toMatchObject({ exits: expect.any(Number) });
    expect(b.topExitPages.some((p: any) => p.path === '/app/checkout')).toBe(true);
    const review = b.bookingFunnel.find((s: any) => s.step === 'checkout_6_review_pay');
    expect(review.sessionsReached).toBeGreaterThan(0);
    expect(review.sessionsStoppedHere).toBeGreaterThan(0);
    expect(b.bookingFunnel.map((s: any) => s.step)[0]).toBe('packages');
    expect(b.devices.some((d: any) => d.device === 'desktop')).toBe(true);
    expect(b.referrers.some((r: any) => r.referrer === 'google.com')).toBe(true);
    expect(b.quotes.quotesViewed).toBeGreaterThan(0);
    expect(b.quotes.byPackage.some((p: any) => p.package === 'bronze')).toBe(true);
    expect(typeof b.quotes.quotedVisitorsWithMatchingCheckoutEstimate).toBe('number');
    expect(typeof b.quotes.quotedVisitorsWithMatchingPaidOrderEstimate).toBe('number');
  });
});
