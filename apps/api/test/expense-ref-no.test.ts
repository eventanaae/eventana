/** Owner, 11 Dec: the expense's invoice number (ref_no) is shown in Ops and can be set, corrected, cleared and searched. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { closePool, pool } from '../src/db/pool.js';
import { issueStaffSession } from '../src/domain/staffAuth.js';
import { buildServer } from '../src/server.js';

let app: FastifyInstance;
let tok = '';
beforeAll(async () => {
  app = await buildServer();
  await pool.query(`INSERT INTO team_members (id, name, role, access_level, active) VALUES ('qa-refno-mgr','QA refno','manager','manager',true)
    ON CONFLICT (id) DO UPDATE SET access_level = 'manager', active = true`);
  tok = issueStaffSession('qa-refno-mgr');
});
afterAll(async () => { await app.close(); await closePool(); });

const call = (method: 'POST' | 'PATCH' | 'GET', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { 'x-staff-token': tok }, payload: payload as any });

describe('expense invoice number (ref_no)', () => {
  it('is saved on create, corrected and cleared on edit, and found by search', async () => {
    const k = randomBytes(4).toString('hex');
    const c = await call('POST', '/api/admin/expenses', { category: 'Shipping and Delivery', description: 'trip', amountFils: 1234, vendor: `QA Vendor ${k}`, spentOn: '2001-06-07', refNo: ` INV-${k} ` });
    expect(c.statusCode).toBe(201);
    expect(c.json().ref_no).toBe(`INV-${k}`);
    const id = c.json().id;
    const found = await call('GET', `/api/admin/expenses?search=${encodeURIComponent(`INV-${k}`)}`);
    expect(found.json().expenses.map((r: any) => String(r.id))).toContain(String(id));
    const u = await call('PATCH', `/api/admin/expenses/${id}`, { refNo: `B-${k}` });
    expect(u.json().ref_no).toBe(`B-${k}`);
    const keep = await call('PATCH', `/api/admin/expenses/${id}`, { description: 'trip 2' });
    expect(keep.json().ref_no).toBe(`B-${k}`); // absent = unchanged
    const cl = await call('PATCH', `/api/admin/expenses/${id}`, { refNo: '' });
    expect(cl.json().ref_no).toBeNull();
  });

  it('review 3 (47, 56): the party / project can be set, checked and searched; a category fix updates the supplier default', async () => {
    const k = randomBytes(4).toString('hex');
    const ev = (await pool.query<{ id: string }>(`SELECT id FROM events ORDER BY id DESC LIMIT 1`)).rows[0]?.id;
    await pool.query(`INSERT INTO suppliers (name, default_category, created_by) VALUES ($1, 'Supplies/Purchase', 'Sheikha')`, [`Craft ${k}`]);
    const c = await call('POST', '/api/admin/expenses', { category: 'Supplies/Purchase', description: 'glue', amountFils: 4321, vendor: `Craft ${k}`, spentOn: '2001-06-07',
      lineItems: [{ name: 'glue', qty: 1, unitFils: 4321 }] });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    expect((await call('PATCH', `/api/admin/expenses/${id}`, { eventId: 'EV-1999-99999' })).statusCode).toBe(400);
    const u = await call('PATCH', `/api/admin/expenses/${id}`, { project: `Dubai TV ${k}`, ...(ev ? { eventId: ev } : {}) });
    expect(u.json().project).toBe(`Dubai TV ${k}`);
    if (ev) expect(u.json().event_id).toBe(ev);
    const found = await call('GET', `/api/admin/expenses?search=${encodeURIComponent(`Dubai TV ${k}`)}`);
    expect(found.json().expenses.map((r: any) => String(r.id))).toContain(String(id));
    expect((await call('PATCH', `/api/admin/expenses/${id}`, { eventId: '', project: '' })).json().project).toBeNull();
    await call('PATCH', `/api/admin/expenses/${id}`, { category: 'Stationery and Printing' });
    expect((await pool.query(`SELECT default_category FROM suppliers WHERE name = $1`, [`Craft ${k}`])).rows[0].default_category).toBe('Stationery and Printing');
  });
});
