/**
 * Ziina webhook auth and the payment audit log.
 *
 * Production Ziina deliveries carry their HMAC in `X-Hmac-Signature`; the
 * adapter only read other header names, so every Ziina webhook (194 from Aug to
 * Dec 2026) was answered 401. And a status that does not change (the poll and
 * the reconcile sweep re-verify open payments over and over) must not write an
 * audit row each time.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { closePool } from '../src/db/pool.js';
import type { ProviderConfig } from '../src/config.js';
import { ZiinaProvider } from '../src/payments/ziina.js';
import { processDelivery, rejectionLogLine } from '../src/domain/webhooks.js';
import { auditFor, checkout, paymentIdOf, sim } from './helpers.js';

afterAll(async () => {
  await closePool();
});

const SECRET = 'ziina_test_webhook_secret_123';

function ziina(secret: string | null = SECRET): ZiinaProvider {
  return new ZiinaProvider({
    name: 'ziina',
    mode: 'live',
    publicKey: null,
    secretKey: 'test',
    merchantCode: null,
    webhookSecret: secret,
    baseUrl: 'https://api-v2.ziina.com/api',
    missing: [],
  } as unknown as ProviderConfig);
}

const BODY = JSON.stringify({ event: 'payment_intent.status.updated', data: { id: 'pi_1', status: 'completed' } });
const hex = (secret: string, body: string) => createHmac('sha256', secret).update(body, 'utf8').digest('hex');

describe('ZiinaProvider.verifyWebhook', () => {
  it('accepts the X-Hmac-Signature header Ziina actually sends', () => {
    expect(ziina().verifyWebhook({ 'x-hmac-signature': hex(SECRET, BODY) }, BODY)).toBe(true);
  });
  it('rejects a signature made with another secret, or over another body', () => {
    expect(ziina().verifyWebhook({ 'x-hmac-signature': hex('other', BODY) }, BODY)).toBe(false);
    expect(ziina().verifyWebhook({ 'x-hmac-signature': hex(SECRET, BODY) }, `${BODY} `)).toBe(false);
  });
  it('rejects when no secret is configured or the header is missing', () => {
    expect(ziina(null).verifyWebhook({ 'x-hmac-signature': hex(SECRET, BODY) }, BODY)).toBe(false);
    expect(ziina().verifyWebhook({}, BODY)).toBe(false);
  });
  it('still accepts the older header names', () => {
    expect(ziina().verifyWebhook({ 'ziina-signature': hex(SECRET, BODY) }, BODY)).toBe(true);
  });
  it('the rejection log sees the Ziina header', () => {
    expect(rejectionLogLine('ziina', { 'x-hmac-signature': 'abc' })).toContain('header_present=yes');
  });
});

describe('repeated identical status', () => {
  it('writes one audit row for the move, none for each repeat', async () => {
    // audit 11 Dec: run on Ziina (the real card rail), not Tabby.
    const result = await checkout({ packageId: 'movie' }, { provider: 'ziina' });
    const paymentId = paymentIdOf(result);
    // Still on the provider page: the provider reports 'processing'.
    await processDelivery(null, 'ziina', paymentId);
    const afterFirst = (await auditFor(result.orderId)).length;
    for (let i = 0; i < 3; i++) await processDelivery(null, 'ziina', paymentId);
    expect((await auditFor(result.orderId)).length).toBe(afterFirst);

    // A real change is still applied and logged.
    sim('ziina').advance(paymentId, 'success');
    expect((await processDelivery(null, 'ziina', paymentId)).outcome).toBe('accepted');
    const audit = await auditFor(result.orderId);
    expect(audit.length).toBeGreaterThan(afterFirst);
  });
});
