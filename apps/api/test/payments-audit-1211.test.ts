/**
 * Audit 11 Dec (payments): discounted links are full payment only at checkout,
 * promo codes are full payment only, the live-site Tabby sandbox block, the real
 * Ziina / Tamara status mapping, and the assistant's payment answer.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool } from '../src/db/pool.js';
import { issueCustomerToken } from '../src/domain/customerAuth.js';
import { createOffer, getOffer, offerFullPaymentOnly } from '../src/domain/offers.js';
import { mapZiinaStatus, ZiinaProvider } from '../src/payments/ziina.js';
import { mapTamaraStatus, TamaraProvider } from '../src/payments/tamara.js';
import { config } from '../src/config.js';
import { paymentReply } from '../src/domain/assistant.js';
import { cart, uniqueDate } from './helpers.js';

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

async function post(a: Awaited<ReturnType<typeof app>>, payload: Record<string, unknown>, headers: Record<string, string> = {}) {
  return a.inject({
    method: 'POST',
    url: '/api/checkout',
    headers: { authorization: `Bearer ${issueCustomerToken('CUST-4471')}`, ...headers },
    payload: { cart: { ...cart({ eventDate: uniqueDate() }), mapPin: null, locationTbd: true }, termsAccepted: true, ...payload },
  });
}

describe('discounted offer links are full payment only (owner, 9 Dec; audit 11 Dec)', () => {
  it('a discount alone (dashboard offer, no flag) makes the link full payment only', async () => {
    const o = await createOffer({ celebrationType: 'kids', services: [], discountFils: 10000 } as any);
    expect(await offerFullPaymentOnly(o.token)).toBe(true);
    expect((await getOffer(o.token))?.fullPaymentOnly).toBe(true);
  });

  it('refuses Tamara on a discounted link and lets card / Apple Pay (Ziina) through', async () => {
    const o = await createOffer({ celebrationType: 'kids', services: [], discountFils: 10000 } as any);
    const a = await app();
    const bnpl = await post(a, { provider: 'tamara', offerToken: o.token });
    expect(bnpl.statusCode).toBe(422);
    expect(bnpl.json().error).toBe('full_payment_only');
    const card = await post(a, { provider: 'ziina', offerToken: o.token });
    expect(card.statusCode).toBe(200);
    expect(card.json().orderId).toBeTruthy();
  });

  it('refuses a promo code with Tamara (owner rule, 19 Nov)', async () => {
    const a = await app();
    const res = await post(a, { provider: 'tamara', discounts: { promoCode: 'WELCOME10' } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('promo_invalid');
  });
});

describe('live-site Tabby sandbox is blocked without the QA token', () => {
  it('gives provider_unavailable to customers and lets the QA token through', async () => {
    const c = config as any;
    const saved = { live: c.paymentModeLive, mode: c.providers.tabby.mode, token: c.tabbyQaToken };
    c.paymentModeLive = true;
    c.providers.tabby.mode = 'sandbox';
    c.tabbyQaToken = 'qa-secret-test';
    try {
      const a = await app();
      const blocked = await post(a, { provider: 'tabby' });
      expect(blocked.statusCode).toBe(400);
      expect(blocked.json().error).toBe('provider_unavailable');
      const wrong = await post(a, { provider: 'tabby' }, { 'x-qa-token': 'nope' });
      expect(wrong.statusCode).toBe(400);
      const qa = await post(a, { provider: 'tabby' }, { 'x-qa-token': 'qa-secret-test' });
      expect(qa.json().error).not.toBe('provider_unavailable');
    } finally {
      c.paymentModeLive = saved.live;
      c.providers.tabby.mode = saved.mode;
      c.tabbyQaToken = saved.token;
    }
  });
});

describe('real provider status mapping', () => {
  it('maps Ziina statuses', () => {
    expect(mapZiinaStatus('completed')).toBe('captured');
    expect(mapZiinaStatus('requires_payment_instrument')).toBe('processing');
    expect(mapZiinaStatus('failed')).toBe('failed');
    expect(mapZiinaStatus('canceled')).toBe('cancelled');
    expect(mapZiinaStatus('something_new')).toBe('needs_review');
  });
  it('parses a Ziina webhook', () => {
    const p = Object.create(ZiinaProvider.prototype) as ZiinaProvider;
    expect(p.parseWebhook({ event: 'payment_intent.status.updated', data: { id: 'pi_1', status: 'completed' } })).toEqual({
      providerPaymentId: 'pi_1', providerStatus: 'completed', status: 'captured',
    });
    expect(p.parseWebhook({})).toBeNull();
  });
  it('maps Tamara statuses', () => {
    expect(mapTamaraStatus('approved')).toBe('paid');
    expect(mapTamaraStatus('authorised')).toBe('paid');
    expect(mapTamaraStatus('fully_captured')).toBe('captured');
    expect(mapTamaraStatus('declined')).toBe('failed');
    expect(mapTamaraStatus('partially_refunded')).toBe('partially_refunded');
  });
  it('parses a Tamara webhook', () => {
    const p = Object.create(TamaraProvider.prototype) as TamaraProvider;
    expect(p.parseWebhook({ order_id: 'ord_1', order_status: 'approved' })).toEqual({
      providerPaymentId: 'ord_1', providerStatus: 'approved', status: 'paid',
    });
  });
});

describe('assistant payment answer', () => {
  it('names card / Apple Pay, never a non-live Tabby, in English and Arabic', () => {
    const r = paymentReply(20);
    expect(r).toMatch(/card or Apple Pay/);
    expect(r).toMatch(/دفع كامل/);
    if (config.providers.tabby.mode !== 'live') expect(r).not.toMatch(/Tabby|تابي/);
  });
});
