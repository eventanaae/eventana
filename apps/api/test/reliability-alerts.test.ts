/**
 * Audit 7 Dec reliability fixes: job registry, Google invalid_grant pause, Wafeq 403 back-off,
 * Meta ads_read cache and the ads-down alarm. Each owner notice must be queued ONCE.
 */
import { describe, it, expect, afterAll, afterEach, vi } from 'vitest';
import { pool, closePool } from '../src/db/pool.js';
import { config } from '../src/config.js';
import { JOBS, RETIRED_JOBS, ensureTables, jobHealth } from '../src/domain/aiRuns.js';
import { isInvalidGrant, markNeedsReconnect, needsReconnect } from '../src/domain/googleReviews.js';
import { isWafeq403, wafeqShouldSkip, wafeqAfter403, WAFEQ_BACKOFF_MS } from '../src/domain/wafeqPoll.js';
import { isAdsPermissionError, fetchAdInsights } from '../src/integrations/metaAds.js';
import { sweepAdsDown, ADS_DOWN_HEADLINE } from '../src/domain/adsWeekly.js';
import { ensureTable as ensureOwnerTasks } from '../src/domain/ownerTasks.js';

async function digestCount(headline: string): Promise<number> {
  await ensureOwnerTasks();
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_owner_digest (
      id BIGSERIAL PRIMARY KEY, headline TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`);
  const r = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_owner_digest WHERE headline = $1`, [headline]);
  return r.rows[0].n;
}

afterAll(async () => { await closePool(); });

describe('aiRuns job registry', () => {
  it('story post is expected through December; retired jobs are not in the registry', () => {
    const post = JOBS.find((j) => j.key === 'mahra_stories_post');
    expect(post?.until).toBe('2026-12-31');
    for (const k of RETIRED_JOBS) expect(JOBS.some((j) => j.key === k)).toBe(false);
  });

  it('disables left-over rows of retired jobs and expects no slot from them', async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_jobs (
        key TEXT PRIMARY KEY, employee TEXT NOT NULL, title TEXT NOT NULL, schedule JSONB NOT NULL,
        grace_min INT NOT NULL DEFAULT 90, timeout_min INT NOT NULL DEFAULT 120, until DATE,
        enabled BOOLEAN NOT NULL DEFAULT true, escalate BOOLEAN NOT NULL DEFAULT false,
        watch_from TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query(`INSERT INTO ai_jobs (key, employee, title, schedule, watch_from) VALUES
        ('rashid_monthly', 'راشد', 'monthly', '{"type":"daily","times":["11:13"]}', now() - interval '10 days')
        ON CONFLICT (key) DO UPDATE SET enabled = true, schedule = EXCLUDED.schedule, watch_from = EXCLUDED.watch_from`);
    await ensureTables();
    const r = await pool.query<{ enabled: boolean }>(`SELECT enabled FROM ai_jobs WHERE key = 'rashid_monthly'`);
    expect(r.rows[0].enabled).toBe(false);
    const h = (await jobHealth(7)).find((j) => j.key === 'rashid_monthly');
    expect(h?.expected).toBe(0);
  });
});

describe('Google reviews: invalid_grant', () => {
  it('recognises the rejected login', () => {
    expect(isInvalidGrant(new Error('Google token endpoint 400: {"error":"invalid_grant"}'))).toBe(true);
    expect(isInvalidGrant(new Error('GET … → 500'))).toBe(false);
  });

  it('flags the integration and queues ONE owner notice', async () => {
    const headline = 'قوقل للمراجعات يحتاج إعادة ربط';
    await pool.query(`DELETE FROM settings WHERE key = 'google_reviews.needs_reconnect'`);
    const before = await digestCount(headline);
    expect(await needsReconnect()).toBe(false);
    await markNeedsReconnect('invalid_grant');
    await markNeedsReconnect('invalid_grant');
    expect(await needsReconnect()).toBe(true);
    expect(await digestCount(headline)).toBe(before + 1);
    await pool.query(`DELETE FROM settings WHERE key = 'google_reviews.needs_reconnect'`);
  });
});

describe('Wafeq 403 back-off', () => {
  it('backs off after 3 refusals in a row and notifies once', () => {
    const t0 = Date.UTC(2026, 11, 7);
    expect(isWafeq403(new Error('Wafeq /bank-accounts/ → HTTP 403'))).toBe(true);
    expect(isWafeq403(new Error('Wafeq /bank-accounts/ → HTTP 500'))).toBe(false);
    let st = null as ReturnType<typeof wafeqAfter403>['next'] | null;
    const notices: boolean[] = [];
    for (let i = 0; i < 5; i++) {
      expect(wafeqShouldSkip(st, t0 + i)).toBe(i >= 3);
      const r = wafeqAfter403(st, t0 + i);
      st = r.next; notices.push(r.notify);
    }
    expect(notices).toEqual([false, false, true, false, false]);
    // After 12 h it tries again.
    expect(wafeqShouldSkip(st, t0 + 4 + WAFEQ_BACKOFF_MS)).toBe(false);
  });
});

describe('Meta ads_read permission', () => {
  const original = config.meta.adsReadToken;
  afterEach(() => { vi.unstubAllGlobals(); (config.meta as any).adsReadToken = original; });

  it('recognises the permission refusal', () => {
    expect(isAdsPermissionError({ code: 200, message: '(#200) Ad account owner has NOT grant ads_management or ads_read permission' })).toBe(true);
    expect(isAdsPermissionError({ code: 17, message: 'User request limit reached' })).toBe(false);
    expect(isAdsPermissionError(undefined)).toBe(false);
  });

  it('caches the refusal: Meta is asked once, the owner is told once', async () => {
    const headline = 'صلاحية قراءة الإعلانات ناقصة';
    await pool.query(`DELETE FROM settings WHERE key = 'meta_ads.permission_error'`);
    (config.meta as any).adsReadToken = 'test-token';
    const before = await digestCount(headline);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 200, message: '(#200) has NOT grant ads_management or ads_read permission' } }), { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchAdInsights('last_7d')).toBeNull();
    expect(await fetchAdInsights('last_7d')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await digestCount(headline)).toBe(before + 1);
    await pool.query(`DELETE FROM settings WHERE key = 'meta_ads.permission_error'`);
  });
});

describe('ads-down alarm', () => {
  it('one notice per day when no ad chat arrived for 48 h', async () => {
    await pool.query(`DELETE FROM settings WHERE key = 'ads_down.last_alert'`);
    const base = Date.UTC(2031, 0, 10, 8); // far from other tests' rows
    const before = await digestCount(ADS_DOWN_HEADLINE);
    await pool.query(`INSERT INTO whatsapp_leads (phone, source_ad_id, first_message_at, last_message_at)
        VALUES ('971500000901', 'ad-1', to_timestamp($1::double precision / 1000), to_timestamp($1::double precision / 1000))
        ON CONFLICT (phone) DO UPDATE SET source_ad_id = 'ad-1', first_message_at = EXCLUDED.first_message_at`, [base - 72 * 3600_000]);

    expect(await sweepAdsDown(base)).toBe(true);
    expect(await sweepAdsDown(base + 3600_000)).toBe(false); // same Dubai day
    expect(await digestCount(ADS_DOWN_HEADLINE)).toBe(before + 1);
    expect(await sweepAdsDown(base + 24 * 3600_000)).toBe(true); // next day, still down
    expect(await digestCount(ADS_DOWN_HEADLINE)).toBe(before + 2);

    // A fresh ad chat → quiet.
    await pool.query(`INSERT INTO whatsapp_leads (phone, ctwa_clid, first_message_at, last_message_at)
        VALUES ('971500000902', 'clid-1', to_timestamp($1::double precision / 1000), to_timestamp($1::double precision / 1000))
        ON CONFLICT (phone) DO UPDATE SET ctwa_clid = 'clid-1', first_message_at = EXCLUDED.first_message_at`, [base + 47 * 3600_000]);
    expect(await sweepAdsDown(base + 48 * 3600_000)).toBe(false);

    await pool.query(`DELETE FROM whatsapp_leads WHERE phone IN ('971500000901','971500000902')`);
    await pool.query(`DELETE FROM settings WHERE key = 'ads_down.last_alert'`);
  });
});
