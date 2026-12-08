/**
 * The promo release, loyalty refund and low-stock steps of the reconcile sweep are
 * best-effort: a failure must not stop the sweep, but it must be logged by step name.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { pool } from '../src/db/pool.js';
import { reconcileOnce } from '../src/domain/reconcile.js';

afterEach(() => { vi.restoreAllMocks(); });

describe('reconcile best-effort steps', () => {
  it('logs each failing step with its name and carries on', async () => {
    const real = pool.query.bind(pool);
    vi.spyOn(pool, 'query').mockImplementation(((sql: unknown, ...rest: unknown[]) => {
      const text = typeof sql === 'string' ? sql : '';
      if (text.includes('DELETE FROM promo_redemptions') || text.includes('UPDATE orders SET discounts_reversed_at = now()')
        || text.includes('INSERT INTO missing_items (item, quantity, supplier, note, reported_by, assigned_to, assigned_name, status)')) {
        return Promise.reject(new Error('boom'));
      }
      return (real as any)(sql, ...rest);
    }) as any);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(reconcileOnce()).resolves.toBeTruthy();
    const logged = err.mock.calls.map((c) => String(c[0]));
    expect(logged).toContain('[reconcile] promo-release failed:');
    expect(logged).toContain('[reconcile] loyalty-refund failed:');
    expect(logged).toContain('[reconcile] low-stock failed:');
  });
});
