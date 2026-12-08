/** Ops dashboard sweep (8 Dec): Home shop orders, ad cost per booking, DB errors, day-off withdrawal. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { closePool, pool } from '../src/db/pool.js';
import { issueStaffSession } from '../src/domain/staffAuth.js';
import { buildServer } from '../src/server.js';
import { ensureCustomer } from './helpers.js';

let app: FastifyInstance;
const tok: Record<string, string> = {};
const SENT = 'QA-SHOP-SENT';
const OPEN = 'QA-SHOP-OPEN';

beforeAll(async () => {
  app = await buildServer();
  for (const [id, lvl] of [['qa-sweep-own', 'owner'], ['qa-sweep-mgr', 'manager'], ['qa-sweep-emp', 'employee']]) {
    await pool.query(
      `INSERT INTO team_members (id, name, role, access_level, active) VALUES ($1,$2,$3,$3,true)
       ON CONFLICT (id) DO UPDATE SET access_level = EXCLUDED.access_level, active = true`,
      [id, `QA ${lvl}`, lvl],
    );
    tok[lvl] = issueStaffSession(id);
  }
  const cust = await ensureCustomer('CUST-QA-SWEEP');
  for (const id of [SENT, OPEN]) {
    await pool.query(
      `INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote)
       VALUES ($1,'shop',$2,'paid',10000,$3,'{}') ON CONFLICT (id) DO NOTHING`,
      [id, cust, JSON.stringify({ items: [], readyBy: '2026-01-02' })],
    );
  }
  await pool.query(
    `INSERT INTO shop_designs (order_id, image_url, status, sent_at) VALUES ($1,'https://example.com/x.png','sent', now())
     ON CONFLICT (order_id) DO UPDATE SET status = 'sent'`,
    [SENT],
  );
});

afterAll(async () => {
  await app.close();
  await closePool();
});

const get = (url: string, role: string) => app.inject({ method: 'GET', url, headers: { 'x-staff-token': tok[role] } });

describe('GET /api/admin/today — shop orders', () => {
  it('lists only shop orders still to do (design not sent) for the office', async () => {
    const ids = (await get('/api/admin/today', 'owner')).json().shopOrders.map((o: any) => o.id);
    expect(ids).toContain(OPEN);
    expect(ids).not.toContain(SENT);
  });
  it('does not list shop orders on the crew Home (they cannot open them)', async () => {
    const res = await get('/api/admin/today', 'employee');
    expect(res.statusCode).toBe(200);
    expect(res.json().shopOrders).toEqual([]);
  });
});

describe('GET /api/admin/ad-performance', () => {
  it('shows no cost per booking when no ad spend is recorded (not AED 0)', async () => {
    // A booking made in the month, but no advertising expense recorded.
    await pool.query(
      `INSERT INTO finance_receipts (number, customer_name, date, booked_on, total_fils)
       VALUES ('QA-SWEEP-R1','QA Test','2031-04-10','2031-03-05',50000) ON CONFLICT (number) DO NOTHING`,
    );
    const res = await get('/api/admin/ad-performance?month=2031-03', 'owner');
    expect(res.statusCode).toBe(200);
    const j = res.json();
    expect(j.adSpendFils).toBe(0);
    expect(j.bookings).toBeGreaterThan(0);
    expect(j.costPerBookingFils).toBeNull();
    expect(j.costPerBookingDisplay).toBeNull();
  });
});

describe('database errors never reach the client raw', () => {
  it('a non-numeric id is a 400, not a 500 with the driver message', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/leave/not-a-number/cancel', headers: { 'x-staff-token': tok.employee }, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toMatch(/bigint|syntax/i);
  });
  it('/api/admin/marsha-kpis works on a fresh database (ai_contact_kind is in the schema)', async () => {
    const res = await get('/api/admin/marsha-kpis', 'owner');
    expect(res.statusCode).toBe(200);
  });
  it('handler messages for 4xx are unchanged', async () => {
    const res = await get('/api/admin/ceo', 'manager');
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe('Owner only.');
  });
});

describe('GET /api/admin/inventory', () => {
  it('counts reservations still ahead, not every past party', async () => {
    const { rows } = await pool.query(`SELECT code FROM inventory_assets ORDER BY code LIMIT 1`);
    const code = rows[0].code as string;
    const before = (await get('/api/admin/inventory', 'manager')).json().find((a: any) => a.code === code).reserved;
    await pool.query(
      `INSERT INTO inventory_holds (asset_code, order_id, starts_at, ends_at, status)
       VALUES ($1, $2, now() - interval '30 days', now() - interval '29 days', 'reserved')`,
      [code, SENT],
    );
    const after = (await get('/api/admin/inventory', 'manager')).json().find((a: any) => a.code === code).reserved;
    expect(after).toBe(before);
  });
});

describe('DELETE /api/admin/days-off/:id', () => {
  async function dayOff(status: string) {
    const { rows } = await pool.query(
      `INSERT INTO staff_days_off (member_id, start_date, end_date, status) VALUES ('qa-sweep-emp','2031-05-01','2031-05-02',$1) RETURNING id`,
      [status],
    );
    return Number(rows[0].id);
  }
  const del = (id: number | string, role: string) => app.inject({ method: 'DELETE', url: `/api/admin/days-off/${id}`, headers: { 'x-staff-token': tok[role] } });
  const exists = async (id: number) => (await pool.query(`SELECT 1 FROM staff_days_off WHERE id = $1`, [id])).rowCount === 1;

  it('lets a member withdraw their own pending request', async () => {
    const id = await dayOff('requested');
    expect((await del(id, 'employee')).statusCode).toBe(200);
    expect(await exists(id)).toBe(false);
  });
  it('does not let a member delete a day off a manager already approved', async () => {
    const id = await dayOff('approved');
    expect((await del(id, 'employee')).statusCode).toBe(403);
    expect(await exists(id)).toBe(true);
  });
  it('a manager can still remove it', async () => {
    const id = await dayOff('approved');
    expect((await del(id, 'manager')).statusCode).toBe(200);
    expect(await exists(id)).toBe(false);
  });
  it('a non-numeric id is refused cleanly', async () => {
    expect((await del('abc', 'employee')).statusCode).toBe(400);
  });
});
