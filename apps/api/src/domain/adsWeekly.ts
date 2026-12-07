/**
 * Owner task 11 (Hamdan): the weekly table «إعلان ← محادثة ← حجز ← درهم».
 * Per ad, last 7 days: spend + conversations (Meta), chats that reached us from that ad,
 * bookings from those chats and their dirhams. Plus the week's totals, including bookings
 * whose chat has no ad info (ad tracking only started on 28 Nov).
 */
import { pool } from '../db/pool.js';

export type AdRow = { ad: string; spendAed: number | null; metaChats: number | null; ourChats: number; bookings: number; aed: number; perBooking: number | null };

export async function adsWeekly(days = 7): Promise<{ rows: AdRow[]; totals: { spendAed: number | null; chats: number; chatsFromAds: number; bookings: number; aed: number }; metaConnected: boolean }> {
  const { fetchAdInsights } = await import('../integrations/metaAds.js');
  const meta = await fetchAdInsights(days <= 7 ? 'last_7d' : 'last_30d').catch(() => null);
  const leads = await pool.query<{ ad: string | null; headline: string | null; chats: number; bookings: number; aed: number }>(
    `SELECT l.source_ad_id AS ad, max(l.source_headline) AS headline, count(*)::int AS chats,
            count(o.id)::int AS bookings, COALESCE(sum(o.total_fils),0)::bigint / 100 AS aed
       FROM whatsapp_leads l
       LEFT JOIN orders o ON o.id = l.order_id AND o.status IN ('paid','partially_refunded')
      WHERE l.first_message_at > now() - ($1 || ' days')::interval
      GROUP BY l.source_ad_id`, [String(days)]);
  const byAd = new Map(leads.rows.filter((r) => r.ad).map((r) => [String(r.ad), r]));
  const rows: AdRow[] = [];
  for (const m of meta ?? []) {
    const ours = m.adId ? byAd.get(m.adId) : undefined;
    if (m.adId) byAd.delete(m.adId);
    rows.push({ ad: m.ad, spendAed: m.spendAed, metaChats: m.conversations, ourChats: ours?.chats ?? 0, bookings: ours?.bookings ?? 0, aed: Number(ours?.aed ?? 0), perBooking: ours?.bookings ? Math.round(m.spendAed / ours.bookings) : null });
  }
  for (const [id, r] of byAd) rows.push({ ad: r.headline || `ad ${id}`, spendAed: null, metaChats: null, ourChats: r.chats, bookings: r.bookings, aed: Number(r.aed), perBooking: null });
  const all = leads.rows.reduce((a, r) => ({ chats: a.chats + r.chats, fromAds: a.fromAds + (r.ad ? r.chats : 0) }), { chats: 0, fromAds: 0 });
  const wk = await pool.query<{ n: number; aed: number }>(
    `SELECT count(*)::int n, COALESCE(sum(total_fils),0)::bigint / 100 aed FROM finance_receipts WHERE created_at > now() - ($1 || ' days')::interval AND COALESCE(source,'') <> 'quickbooks'`, [String(days)]);
  const spend = meta ? meta.reduce((s, m) => s + m.spendAed, 0) : null;
  return { rows, totals: { spendAed: spend, chats: all.chats, chatsFromAds: all.fromAds, bookings: wk.rows[0]?.n ?? 0, aed: Number(wk.rows[0]?.aed ?? 0) }, metaConnected: Boolean(meta) };
}

/** The table as an Arabic message for the owner's update / meeting. */
export async function adsWeeklyText(): Promise<string> {
  const w = await adsWeekly(7);
  const n = (x: number | null) => (x == null ? '؟' : x.toLocaleString('en-US'));
  const lines = w.rows.slice(0, 10).map((r) =>
    `• ${r.ad}: صرف ${n(r.spendAed)} درهم ← ${r.metaChats ?? r.ourChats} محادثة ← ${r.bookings} حجز ← ${n(r.aed)} درهم${r.perBooking ? ` (الحجز بـ ${n(r.perBooking)})` : ''}`);
  return [
    '📣 جدول الإعلانات (آخر ٧ أيام)',
    '',
    lines.length ? lines.join('\n') : '• ما في بيانات إعلانات هالأسبوع.',
    '',
    `💰 المجموع: صرف ${n(w.totals.spendAed)} درهم · ${w.totals.chats} محادثة (${w.totals.chatsFromAds} منها من إعلان) · ${w.totals.bookings} حجز · ${n(w.totals.aed)} درهم`,
    w.metaConnected ? '' : '⚠️ أرقام الصرف من ميتا مب واصلة للنظام للحين.',
  ].filter((x, i, a) => !(x === '' && i === a.length - 1)).join('\n');
}

/** Every Monday 09:00 Dubai: the table goes into Sheem's update (meeting digest), once. */
export async function sweepAdsWeekly(): Promise<void> {
  const now = new Date(Date.now() + 4 * 3600 * 1000);
  if (now.getUTCDay() !== 1 || now.getUTCHours() !== 9) return;
  const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`ads_weekly_${now.toISOString().slice(0, 10)}`]);
  if (!once.rowCount) return;
  const { queueOwnerDigest } = await import('./ownerTasks.js');
  await queueOwnerDigest('جدول الإعلانات الأسبوعي (حمدان)', await adsWeeklyText());
}

/**
 * Ads-down alarm (audit 7 Dec: ads were dark from 1 Dec for 6 days and nothing in the system said so).
 * When no NEW chat that came from an ad (whatsapp_leads with source_ad_id or ctwa_clid) has arrived in
 * the last 48 hours, the owner gets ONE digest line a day. Silent until ad tracking has seen at least
 * one ad chat ever (a fresh database, or before tracking started, never alarms).
 * The last alert's Dubai date is kept in `settings` (ads_down.last_alert).
 */
export const ADS_DOWN_HOURS = 48;
export const ADS_DOWN_HEADLINE = 'الإعلانات واقفة: ما وصلت محادثات من الإعلانات من ٤٨ ساعة';

export async function sweepAdsDown(nowMs = Date.now()): Promise<boolean> {
  const r = await pool.query<{ ever: boolean; recent: boolean; last_at: string | null }>(
    `SELECT EXISTS (SELECT 1 FROM whatsapp_leads WHERE source_ad_id IS NOT NULL OR ctwa_clid IS NOT NULL) AS ever,
            EXISTS (SELECT 1 FROM whatsapp_leads WHERE (source_ad_id IS NOT NULL OR ctwa_clid IS NOT NULL)
                     AND first_message_at > to_timestamp($1::double precision / 1000) - make_interval(hours => $2)) AS recent,
            (SELECT to_char(max(first_message_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') FROM whatsapp_leads
              WHERE source_ad_id IS NOT NULL OR ctwa_clid IS NOT NULL) AS last_at`,
    [nowMs, ADS_DOWN_HOURS]);
  const row = r.rows[0];
  if (!row?.ever || row.recent) return false;
  const today = new Date(nowMs + 4 * 3600 * 1000).toISOString().slice(0, 10); // Dubai date
  // Claim today's alert atomically: inserted, or updated from an older date → alert; same date → already sent.
  const claim = await pool.query(
    `INSERT INTO settings (key, value, updated_by) VALUES ('ads_down.last_alert', to_jsonb($1::text), 'ads-down')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
       WHERE settings.value IS DISTINCT FROM EXCLUDED.value
     RETURNING key`, [today]);
  if (!claim.rowCount) return false;
  const { queueOwnerDigest } = await import('./ownerTasks.js');
  await queueOwnerDigest(ADS_DOWN_HEADLINE,
    `آخر محادثة يت من إعلان كانت ${row.last_at ?? '؟'} (بتوقيت دبي). يمكن الإعلان وقف (الميزانية خلصت أو تاريخ النهاية مر) أو انرفض. نحتاج نشيك على مدير الإعلانات في ميتا.`);
  return true;
}
