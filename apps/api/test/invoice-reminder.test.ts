/**
 * Daily invoice balance reminder: an invoice is stamped as reminded only when the
 * email actually went out, never when there is no email address to send to.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';

const mail = vi.hoisted(() => ({ ok: true, to: [] as string[] }));
vi.mock('../src/integrations/email.js', () => ({
  emailEnabled: () => true,
  sendEmail: vi.fn(async (a: { to: string }) => { mail.to.push(a.to); return { ok: mail.ok }; }),
}));

import { pool } from '../src/db/pool.js';
import { sendInvoiceBalanceReminders } from '../src/domain/notify.js';

const at = (dubai: string) => new Date(new Date(`${dubai}:00Z`).getTime() - 4 * 3600 * 1000);
const NAME = 'Reminder Test Co';

async function invoice(email: string | null): Promise<number> {
  const hc = await pool.query(
    `INSERT INTO historical_customers (full_name, email, dedupe_key, source) VALUES ($1, $2, $3, 'test') RETURNING id`,
    [NAME, email, `reminder-test-${Date.now()}-${Math.random()}`]);
  const { rows } = await pool.query(
    `INSERT INTO finance_invoices (number, customer_id, customer_name, issue_date, line_items, subtotal_fils, total_fils, status, amount_paid_fils, remind_daily)
     VALUES ($1, $2, $3, current_date - 3, '[]'::jsonb, 100000, 100000, 'sent', 0, TRUE) RETURNING id`,
    [`RT-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, hc.rows[0].id, NAME]);
  return Number(rows[0].id);
}
const stamped = async (id: number) =>
  (await pool.query(`SELECT last_reminded_at FROM finance_invoices WHERE id = $1`, [id])).rows[0].last_reminded_at !== null;

describe('daily invoice reminder', () => {
  afterAll(async () => {
    await pool.query(`DELETE FROM finance_invoices WHERE customer_name = $1`, [NAME]);
    await pool.query(`DELETE FROM historical_customers WHERE full_name = $1`, [NAME]);
  });

  it('does not mark an invoice with no email as reminded; stamps only a real send', async () => {
    await pool.query(`UPDATE finance_invoices SET remind_daily = FALSE WHERE remind_daily AND customer_name <> $1`, [NAME]);
    const noEmail = await invoice(null);
    const blank = await invoice('  ');
    const withEmail = await invoice('qa-test@example.com');

    mail.ok = false;
    await sendInvoiceBalanceReminders(at('2026-12-08T11:00'));
    expect(await stamped(withEmail)).toBe(false); // a failed send retries next tick

    mail.ok = true;
    mail.to = [];
    const r = await sendInvoiceBalanceReminders(at('2026-12-08T11:05'));
    expect(r.sent).toBe(1);
    expect(mail.to).toEqual(['qa-test@example.com']);
    expect(await stamped(withEmail)).toBe(true);
    expect(await stamped(noEmail)).toBe(false);
    expect(await stamped(blank)).toBe(false);
  });
});
