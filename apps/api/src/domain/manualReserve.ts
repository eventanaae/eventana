/**
 * Owner task 8 (28 Nov): a manual receipt (Ops wizard or Sheikha) made the party but
 * never reserved its equipment, so the same bouncy castle could be booked twice.
 * After the event is created, reserve every asset its package and add-ons need, with
 * the same window + lock-then-count rule as web checkout. Never blocks the receipt:
 * a clash is reserved for nobody and Marsha is told straight away.
 */
import { pool, withTransaction } from '../db/pool.js';
import { eventWindow, type AssetRow } from './inventory.js';
import { loadConfig } from './settings.js';

const norm = (s: string) => String(s ?? '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

export async function reserveForManualEvent(eventId: string): Promise<{ reserved: string[]; clashes: string[] }> {
  const ev = await pool.query<{ order_id: string; date: string; start_time: string | null; base_end_time: string | null; package_id: string | null; date_tbd: boolean }>(
    `SELECT order_id, to_char(event_date,'YYYY-MM-DD') AS date, start_time, base_end_time, package_id, COALESCE(date_tbd,false) AS date_tbd FROM events WHERE id = $1`, [eventId]);
  const e = ev.rows[0];
  if (!e || !e.order_id || !e.date || e.date_tbd) return { reserved: [], clashes: [] };
  const already = await pool.query(`SELECT 1 FROM inventory_holds WHERE event_id = $1 AND status IN ('held','reserved') LIMIT 1`, [eventId]);
  if (already.rowCount) return { reserved: [], clashes: [] };

  const cfg = await loadConfig();
  const labels = (await pool.query<{ label: string }>(`SELECT label FROM event_services WHERE event_id = $1`, [eventId])).rows.map((r) => norm(r.label));
  const need = new Set<string>();
  const pkg = e.package_id ? cfg.packages.get(e.package_id) : null;
  if (pkg) for (const it of pkg.items) for (const a of it.assets) need.add(a);
  for (const svc of cfg.services.values()) {
    const n = norm(svc.name);
    if (n && labels.some((l) => l === n || l.includes(n))) for (const a of svc.requiresAssets) need.add(a);
  }
  // A package line on the receipt (no package_id on the event): match by name too.
  if (!pkg) for (const p of cfg.packages.values()) { const n = norm(p.name); if (n && labels.some((l) => l.includes(n))) for (const it of p.items) for (const a of it.assets) need.add(a); }
  if (!need.size) return { reserved: [], clashes: [] };

  const startTime = e.start_time ?? '17:00';
  const [eh = '21', em = '0'] = String(e.base_end_time ?? '21:00').split(':');
  let endHour = Number(eh) + Number(em) / 60;
  const [sh = '17'] = startTime.split(':');
  if (endHour <= Number(sh)) endHour += 24;

  const reserved: string[] = [], clashes: string[] = [];
  await withTransaction(async (db) => {
    const wantCastle = [...need].some((a) => a.startsWith('castle-'));
    const codes = [...need].filter((a) => !a.startsWith('castle-'));
    const castles = wantCastle ? (await db.query<AssetRow>(`SELECT * FROM inventory_assets WHERE code LIKE 'castle-%' ORDER BY code FOR UPDATE`)).rows : [];
    const assets = codes.length ? (await db.query<AssetRow>(`SELECT * FROM inventory_assets WHERE code = ANY($1) ORDER BY code FOR UPDATE`, [codes])).rows : [];
    const free = async (a: AssetRow) => {
      if (a.status !== 'available') return null;
      const w = eventWindow(e.date, startTime, endHour, a.buffer_before_minutes, a.buffer_after_minutes);
      const u = await db.query<{ used: number }>(
        `SELECT count(*)::int AS used FROM inventory_holds WHERE asset_code = $1 AND status IN ('held','reserved')
            AND (expires_at IS NULL OR expires_at > now()) AND starts_at < $3 AND ends_at > $2`, [a.code, w.startsAt, w.endsAt]);
      return (u.rows[0]?.used ?? 0) < a.units ? w : null;
    };
    const take = async (a: AssetRow, w: { startsAt: Date; endsAt: Date }) => {
      await db.query(`INSERT INTO inventory_holds (asset_code, order_id, event_id, starts_at, ends_at, expires_at, status) VALUES ($1,$2,$3,$4,$5,NULL,'reserved')`,
        [a.code, e.order_id, eventId, w.startsAt, w.endsAt]);
      reserved.push(a.variant ? `${a.name} (${a.variant})` : a.name);
    };
    for (const a of assets) { const w = await free(a); if (w) await take(a, w); else clashes.push(a.name); }
    if (wantCastle) {
      // Prefer the colour written on the receipt, else any free castle.
      const pref = castles.filter((c) => c.variant && labels.some((l) => l.includes(norm(c.variant!))));
      let done = false;
      for (const c of [...pref, ...castles.filter((x) => !pref.includes(x))]) { const w = await free(c); if (w) { await take(c, w); done = true; break; } }
      if (!done) clashes.push('Bouncy Castle (all colours taken)');
    }
  });
  if (clashes.length) {
    await pool.query(`INSERT INTO notifications (event_id, channel, template, scheduled_for, payload) VALUES ($1,'ops_alert','asset_double_booked', now(), $2)`,
      [eventId, JSON.stringify({ eventId, assets: clashes })]).catch(() => {});
    const { pushToNamed } = await import('../integrations/push.js');
    await pushToNamed('Marsha', '⚠️ Equipment already booked', `${eventId} on ${e.date}: ${clashes.join(', ')} is already booked at that time. Please sort it out (another unit, or change the time).`, { eventId }).catch(() => {});
  }
  if (reserved.length || clashes.length) console.log(`[manual-reserve] ${eventId}: reserved ${reserved.length}, clashes ${clashes.length}`);
  return { reserved, clashes };
}
