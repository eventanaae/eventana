/** Owner, 12 Dec: "Our van" is a third delivery vehicle; paid AED 250 per driver per day in total. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { closePool, pool } from '../src/db/pool.js';
import { issueStaffSession } from '../src/domain/staffAuth.js';
import { buildServer } from '../src/server.js';
import { buildStaffPayReport, deliveryPriceFils, DELIVERY_VEHICLES } from '../src/domain/staffPayReport.js';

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
  it('has no per-trip price (paid per day), and existing truck prices are unchanged', () => {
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

  it('pays a van driver AED 250 per day in total, however many trips', async () => {
    // Last month, so every date is in the past (the report only counts done trips).
    const now = new Date();
    const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const tag = Math.random().toString(36).slice(2, 7);
    const A = `QA Van A ${tag}`, B = `QA Van B ${tag}`;
    const add = async (name: string, day: string, emirate: string, price?: number) => {
      const r = await app.inject({ method: 'POST', url: '/api/admin/deliveries', headers: { 'x-staff-token': tok },
        payload: { date: `${m}-${day}`, driverName: name, emirate, truck: 'van', priceFils: price } });
      ids.push(Number(r.json().id));
    };
    // A: 3 trips on day 03 (different emirates) + 1 trip on day 04; B: 1 trip on day 03.
    await add(A, '03', 'Dubai'); await add(A, '03', 'Sharjah'); await add(A, '03', 'Abu Dhabi');
    await add(A, '04', 'Dubai');
    await add(B, '03', 'Dubai');

    const rep = await buildStaffPayReport(`${m}-01`);
    const payout = (n: string) => rep.driverPayouts.find((p) => p.name === n)!;
    expect(payout(A).suggestedFils).toBe(50000); // 2 days × 250
    expect(payout(B).suggestedFils).toBe(25000);

    const day3 = rep.drivers.filter((d) => d.name === A && d.date === `${m}-03`);
    expect(day3).toHaveLength(3);
    expect(day3.reduce((s, d) => s + (d.priceFils ?? 0), 0)).toBe(25000);
    expect(day3.filter((d) => d.priceFils === 25000)).toHaveLength(1);
    expect(day3.filter((d) => /included/.test(d.priceDisplay))).toHaveLength(2);

    // Same driver, same day, 3 trips only → 250 (C has one day).
    const C = `QA Van C ${tag}`;
    await add(C, '05', 'Dubai'); await add(C, '05', 'Ajman'); await add(C, '05', 'Fujairah');
    const rep2 = await buildStaffPayReport(`${m}-01`);
    expect(rep2.driverPayouts.find((p) => p.name === C)!.suggestedFils).toBe(25000);

    // A manual price on a van trip still overrides that trip.
    const D = `QA Van D ${tag}`;
    await add(D, '06', 'Dubai', 30000);
    const rep3 = await buildStaffPayReport(`${m}-01`);
    const dRow = rep3.drivers.find((d) => d.name === D)!;
    expect(dRow.priceFils).toBe(30000);
    expect(rep3.driverPayouts.find((p) => p.name === D)!.suggestedFils).toBe(30000);
  });
});
