/**
 * Owner, 9 Dec: payment-provider fees (Ziina, Stripe, Tabby, Tamara) were recorded as expenses until Sep/Nov
 * and then forgotten. Khalifa records each provider's fees for a period here (one row per provider + period,
 * never twice), and the gap check shows the last period recorded per provider.
 */
import { pool } from '../db/pool.js';

export const FEE_PROVIDERS = ['Ziina', 'Stripe', 'Tabby', 'Tamara'] as const;
export type FeeProvider = typeof FEE_PROVIDERS[number];
const CATEGORY = 'Payments/Bank fees';

export function normProvider(p: string): FeeProvider | null {
  const k = String(p ?? '').trim().toLowerCase();
  return FEE_PROVIDERS.find((x) => x.toLowerCase() === k) ?? null;
}

/** «Ziina fees — 2026-10» (monthly) or «Tabby fees — 2026-10-05» (weekly settlement), as the old rows were named. */
export function feeDescription(provider: FeeProvider, period: string): string {
  return `${provider} fees — ${period}`;
}

export async function recordPaymentFee(a: { provider: string; period: string; amountAed: number; vatAed?: number; ref?: string; note?: string; spentOn?: string }):
  Promise<{ ok: boolean; id?: number; duplicate?: boolean; error?: string }> {
  const provider = normProvider(a.provider);
  if (!provider) return { ok: false, error: 'provider must be Ziina, Stripe, Tabby or Tamara' };
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(String(a.period ?? ''))) return { ok: false, error: 'period must be YYYY-MM or YYYY-MM-DD' };
  const amount = Math.round(Number(a.amountAed) * 100);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, error: 'amountAed must be a positive number' };
  const desc = feeDescription(provider, a.period);
  const dup = await pool.query<{ id: number }>(`SELECT id FROM expenses WHERE vendor = $1 AND description = $2 LIMIT 1`, [provider, desc]);
  if (dup.rows[0]) return { ok: true, id: dup.rows[0].id, duplicate: true };
  const spentOn = /^\d{4}-\d{2}-\d{2}$/.test(String(a.spentOn ?? '')) ? a.spentOn
    : a.period.length === 10 ? a.period : `${a.period}-28`;
  const vat = a.vatAed != null && Number.isFinite(Number(a.vatAed)) ? Math.round(Number(a.vatAed) * 100) : 0;
  const r = await pool.query<{ id: number }>(
    `INSERT INTO expenses (category, description, amount_fils, vendor, spent_on, recorded_by, source, ref_no, tax_fils, note)
     VALUES ($1, $2, $3, $4, $5, 'Khalifa (AI team)', 'team', $6, $7, $8) RETURNING id`,
    [CATEGORY, desc, amount, provider, spentOn, String(a.ref ?? '').slice(0, 120) || null, vat, String(a.note ?? '').slice(0, 500) || null]);
  return { ok: true, id: r.rows[0].id };
}

/** Last fee row per provider (the gap check). */
export async function paymentFeeStatus(): Promise<Array<{ provider: string; last_period: string | null; last_spent_on: string | null; rows: number }>> {
  const r = await pool.query<{ provider: string; last_period: string | null; last_spent_on: string | null; rows: number }>(
    `SELECT p.provider, max(split_part(e.description, '— ', 2)) last_period, max(e.spent_on)::text last_spent_on, count(e.id)::int AS rows
       FROM unnest($1::text[]) AS p(provider)
       LEFT JOIN expenses e ON e.vendor = p.provider AND e.category = $2
      GROUP BY p.provider ORDER BY p.provider`, [FEE_PROVIDERS as unknown as string[], CATEGORY]);
  return r.rows;
}
