/**
 * A manual-order pay link when the map cannot load: the customer continues
 * with "we'll confirm the exact spot" (locationTbd), like the main checkout,
 * instead of the old fallback that stored a Downtown Dubai pin as the event
 * location. Without a pin AND without locationTbd it is still refused.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '../src/db/pool.js';
import { orderViewToken } from '../src/domain/orders.js';

afterAll(async () => {
  await closePool();
});

async function app() {
  const { publicRoutes } = await import('../src/routes/public.js');
  const Fastify = (await import('fastify')).default;
  const a = Fastify();
  await a.register(publicRoutes);
  return a;
}

async function manualOrder() {
  const cust = `CUST-T${randomBytes(4).toString('hex').toUpperCase()}`;
  const order = `ORD-T${randomBytes(4).toString('hex').toUpperCase()}`;
  await pool.query(
    `INSERT INTO customers (id, name, phone, email) VALUES ($1, 'QA Test', $2, $3)`,
    [cust, `+9715${Math.floor(Math.random() * 1e8)}`, `${order.toLowerCase()}@example.com`],
  );
  await pool.query(
    `INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote, source)
     VALUES ($1, 'booking', $2, 'awaiting_payment', 150000, '{"emirate":"Dubai"}'::jsonb, '{}'::jsonb, 'manual')`,
    [order, cust],
  );
  return order;
}

const save = (a: Awaited<ReturnType<typeof app>>, orderId: string, body: Record<string, unknown>) =>
  a.inject({
    method: 'PATCH',
    url: `/api/orders/${orderId}/paylink?t=${encodeURIComponent(orderViewToken(orderId))}`,
    payload: { eventFor: 'QA Test', termsAccepted: true, ...body },
  });

describe('PATCH /api/orders/:id/paylink', () => {
  it('accepts "pin later" with no map pin and records it on the cart', async () => {
    const a = await app();
    const id = await manualOrder();
    const res = await save(a, id, { mapPin: null, locationTbd: true });
    expect(res.statusCode).toBe(200);
    const { rows } = await pool.query(`SELECT cart FROM orders WHERE id = $1`, [id]);
    expect(rows[0].cart.mapPin).toBeNull();
    expect(rows[0].cart.locationTbd).toBe(true);
    expect(rows[0].cart.emirate).toBe('Dubai');
  });

  it('still refuses a missing pin without "pin later"', async () => {
    const a = await app();
    const id = await manualOrder();
    const res = await save(a, id, { mapPin: null });
    expect(res.statusCode).toBe(400);
  });

  it('keeps a real pin and clears "pin later"', async () => {
    const a = await app();
    const id = await manualOrder();
    const res = await save(a, id, { mapPin: { lat: 24.45, lng: 54.38 } });
    expect(res.statusCode).toBe(200);
    const { rows } = await pool.query(`SELECT cart FROM orders WHERE id = $1`, [id]);
    expect(rows[0].cart.mapPin).toEqual({ lat: 24.45, lng: 54.38 });
    expect(rows[0].cart.locationTbd).toBe(false);
  });
});

describe('POST /api/orders/:id/paylink/pay', () => {
  it('does not refuse a "pin later" booking as incomplete', async () => {
    const a = await app();
    const id = await manualOrder();
    await save(a, id, { mapPin: null, locationTbd: true });
    const res = await a.inject({
      method: 'POST',
      url: `/api/orders/${id}/paylink/pay?t=${encodeURIComponent(orderViewToken(id))}`,
    });
    // Past the details check; whatever the (simulated/disabled) card provider
    // answers, it is not the "complete your details" refusal.
    expect(res.json().error).not.toBe('incomplete');
  });

  it('refuses a booking with neither a pin nor "pin later"', async () => {
    const a = await app();
    const id = await manualOrder();
    await pool.query(`UPDATE orders SET cart = cart || '{"eventFor":"QA Test"}'::jsonb WHERE id = $1`, [id]);
    const res = await a.inject({
      method: 'POST',
      url: `/api/orders/${id}/paylink/pay?t=${encodeURIComponent(orderViewToken(id))}`,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('incomplete');
  });
});
