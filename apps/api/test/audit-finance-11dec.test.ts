import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { dropRefunded, dueForReminder } from '../src/domain/ziinaRefundReminder.js';
import { decorateInvoice, setInvoiceStatus } from '../src/domain/finance.js';
import { approveBankTransaction } from '../src/domain/bankInbox.js';

describe('Ziina refund list is kept until the refund is recorded (audit 11 Dec)', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const waed = { orderId: 'EV-2026-0320', receipt: '2136', name: 'Waed Abdulla', amountAED: 500, addedAt: '2026-12-10T08:00:00Z' };

  it('drops an item only for a refund recorded after it was added', () => {
    expect(dropRefunded([waed], [{ order_id: 'EV-2026-0320', created_at: '2026-12-01T00:00:00Z' }], now)).toHaveLength(1);
    expect(dropRefunded([waed], [{ order_id: 'OTHER', created_at: '2026-12-11T00:00:00Z' }], now)).toHaveLength(1);
    expect(dropRefunded([waed], [{ order_id: 'EV-2026-0320', created_at: '2026-12-11T09:00:00Z' }], now)).toHaveLength(0);
  });

  it('reminds at most once a day', () => {
    expect(dueForReminder([waed], now)).toHaveLength(1);
    expect(dueForReminder([{ ...waed, remindedAt: '2026-12-11T02:00:00Z' }], now)).toHaveLength(0);
    expect(dueForReminder([{ ...waed, remindedAt: '2026-12-10T09:00:00Z' }], now)).toHaveLength(1);
  });
});

describe('invoices (audit 11 Dec)', () => {
  it('an invoice with no due date is late 7 days after it was issued', () => {
    const inv = decorateInvoice({ status: 'sent', total_fils: 4_000_000, amount_paid_fils: 0, issue_date: '2026-07-04', due_date: null, line_items: [] });
    expect(inv.status).toBe('overdue');
    expect(inv.overdueDays).toBeGreaterThan(100);
    const fresh = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
    expect(decorateInvoice({ status: 'sent', total_fils: 100, amount_paid_fils: 0, issue_date: fresh, due_date: null, line_items: [] }).status).toBe('sent');
  });

  it('setting a part-paid invoice to sent keeps the money already paid', async () => {
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO finance_invoices (number, customer_name, issue_date, line_items, subtotal_fils, total_fils, status, amount_paid_fils)
       VALUES ($1, 'Audit Partial Co', current_date, '[]'::jsonb, 400000, 400000, 'partial', 300000) RETURNING id`,
      [`AP-${Date.now()}-${randomBytes(2).toString('hex')}`]);
    const id = Number(rows[0].id);
    const r = await setInvoiceStatus(id, 'sent');
    expect(r?.amount_paid_fils).toBe(300000);
    expect(r?.balanceFils).toBe(100000);
    const p = await setInvoiceStatus(id, 'paid');
    expect(p?.amount_paid_fils).toBe(400000);
    await pool.query(`DELETE FROM finance_invoices WHERE id = $1`, [id]);
  });
});

describe('bank approval checks for a hand-entered duplicate (audit 11 Dec)', () => {
  it('refuses the same amount entered by hand that day, unless confirmed', async () => {
    const k = randomBytes(4).toString('hex');
    const amount = 100_000 + Math.floor(Math.random() * 800_000);
    const exp = await pool.query<{ id: string }>(
      `INSERT INTO expenses (category, description, amount_fils, vendor, spent_on, payment_method, recorded_by, source)
       VALUES ('general', 'Charge Electronics ${k}', $1, 'Charge Electronics', '2001-10-17', 'cash', 'test', 'manual') RETURNING id`, [amount]);
    const bank = await pool.query<{ id: string }>(
      `INSERT INTO bank_transactions (posted_on, amount_fils, direction, merchant, source, dedupe_key, status)
       VALUES ('2001-10-17', $1, 'debit', 'Charge electronics llc', 'manual', $2, 'pending') RETURNING id`, [amount, `test-${k}`]);
    const id = String(bank.rows[0].id);
    const r = await approveBankTransaction(id, { vendor: 'Charge Electronics', category: 'general' }, 'test');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(`duplicate_of_expense_${exp.rows[0].id}`);
    const ok = await approveBankTransaction(id, { vendor: 'Charge Electronics', category: 'general', allowDuplicate: true }, 'test');
    expect(ok.ok).toBe(true);
    await pool.query(`DELETE FROM bank_transactions WHERE id = $1`, [id]);
    await pool.query(`DELETE FROM expenses WHERE id = ANY($1::bigint[])`, [[exp.rows[0].id, ok.expenseId]]);
  });
});
