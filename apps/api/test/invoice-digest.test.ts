import { afterAll, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ ok: false, calls: 0 }));
vi.mock('../src/integrations/whatsapp.js', () => ({
  sendWhatsAppText: vi.fn(async () => { sent.calls += 1; return { ok: sent.ok }; }),
}));
vi.mock('../src/domain/staffDays.js', () => ({ marshaOff: vi.fn(async () => ({ off: false, weekday: null })) }));
vi.mock('../src/domain/sheikha.js', () => ({ COMPANY: '971500000001' }));

import { pool } from '../src/db/pool.js';
import { invoiceDigestDue, invoiceDigestText, sweepInvoiceDigest } from '../src/domain/invoiceDigest.js';

const at = (dubai: string) => new Date(new Date(`${dubai}:00Z`).getTime() - 4 * 3600 * 1000);
describe('invoice digest to Marsha (owner, 7 Dec)', () => {
  it('goes Monday and Thursday from 10:30, once a day', () => {
    expect(invoiceDigestDue(at('2026-12-07T10:35'), false, null)).toBe(true);        // Mon
    expect(invoiceDigestDue(at('2026-12-07T10:10'), false, null)).toBe(false);       // too early
    expect(invoiceDigestDue(at('2026-12-07T12:00'), false, '2026-12-07')).toBe(false); // already sent
    expect(invoiceDigestDue(at('2026-12-10T11:00'), false, '2026-12-07')).toBe(true);  // Thu
    expect(invoiceDigestDue(at('2026-12-09T11:00'), false, '2026-12-07')).toBe(false); // Wed
  });
  it('moves to the next day when Marsha is off', () => {
    expect(invoiceDigestDue(at('2026-12-07T11:00'), true, '2026-12-04')).toBe(false);
    expect(invoiceDigestDue(at('2026-12-08T11:00'), false, '2026-12-04')).toBe(true);  // Tue after a missed Mon
  });
  it('a missed digest is owed until Marsha is next at work (audit 8 Dec)', () => {
    // Thursday missed (Marsha off Thu and Fri): the old rule only tried Friday, so it was dropped.
    expect(invoiceDigestDue(at('2026-12-12T11:00'), false, '2026-12-07')).toBe(true);  // Sat
    expect(invoiceDigestDue(at('2026-12-12T11:00'), false, '2026-12-10')).toBe(false); // Thu was sent
    // Never back to back: a catch-up the day before a planned day waits for it.
    expect(invoiceDigestDue(at('2026-12-09T11:00'), false, null)).toBe(false);         // Wed, Thu is tomorrow
    expect(invoiceDigestDue(at('2026-12-10T11:00'), false, null)).toBe(true);          // Thu
  });
  it('lists balances and asks which are paid', () => {
    const t = invoiceDigestText([{ number: '1656', customer: 'Emirates Nbd Services', balance: 11195, due: '01 Dec', daysLate: 6 },
      { number: '1642', customer: 'Dubai Tv', balance: 40000, due: null, daysLate: null }]);
    expect(t).toContain('#1656 Emirates Nbd Services: AED 11,195 (6 days late)');
    expect(t).toContain('no due date');
    expect(t).toContain('Which of these are paid');
  });
});

describe('invoice digest send', () => {
  afterAll(async () => {
    await pool.query(`DELETE FROM settings WHERE key = 'invoice_digest_day'`);
    await pool.query(`DELETE FROM finance_invoices WHERE customer_name = 'Digest Test Co'`);
  });
  it('stamps the day only when the WhatsApp went out, so a failed send is retried', async () => {
    await pool.query(`DELETE FROM settings WHERE key = 'invoice_digest_day'`);
    await pool.query(
      `INSERT INTO finance_invoices (number, customer_name, issue_date, due_date, line_items, subtotal_fils, total_fils, status, amount_paid_fils)
       VALUES ($1, 'Digest Test Co', current_date - 20, current_date - 5, '[]'::jsonb, 100000, 100000, 'sent', 0)`,
      [`DT-${Date.now()}`],
    );
    const day = async () => (await pool.query(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'invoice_digest_day'`)).rows[0]?.v ?? null;
    sent.ok = false;
    expect(await sweepInvoiceDigest(at('2026-12-10T11:00'))).toBe(false);
    expect(await day()).toBeNull();
    sent.ok = true;
    expect(await sweepInvoiceDigest(at('2026-12-10T11:05'))).toBe(true);
    expect(await day()).toBe('2026-12-10');
    expect(await sweepInvoiceDigest(at('2026-12-10T12:00'))).toBe(false); // once a day
    expect(sent.calls).toBe(2);
  });
});
