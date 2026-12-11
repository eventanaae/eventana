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
});
