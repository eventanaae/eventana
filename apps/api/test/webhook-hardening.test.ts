/**
 * Webhook hardening: Stripe signature timestamp tolerance (5 min), Tamara JWT alg /
 * exp checks, and the bank-alert shared secret.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ProviderConfig } from '../src/config.js';
import { StripeProvider, STRIPE_WEBHOOK_TOLERANCE_SEC } from '../src/payments/stripe.js';
import { TamaraProvider, tamaraJwtClaimsOk } from '../src/payments/tamara.js';

const SECRET = 'whsec_test_only_not_real';
const cfg = (name: ProviderConfig['name']): ProviderConfig =>
  ({ name, mode: 'test', publicKey: null, secretKey: 'sk_test_x', merchantCode: null, webhookSecret: SECRET, baseUrl: 'https://example.invalid', missing: [] }) as ProviderConfig;

describe('Stripe webhook timestamp tolerance', () => {
  const body = JSON.stringify({ id: 'evt_test', type: 'checkout.session.completed' });
  const sign = (t: number) => `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex')}`;
  const now = () => Math.floor(Date.now() / 1000);
  const stripe = new StripeProvider(cfg('stripe'));

  it('accepts a fresh signature', () => {
    expect(stripe.verifyWebhook({ 'stripe-signature': sign(now()) }, body)).toBe(true);
    expect(stripe.verifyWebhook({ 'stripe-signature': sign(now() - 60) }, body)).toBe(true);
  });
  it('rejects a validly signed but replayed (old) or far-future event', () => {
    expect(stripe.verifyWebhook({ 'stripe-signature': sign(now() - STRIPE_WEBHOOK_TOLERANCE_SEC - 30) }, body)).toBe(false);
    expect(stripe.verifyWebhook({ 'stripe-signature': sign(now() + STRIPE_WEBHOOK_TOLERANCE_SEC + 30) }, body)).toBe(false);
  });
  it('still rejects a bad signature', () => {
    expect(stripe.verifyWebhook({ 'stripe-signature': `t=${now()},v1=deadbeef` }, body)).toBe(false);
  });
});

describe('Tamara webhook JWT', () => {
  const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const jwt = (header: object, payload: object, key = SECRET) => {
    const h = b64u(header), p = b64u(payload);
    const sig = createHmac('sha256', key).update(`${h}.${p}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${h}.${p}.${sig}`;
  };
  const tamara = new TamaraProvider(cfg('tamara'));
  const now = Math.floor(Date.now() / 1000);

  it('accepts a valid HS256 token, with or without exp', () => {
    expect(tamara.verifyWebhook({ tamara_token: jwt({ alg: 'HS256', typ: 'JWT' }, { iat: now, exp: now + 60, iss: 'Tamara' }) })).toBe(true);
    expect(tamara.verifyWebhook({ authorization: `Bearer ${jwt({ alg: 'HS256' }, { iat: now })}` })).toBe(true);
  });
  it('rejects an expired token (beyond leeway) and a wrong alg header', () => {
    expect(tamara.verifyWebhook({ tamara_token: jwt({ alg: 'HS256' }, { exp: now - 3600 }) })).toBe(false);
    expect(tamara.verifyWebhook({ tamara_token: jwt({ alg: 'none' }, { exp: now + 60 }) })).toBe(false);
    expect(tamara.verifyWebhook({ tamara_token: jwt({ alg: 'HS512' }, { exp: now + 60 }) })).toBe(false);
    expect(tamara.verifyWebhook({ tamara_token: jwt({ alg: 'HS256' }, { exp: now + 60 }, 'other-key') })).toBe(false);
  });
  it('honours nbf and tolerates small clock skew', () => {
    const h = b64u({ alg: 'HS256' });
    expect(tamaraJwtClaimsOk(h, b64u({ exp: now - 30 }), now)).toBe(true);
    expect(tamaraJwtClaimsOk(h, b64u({ nbf: now + 3600 }), now)).toBe(false);
    expect(tamaraJwtClaimsOk('not-json', b64u({}), now)).toBe(false);
  });
});

describe('bank-alert shared secret', () => {
  let app: FastifyInstance;
  const saved = process.env.BANK_ALERT_SECRET;
  beforeAll(async () => {
    process.env.BANK_ALERT_SECRET = 'bank-secret-test-only';
    const { buildServer } = await import('../src/server.js');
    app = await buildServer();
  });
  afterAll(async () => {
    await app.close();
    if (saved === undefined) delete process.env.BANK_ALERT_SECRET; else process.env.BANK_ALERT_SECRET = saved;
  });
  const post = (secret?: string) => app.inject({
    method: 'POST', url: '/api/webhooks/bank-alert',
    headers: { 'content-type': 'application/json', ...(secret !== undefined ? { 'x-bank-secret': secret } : {}) },
    payload: '{}',
  });
  it('rejects a missing, wrong or prefix secret; accepts the right one', async () => {
    expect((await post()).statusCode).toBe(401);
    expect((await post('bank-secret-test-onlx')).statusCode).toBe(401);
    expect((await post('bank-secret')).statusCode).toBe(401);
    const ok = await post('bank-secret-test-only');
    expect(ok.statusCode).toBe(400); // past auth: an empty alert is refused as empty
    expect(ok.json().error).toBe('empty');
  });
});
