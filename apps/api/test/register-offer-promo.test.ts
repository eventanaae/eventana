/**
 * 10 Dec: a customer ticking "create account" at checkout with the backup phone
 * left blank got "Some booking details are missing or not valid" — the app sends
 * backupPhone: "" and the register schema refused it. Also: a manual-order link
 * that already carries a team discount refuses promo codes (one discount only).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool } from '../src/db/pool.js';
import { createOffer } from '../src/domain/offers.js';
import { PROMO_OFFER_HAS_DISCOUNT } from '../src/domain/checkout.js';

afterAll(async () => { await closePool(); });

async function app() {
  const { publicRoutes } = await import('../src/routes/public.js');
  const Fastify = (await import('fastify')).default;
  const a = Fastify();
  await a.register(publicRoutes);
  return a;
}

describe('register + offer promo', () => {
  it('accepts a blank backup phone / referral / DOB', async () => {
    const a = await app();
    const email = `reg${Date.now()}@example.com`;
    const res = await a.inject({
      method: 'POST', url: '/api/customers/register',
      payload: { name: 'Test Mum', email, phone: '+971501234567', backupPhone: '', password: 'secret12', referralCode: '', dateOfBirth: '' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().customerId).toBeTruthy();
  });

  it('refuses a code on a link that already has a discount', async () => {
    const a = await app();
    const withDisc = await createOffer({ celebrationType: 'kids', services: [], discountFils: 10000 } as any);
    const r = await a.inject({ method: 'POST', url: '/api/promo/check', payload: { code: 'WELCOME10', subtotalFils: 300000, offerToken: withDisc.token } });
    expect(r.json().ok).toBe(false);
    expect(r.json().reason).toBe(PROMO_OFFER_HAS_DISCOUNT);
  });
});
