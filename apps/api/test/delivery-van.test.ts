/** Owner, 12 Dec: "Our van" is a third delivery vehicle; no owner price yet → manual price. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { closePool, pool } from '../src/db/pool.js';
import { issueStaffSession } from '../src/domain/staffAuth.js';
import { buildServer } from '../src/server.js';
import { deliveryPriceFils, DELIVERY_VEHICLES } from '../src/domain/staffPayReport.js';

let app: FastifyInstance;
let tok = '';
const ids: number[] = [];

beforeAll(async () => {
  app = await buildServer();
  await pool.query(
    `INSERT INTO team_members (id, name, role, access_level, active) VALUES ('qa-van-own','QA van owner','owner','owner',true)
     ON CONFLICT (id) DO UPDATE SET access_level = 'owner', active = true`,
  );
  tok = issueStaffSession('qa-van-own');
});

afterAll(async () => {
  if (ids.length) await pool.query(`DELETE FROM deliveries WHERE id = ANY($1::int[])`, [ids]);
  await app.close();
  await closePool();
});

describe('our van delivery option', () => {
  it('has no standard price yet, and existing truck prices are unchanged', () => {
    expect(DELIVERY_VEHICLES).toContain('van');
    expect(deliveryPriceFils('van', 'Dubai')).toBeNull();
    expect(deliveryPriceFils('small', 'Dubai')).toBe(25000);
    expect(deliveryPriceFils('big', 'Dubai')).toBe(45000);
  });

  it('the API stores van on a manual delivery and on edit', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/deliveries', headers: { 'x-staff-token': tok },
      payload: { date: '2026-12-12', driverName: 'QA Van Driver', emirate: 'Dubai', truck: 'van' } });
    expect(res.statusCode).toBe(200);
    const id = Number(res.json().id);
    ids.push(id);
    let row = (await pool.query(`SELECT truck, price_fils FROM deliveries WHERE id = $1`, [id])).rows[0];
    expect(row.truck).toBe('van');
    expect(row.price_fils).toBeNull();

    await app.inject({ method: 'PATCH', url: `/api/admin/deliveries/${id}`, headers: { 'x-staff-token': tok }, payload: { truck: 'small' } });
    await app.inject({ method: 'PATCH', url: `/api/admin/deliveries/${id}`, headers: { 'x-staff-token': tok }, payload: { truck: 'van' } });
    row = (await pool.query(`SELECT truck FROM deliveries WHERE id = $1`, [id])).rows[0];
    expect(row.truck).toBe('van');

    // an unknown value is still ignored
    await app.inject({ method: 'PATCH', url: `/api/admin/deliveries/${id}`, headers: { 'x-staff-token': tok }, payload: { truck: 'bus' } });
    row = (await pool.query(`SELECT truck FROM deliveries WHERE id = $1`, [id])).rows[0];
    expect(row.truck).toBe('van');
  });
});
