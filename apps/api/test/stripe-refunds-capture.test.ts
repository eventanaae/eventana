/**
 * Refunds made outside the app (Stripe charge.refunded), repeated partial refunds,
 * BNPL capture → captured, and the status-poll re-verify cache.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderConfig } from '../src/config.js';
import { pool, withTransaction } from '../src/db/pool.js';
import { StripeProvider, stripeStatusWithRefunds } from '../src/payments/stripe.js';
import { applyPaymentStatus } from '../src/domain/orders.js';
import { claimOrderReverify, ORDER_REVERIFY_TTL_MS } from '../src/routes/public.js';
import { checkout, deliverWebhook, orderRow, paymentIdOf, sim } from './helpers.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const stripeCfg = { name: 'stripe', mode: 'test', publicKey: null, secretKey: 'sk_test_x', merchantCode: null, webhookSecret: 'whsec_x', baseUrl: 'https://stripe.invalid', missing: [] } as unknown as ProviderConfig;

describe('Stripe adapter: refunds', () => {
  const stripe = new StripeProvider(stripeCfg);

  it('maps a captured session with refunds to partially_refunded / refunded', () => {
    expect(stripeStatusWithRefunds('captured', 100_000, 0)).toBe('captured');
    expect(stripeStatusWithRefunds('captured', 100_000, 25_000)).toBe('partially_refunded');
    expect(stripeStatusWithRefunds('captured', 100_000, 100_000)).toBe('refunded');
    expect(stripeStatusWithRefunds('processing', 100_000, 100_000)).toBe('processing');
  });

  it('retrievePayment reports the refund and keeps the collected amount', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      id: 'cs_1', status: 'complete', payment_status: 'paid', amount_total: 100_000,
      payment_intent: { id: 'pi_1', latest_charge: { amount_refunded: 40_000 } },
    }), { status: 200 })));
    const r = await stripe.retrievePayment('cs_1');
    expect(r).toMatchObject({ status: 'partially_refunded', refundedFils: 40_000, capturedFils: 100_000, amountFils: 100_000 });
  });

  it('parses charge.refunded with the refunded total in the status key', () => {
    const p1 = stripe.parseWebhook({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', amount: 100_000, amount_refunded: 20_000 } } });
    const p2 = stripe.parseWebhook({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', amount: 100_000, amount_refunded: 40_000 } } });
    expect(p1).toMatchObject({ providerPaymentId: 'pi_1', refKind: 'stripe_payment_intent', status: 'partially_refunded' });
    expect(p1!.providerStatus).not.toBe(p2!.providerStatus); // a second partial refund is not a duplicate delivery
    expect(stripe.parseWebhook({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', amount: 100_000, amount_refunded: 100_000 } } })!.status).toBe('refunded');
    expect(stripe.parseWebhook({ type: 'charge.succeeded', data: { object: { payment_intent: 'pi_1' } } })).toBeNull();
  });
});

async function paidStripeOrder() {
  await pool.query(`DELETE FROM refunds WHERE created_at < $1`, [T0]); // stale rows from an earlier run
  const result = await checkout({ packageId: 'golden', services: [] }, { provider: 'stripe' });
  const pid = paymentIdOf(result);
  sim('stripe').advance(pid, 'success');
  expect((await deliverWebhook('stripe', pid)).outcome).toBe('accepted');
  const { rows } = await pool.query(`SELECT * FROM payments WHERE provider_payment_id = $1`, [pid]);
  return { orderId: result.orderId, pid, payment: rows[0] };
}
const receiptRefunded = async (orderId: string) => String((await pool.query(
  `SELECT COALESCE(SUM(refunded_fils),0)::text AS r FROM finance_receipts
    WHERE order_id = $1 OR event_id IN (SELECT id FROM events WHERE order_id = $1)`, [orderId])).rows[0].r);
// Only rows written during this run (order ids can repeat if a stale refunds row outlives a rebuild).
const T0 = new Date();
const ledger = async (orderId: string) => (await pool.query<{ n: number; s: string }>(
  `SELECT count(*)::int AS n, COALESCE(SUM(amount_fils),0)::text AS s FROM refunds WHERE order_id = $1 AND created_at >= $2`, [orderId, T0])).rows[0];

describe('refund made outside the app, via the webhook', () => {
  it('charge.refunded → partially_refunded, then a second partial refund, then refunded; ledger stays consistent', async () => {
    const { orderId, pid, payment } = await paidStripeOrder();
    const amount = Number(payment.amount_fils);
    // As a real paid Stripe session leaves it: collected in full, intent on the raw session.
    await pool.query(`UPDATE payments SET captured_fils = amount_fils, raw = jsonb_set(COALESCE(raw,'{}'::jsonb), '{payment_intent}', $2::jsonb) WHERE id = $1`,
      [payment.id, JSON.stringify({ id: `pi_${pid}` })]);
    const capturedBefore = amount;
    const receiptBase = Number(await receiptRefunded(orderId));
    const s = sim('stripe');
    let refunded = 0;
    vi.spyOn(s, 'parseWebhook').mockImplementation((body: any) => ({
      providerPaymentId: body.data.object.payment_intent, providerStatus: `charge.refunded/${body.data.object.amount_refunded}`,
      status: body.data.object.amount_refunded >= amount ? 'refunded' : 'partially_refunded', refKind: 'stripe_payment_intent',
    }));
    vi.spyOn(s, 'retrievePayment').mockImplementation(async () => ({
      providerPaymentId: pid, providerStatus: `complete/paid/refunded:${refunded}`, amountFils: amount,
      status: refunded >= amount ? 'refunded' : 'partially_refunded', capturedFils: 0, refundedFils: refunded, raw: { id: pid, payment_intent: { id: `pi_${pid}` } },
    }));
    const refundEvent = (r: number) => deliverWebhook('stripe', pid, { body: { type: 'charge.refunded', data: { object: { payment_intent: `pi_${pid}`, amount, amount_refunded: r } } } });

    refunded = 10_000;
    expect((await refundEvent(10_000)).outcome).toBe('accepted');
    let p = (await pool.query(`SELECT * FROM payments WHERE id = $1`, [payment.id])).rows[0];
    expect(p).toMatchObject({ status: 'partially_refunded' });
    expect(Number(p.refunded_fils)).toBe(10_000);
    expect(Number(p.captured_fils)).toBe(capturedBefore); // what was paid is untouched
    expect((await orderRow(orderId)).status).toBe('partially_refunded');
    expect(await ledger(orderId)).toMatchObject({ n: 1, s: '10000' });
    expect(Number(await receiptRefunded(orderId)) - receiptBase).toBe(10_000);

    expect((await refundEvent(10_000)).outcome).toBe('duplicate'); // replay

    refunded = 25_000; // second partial refund: same status, bigger total
    expect((await refundEvent(25_000)).outcome).toBe('accepted');
    p = (await pool.query(`SELECT * FROM payments WHERE id = $1`, [payment.id])).rows[0];
    expect(Number(p.refunded_fils)).toBe(25_000);
    expect(await ledger(orderId)).toMatchObject({ n: 2, s: '25000' });
    expect(Number(await receiptRefunded(orderId)) - receiptBase).toBe(25_000);

    refunded = amount;
    expect((await refundEvent(amount)).outcome).toBe('accepted');
    p = (await pool.query(`SELECT * FROM payments WHERE id = $1`, [payment.id])).rows[0];
    expect(p.status).toBe('refunded');
    expect(Number(p.captured_fils)).toBe(capturedBefore);
    expect((await orderRow(orderId)).status).toBe('refunded');
    expect((await ledger(orderId)).s).toBe(String(amount));
  });

  it('a refund already recorded in the app is not recorded twice when the webhook follows', async () => {
    const { orderId, payment } = await paidStripeOrder();
    // As the in-app refund leaves it: payment row + refunds ledger + receipt.
    await pool.query(`UPDATE payments SET status = 'partially_refunded', refunded_fils = 30000 WHERE id = $1`, [payment.id]);
    await pool.query(`INSERT INTO refunds (order_id, amount_fils, created_by) VALUES ($1, 30000, 'QA Test')`, [orderId]);
    await withTransaction((db) => applyPaymentStatus(db, { paymentId: payment.id, nextStatus: 'partially_refunded', source: 'webhook', refundedFils: 30_000 }));
    expect(await ledger(orderId)).toMatchObject({ n: 1, s: '30000' });
  });

  it('a charge.refunded for a payment that is not ours is acknowledged and ignored', async () => {
    const s = sim('stripe');
    vi.spyOn(s, 'parseWebhook').mockReturnValue({ providerPaymentId: 'pi_not_ours', providerStatus: 'charge.refunded/1', status: 'partially_refunded', refKind: 'stripe_payment_intent' });
    const r = await deliverWebhook('stripe', 'x', { body: { type: 'charge.refunded' } });
    expect(r).toMatchObject({ httpStatus: 200, outcome: 'ignored' });
  });
});

describe('BNPL capture moves the payment to captured', () => {
  it('Tabby: authorised → booking confirmed → captured, order stays paid', async () => {
    const result = await checkout({ packageId: 'golden', services: [] }, { provider: 'tabby' });
    const pid = paymentIdOf(result);
    sim('tabby').advance(pid, 'success');
    expect((await deliverWebhook('tabby', pid)).outcome).toBe('accepted');
    const p = (await pool.query(`SELECT status, captured_fils, amount_fils FROM payments WHERE provider_payment_id = $1`, [pid])).rows[0];
    expect(p.status).toBe('captured');
    expect(Number(p.captured_fils)).toBe(Number(p.amount_fils));
    expect((await orderRow(result.orderId)).status).toBe('paid');
    const ev = await pool.query(`SELECT count(*)::int AS n FROM payment_events WHERE payment_id = $1 AND new_status = 'captured'`, [p ? (await pool.query(`SELECT id FROM payments WHERE provider_payment_id = $1`, [pid])).rows[0].id : null]);
    expect(ev.rows[0].n).toBe(1);
  });
});

describe('status poll re-verify cache', () => {
  it('re-verifies an order at most once per ~10 s', () => {
    const t = 1_000_000;
    expect(claimOrderReverify('ORD-CACHE-1', t)).toBe(true);
    expect(claimOrderReverify('ORD-CACHE-1', t + 2_000)).toBe(false);
    expect(claimOrderReverify('ORD-CACHE-2', t + 2_000)).toBe(true); // per order
    expect(claimOrderReverify('ORD-CACHE-1', t + ORDER_REVERIFY_TTL_MS)).toBe(true);
  });
});
