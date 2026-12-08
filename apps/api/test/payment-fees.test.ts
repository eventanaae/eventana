/** Owner, 9 Dec: provider fees recorded once per provider + period, and the gap check. */
import { describe, it, expect } from 'vitest';
import { recordPaymentFee, paymentFeeStatus, normProvider } from '../src/domain/paymentFees.js';

describe('payment fees', () => {
  it('records once per provider and period', async () => {
    const period = `2099-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}`;
    const a = await recordPaymentFee({ provider: 'ziina', period, amountAed: 123.45 });
    expect(a.ok).toBe(true);
    const b = await recordPaymentFee({ provider: 'Ziina', period, amountAed: 123.45 });
    expect(b.duplicate).toBe(true);
    expect(b.id).toBe(a.id);
    const st = await paymentFeeStatus();
    expect(st.find((x) => x.provider === 'Ziina')?.rows).toBeGreaterThan(0);
  });
  it('refuses bad input', async () => {
    expect(normProvider('paypal')).toBeNull();
    expect((await recordPaymentFee({ provider: 'Stripe', period: 'Oct', amountAed: 5 })).ok).toBe(false);
    expect((await recordPaymentFee({ provider: 'Stripe', period: '2026-10', amountAed: -5 })).ok).toBe(false);
  });
});
