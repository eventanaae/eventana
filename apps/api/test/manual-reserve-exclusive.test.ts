/**
 * A manual receipt for the "Eventana Exclusive Package" (an ad-hoc service package with
 * no package row) must reserve its castle + popcorn + cotton-candy carts, and the
 * back-fill must catch upcoming events that were booked before this worked.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

vi.mock('../src/integrations/push.js', () => ({ pushToNamed: vi.fn(async () => {}) }));

import { pool } from '../src/db/pool.js';
import { loadConfig } from '../src/domain/settings.js';
import { servicePackageAssets, reserveForManualEvent, backfillUpcomingReservations } from '../src/domain/manualReserve.js';

const made: string[] = [];
async function manualEvent(labels: string[], daysAhead: number): Promise<string> {
  const tag = randomBytes(4).toString('hex').toUpperCase();
  const cust = `CUST-MR${tag}`, order = `ORD-MR${tag}`, ev = `EV-MR-${tag}`;
  await pool.query(`INSERT INTO customers (id, name, phone) VALUES ($1, 'QA Test', '0501234567')`, [cust]);
  await pool.query(`INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote) VALUES ($1,'booking',$2,'paid',350000,'{}'::jsonb,'{}'::jsonb)`, [order, cust]);
  await pool.query(
    `INSERT INTO events (id, order_id, customer_id, celebration_type, event_date, start_time, base_end_time, emirate, address, map_lat, map_lng)
     VALUES ($1,$2,$3,'kids', (now() AT TIME ZONE 'Asia/Dubai')::date + $4::int, '16:00','20:00','dubai','{}'::jsonb, 25.2, 55.3)`,
    [ev, order, cust, daysAhead]);
  for (const l of labels) await pool.query(`INSERT INTO event_services (event_id, label, source) VALUES ($1,$2,'booking')`, [ev, l]);
  made.push(ev);
  return ev;
}
const holds = async (ev: string) =>
  (await pool.query<{ asset_code: string }>(`SELECT asset_code FROM inventory_holds WHERE event_id = $1 AND status = 'reserved' ORDER BY asset_code`, [ev])).rows.map((r) => r.asset_code);

afterAll(async () => {
  for (const ev of made) {
    await pool.query(`DELETE FROM notifications WHERE event_id = $1`, [ev]);
    await pool.query(`DELETE FROM inventory_holds WHERE event_id = $1`, [ev]);
  }
});

describe('Eventana Exclusive Package reserves its equipment', () => {
  it('resolves the package items to the castle and the two food carts', async () => {
    const cfg = await loadConfig();
    const a = servicePackageAssets(['eventana exclusive package', 'hats'], cfg);
    expect([...a].some((x) => x.startsWith('castle-'))).toBe(true);
    expect(a.has('popcorn-cart')).toBe(true);
    expect(a.has('cotton-cart')).toBe(true);
    expect(servicePackageAssets(['hats'], cfg).size).toBe(0);
  });

  it('a manual Exclusive receipt reserves one castle + popcorn + cotton candy, once', async () => {
    const ev = await manualEvent(['Eventana Exclusive Package', 'Hats'], 40);
    const r = await reserveForManualEvent(ev);
    expect(r.clashes).toEqual([]);
    const h = await holds(ev);
    expect(h.filter((c) => c.startsWith('castle-'))).toHaveLength(1);
    expect(h).toContain('popcorn-cart');
    expect(h).toContain('cotton-cart');
    expect(h).toHaveLength(3);
    await reserveForManualEvent(ev); // idempotent
    expect(await holds(ev)).toHaveLength(3);
  });

  it('the back-fill reserves upcoming events with none, and is idempotent', async () => {
    const ev = await manualEvent(['Eventana Exclusive Package'], 41);
    const first = await backfillUpcomingReservations();
    expect(first.results.find((x) => x.event === ev)?.reserved).toHaveLength(3);
    expect(await holds(ev)).toHaveLength(3);
    const second = await backfillUpcomingReservations();
    expect(second.results.find((x) => x.event === ev)).toBeUndefined();
    expect(await holds(ev)).toHaveLength(3);
  });
});
