import { describe, expect, it } from 'vitest';
import { createOffer, getOffer, offerFullPaymentOnly } from '../src/domain/offers.js';

describe('discounted offers are full payment only (owner, 9 Dec)', () => {
  it('stores and reports the flag', async () => {
    const a = await createOffer({ celebrationType: 'kids', services: [], fullPaymentOnly: true, discountFils: 10000 } as any);
    const b = await createOffer({ celebrationType: 'kids', services: [] } as any);
    expect(await offerFullPaymentOnly(a.token)).toBe(true);
    expect(await offerFullPaymentOnly(b.token)).toBe(false);
    expect((await getOffer(a.token))?.fullPaymentOnly).toBe(true);
  });
});
