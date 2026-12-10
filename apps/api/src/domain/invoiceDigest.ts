/**
 * Owner, 7 Dec: «شيخة تطرش لمارشا مرتين في الأسبوع شو الفواتير اللي اندفعت واللي بعدها ما اندفعت،
 * وتسألها إذا في أبديت». Monday and Thursday at 10:30 Dubai (moved to the next day if Marsha is off),
 * Sheikha sends Marsha the unpaid invoices and asks which were paid. Companies get no automatic
 * reminders; Marsha follows them herself.
 */
import { pool } from '../db/pool.js';

const DAYS = [1, 4]; // Mon, Thu (Dubai)

export function invoiceDigestDue(now: Date, marshaOffToday: boolean, lastSentDay: string | null): boolean {
  const d = new Date(now.getTime() + 4 * 3600 * 1000);
  const day = d.toISOString().slice(0, 10);
  if (lastSentDay === day) return false;
  if (d.getUTCHours() < 10 || (d.getUTCHours() === 10 && d.getUTCMinutes() < 30) || d.getUTCHours() >= 18) return false;
  if (marshaOffToday) return false;
  // The latest planned day (Mon or Thu) up to today. It is owed until a digest
  // goes out on or after it, so a missed one (Marsha off two days running, a
  // failed send) goes on her next working day instead of being dropped until the
  // next planned day. The old rule only tried "the day after", so e.g. a Thursday
  // missed because Marsha was off Thursday AND Friday was never sent. A catch-up
  // waits when tomorrow is a planned day anyway (twice a week, never back to back).
  if (!DAYS.includes(d.getUTCDay()) && DAYS.includes((d.getUTCDay() + 1) % 7)) return false;
  for (let back = 0; back < 7; back++) {
    const cand = new Date(d.getTime() - back * 86_400_000);
    if (!DAYS.includes(cand.getUTCDay())) continue;
    const planned = cand.toISOString().slice(0, 10);
    return !lastSentDay || lastSentDay < planned;
  }
  return false;
}

export function invoiceDigestText(rows: Array<{ number: string; customer: string; balance: number; due: string | null; daysLate: number | null }>): string {
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const late = rows.filter((r) => (r.daysLate ?? 0) > 0);
  const line = (r: typeof rows[number]) => `• #${r.number} ${r.customer}: AED ${fmt(r.balance)}${r.daysLate && r.daysLate > 0 ? ` (${r.daysLate} days late)` : r.due ? ` (due ${r.due})` : ' (no due date)'}`;
  return [
    `🧾 Unpaid invoices (${rows.length}, AED ${fmt(total)}${late.length ? `, ${late.length} late` : ''}):`,
    ...rows.map(line),
    '',
    'Which of these are paid now? Reply with the numbers (e.g. "1655 paid") and I\'ll update the system. Any update on the others?',
  ].join('\n');
}

export async function sweepInvoiceDigest(now = new Date()): Promise<boolean> {
  const last = await pool.query<{ v: string }>(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'invoice_digest_day'`).catch(() => ({ rows: [] as { v: string }[] }));
  const { marshaOff } = await import('./staffDays.js');
  const off = (await marshaOff().catch(() => ({ off: false }))).off;
  if (!invoiceDigestDue(now, off, last.rows[0]?.v ?? null)) return false;
  const r = await pool.query<{ number: string; customer: string; balance: string; due: string | null; days_late: number | null }>(
    `SELECT number, customer_name AS customer, (total_fils - amount_paid_fils) / 100.0 AS balance,
            to_char(due_date, 'DD Mon') AS due,
            -- Audit 11 Dec: no due date → due 7 days after the issue date (INVOICE_DEFAULT_TERM_DAYS), so it can be late.
            ((now() AT TIME ZONE 'Asia/Dubai')::date - COALESCE(due_date, issue_date + 7))::int AS days_late
       FROM finance_invoices WHERE total_fils > amount_paid_fils AND COALESCE(status, '') NOT IN ('void', 'cancelled')
      ORDER BY due_date NULLS LAST, number`);
  const day = new Date(now.getTime() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  const stamp = () => pool.query(`INSERT INTO settings (key, value) VALUES ('invoice_digest_day', to_jsonb($1::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [day]);
  if (!r.rowCount) { await stamp(); return false; }
  const body = invoiceDigestText(r.rows.map((x) => ({ number: x.number, customer: x.customer, balance: Number(x.balance), due: x.due, daysLate: x.days_late })));
  const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
  const { COMPANY } = await import('./sheikha.js');
  const s = await sendWhatsAppText({ to: COMPANY, body: body.slice(0, 3800), fromStaff: true, allowCompanyPhone: true }).catch(() => ({ ok: false }));
  // Stamp only a digest that went out: a failed send is tried again on the next
  // sweep (the day used to be stamped first, so one WhatsApp error lost it).
  if (s.ok) await stamp();
  return s.ok;
}
