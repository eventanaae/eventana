/**
 * Audit 11 Dec: Sheikha's receipt delete (owner, 10 Dec) cancels the party and deletes the receipt in ONE
 * transaction — a refused delete leaves the party, its order and the receipt as they were.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

vi.mock('../src/integrations/push.js', () => ({ pushToNamed: vi.fn(async () => {}) }));
const fail = { on: false };
vi.mock('../src/domain/finance.js', async (orig) => {
  const real = (await orig()) as typeof import('../src/domain/finance.js');
  return { ...real, deleteReceipt: async (id: number, db?: any) => {
    if (fail.on) throw new Error('forced failure');
    return real.deleteReceipt(id, db);
  } };
});

import { pool, closePool } from '../src/db/pool.js';
import { deleteReceiptByNumber } from '../src/domain/receiptDelete.js';

afterAll(async () => {
  await closePool();
});

async function party(opts: { refundedFils?: number; captured?: boolean } = {}) {
  const tag = randomBytes(4).toString('hex').toUpperCase();
  const cust = `CUST-RD${tag}`, order = `ORD-RD${tag}`, ev = `EV-RD-${tag}`;
  const num = String(900000000 + Math.floor(Math.random() * 99999999));
  await pool.query(`INSERT INTO customers (id, name, phone) VALUES ($1, 'QA Test', '0501234567')`, [cust]);
  await pool.query(`INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote) VALUES ($1,'booking',$2,'paid',350000,'{}'::jsonb,'{}'::jsonb)`, [order, cust]);
  await pool.query(
    `INSERT INTO events (id, order_id, customer_id, celebration_type, event_date, start_time, base_end_time, emirate, address, map_lat, map_lng)
     VALUES ($1,$2,$3,'kids', (now() AT TIME ZONE 'Asia/Dubai')::date + 30, '16:00','20:00','dubai','{}'::jsonb, 25.2, 55.3)`,
    [ev, order, cust]);
  await pool.query(`INSERT INTO finance_receipts (number, customer_name, total_fils, event_id, order_id, refunded_fils) VALUES ($1,'QA Test',350000,$2,$3,$4)`,
    [num, ev, order, opts.refundedFils ?? 0]);
  if (opts.captured) {
    await pool.query(`INSERT INTO payments (id, order_id, provider, status, amount_fils, captured_fils) VALUES ($1,$2,'ziina','captured',350000,350000)`, [`PAY-RD${tag}`, order]);
  }
  return { num, ev, order };
}
const state = async (p: { num: string; ev: string; order: string }) => ({
  cancelled: (await pool.query(`SELECT cancelled_at FROM events WHERE id = $1`, [p.ev])).rows[0]?.cancelled_at != null,
  receipt: (await pool.query(`SELECT 1 FROM finance_receipts WHERE number = $1`, [p.num])).rowCount === 1,
  order: (await pool.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [p.order])).rows[0]?.status,
});

describe('deleteReceiptByNumber', () => {
  it('a manual receipt: deletes it and cancels its party', async () => {
    const p = await party();
    expect(await deleteReceiptByNumber(p.num)).toMatch(/^🗑️/);
    expect(await state(p)).toEqual({ cancelled: true, receipt: false, order: 'cancelled' });
  });
  it('a receipt with a refund is refused and nothing changes', async () => {
    const p = await party({ refundedFils: 10000 });
    expect(await deleteReceiptByNumber(p.num)).toMatch(/refund/);
    expect(await state(p)).toEqual({ cancelled: false, receipt: true, order: 'paid' });
  });
  it('a party with a captured online payment is refused and nothing changes', async () => {
    const p = await party({ captured: true });
    expect(await deleteReceiptByNumber(p.num)).toMatch(/online payment/);
    expect(await state(p)).toEqual({ cancelled: false, receipt: true, order: 'paid' });
  });
  it('a failed delete leaves the party, its order and the receipt as they were', async () => {
    const p = await party();
    fail.on = true;
    try {
      expect(await deleteReceiptByNumber(p.num)).toMatch(/wasn't deleted/);
    } finally {
      fail.on = false;
    }
    expect(await state(p)).toEqual({ cancelled: false, receipt: true, order: 'paid' });
  });
});
