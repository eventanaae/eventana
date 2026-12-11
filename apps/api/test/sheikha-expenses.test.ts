/** Owner, 11 Dec: Sheikha reads expense receipts sent on WhatsApp and saves them (or asks what she can't read). */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { expenseAction, sameSupplier, expenseDraftsText } from '../src/domain/sheikhaExpenses.js';

const k = () => randomBytes(3).toString('hex').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
async function photo(caption: string | null = null): Promise<string> {
  const id = `wamid.test-${randomBytes(6).toString('hex')}`;
  const r = await pool.query<{ id: string }>(`INSERT INTO wa_media (wa_message_id, phone, line, kind, media_id, mime, caption, url)
      VALUES ($1,'971564500777','meta','image','m1','image/jpeg',$2,$3) RETURNING id::text`, [id, caption, `https://res.cloudinary.com/test/${id}.jpg`]);
  return `P${r.rows[0]!.id}`;
}
const lastDraft = async () => (await pool.query<{ id: string }>(`SELECT id::text FROM sheikha_expense_drafts ORDER BY sheikha_expense_drafts.id DESC LIMIT 1`)).rows[0]!.id;

describe('Sheikha expense receipts', () => {
  it('known supplier: category from past expenses, saved with invoice no., VAT, items and photo; the confirmation line', async () => {
    const s = k();
    await pool.query(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on) VALUES ('Balloons','old',5000,$1,'2026-11-01')`, [`Party Time ${s} Trading LLC`]);
    const p = await photo();
    const line = await expenseAction({ type: 'save_expense', photo: p, kind: 'purchase', supplier: `PARTY TIME ${s} TRADING`, invoiceNumber: 'INV-77',
      date: '2001-02-03', totalAED: 316.55, vatAED: 15.07, items: [{ name: 'Foil balloon', qty: 10, unitAED: 25 }, { name: 'Helium', qty: 1, unitAED: 51.48 }] });
    expect(line).toBe(`✅ Saved invoice #INV-77 — PARTY TIME ${s} TRADING — AED 316.55 (VAT 15.07) — Foil balloon ×10, Helium — category Balloons.`);
    const e = (await pool.query(`SELECT * FROM expenses WHERE vendor = $1`, [`PARTY TIME ${s} TRADING`])).rows[0];
    expect(e.category).toBe('Balloons');
    expect(e.ref_no).toBe('INV-77');
    expect(Number(e.amount_fils)).toBe(31655);
    expect(Number(e.tax_fils)).toBe(1507);
    expect(e.extra_charges.vatFils).toBe(1507);
    expect(e.line_items).toHaveLength(2);
    expect(e.receipt_url).toMatch(/^https:\/\/res\.cloudinary/);
    const o = (await pool.query(`SELECT invoice_number, total_fils FROM receipt_ocr WHERE expense_id = $1`, [e.id])).rows[0];
    expect(o.invoice_number).toBe('INV-77');

    // Duplicate: the same supplier + invoice number is not saved twice (another photo of it).
    const again = await expenseAction({ type: 'save_expense', photo: await photo(), supplier: `Party Time ${s}`, invoiceNumber: 'inv 77', totalAED: 316.55, date: '2001-02-03' });
    expect(again).toContain(`expense ${e.id}`);
    expect(again).toMatch(/Already saved/);
    // Same amount + date + supplier, no invoice number.
    const again2 = await expenseAction({ type: 'save_expense', photo: await photo(), supplier: `Party Time ${s} Trading`, noInvoiceNumber: true, totalAED: '316.55', date: '2001-02-03' });
    expect(again2).toContain(`expense ${e.id}`);
    expect((await pool.query(`SELECT count(*)::int n FROM expenses WHERE vendor ILIKE $1`, [`%party time ${s}%`])).rows[0].n).toBe(2); // the old one + the new one
  });

  it('new supplier: asks Marsha with a suggestion, saves after she confirms, and remembers the category', async () => {
    const s = k();
    const line = await expenseAction({ type: 'save_expense', photo: await photo(), supplier: `Zahra ${s} Decor`, location: 'Al Quoz', invoiceNumber: 'A-1',
      date: '2001-03-04', totalAED: 120, vatAED: 5.71, items: [{ name: 'Ribbon', qty: 2 }], categorySuggestion: 'Decor' });
    expect(line).toContain(`New supplier «Zahra ${s} Decor» (Al Quoz, Ribbon ×2). I suggest category «Decor». Is that right?`);
    expect((await pool.query(`SELECT count(*)::int n FROM expenses WHERE vendor = $1`, [`Zahra ${s} Decor`])).rows[0].n).toBe(0);
    expect(await expenseDraftsText()).toContain(`Zahra ${s} Decor`);
    const draft = await lastDraft();
    const done = await expenseAction({ type: 'answer_expense', draft: `E${draft}`, category: 'Supplies/Purchase' });
    expect(done).toMatch(/^✅ Saved invoice #A-1 — Zahra .* — category Supplies\/Purchase\.$/);
    expect((await pool.query(`SELECT default_category FROM suppliers WHERE name = $1`, [`Zahra ${s} Decor`])).rows[0].default_category).toBe('Supplies/Purchase');
    // Next time: no question, the supplier's default is used.
    const next = await expenseAction({ type: 'save_expense', photo: await photo(), supplier: `ZAHRA ${s} DECOR`, invoiceNumber: 'A-2', date: '2001-03-05', totalAED: 80 });
    expect(next).toContain('category Supplies/Purchase');
  });

  it('unreadable amount or invoice number: asks the sender, never guesses', async () => {
    const s = k();
    await pool.query(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on) VALUES ('Flowers','old',5000,$1,'2026-11-01')`, [`Rose ${s} Flowers`]);
    const line = await expenseAction({ type: 'save_expense', photo: await photo(), supplier: `Rose ${s} Flowers`, totalAED: null, invoiceNumber: null, date: '2001-04-05' });
    expect(line).toContain("I can't read the total amount");
    expect(line).toContain("I can't read the invoice number");
    expect(line).not.toContain('New supplier');
    expect((await pool.query(`SELECT count(*)::int n FROM expenses WHERE vendor = $1 AND spent_on = '2001-04-05'`, [`Rose ${s} Flowers`])).rows[0].n).toBe(0);
    const draft = await lastDraft();
    const half = await expenseAction({ type: 'answer_expense', draft: `E${draft}`, totalAED: 45 });
    expect(half).toContain('invoice number');
    const done = await expenseAction({ type: 'answer_expense', draft: `E${draft}`, noInvoiceNumber: true });
    expect(done).toBe(`✅ Saved receipt (no invoice number) — Rose ${s} Flowers — AED 45 — category Flowers.`);
  });

  it('bank transfer screenshot closes the waiting bank row, recorded like the other transfers; a party in the caption is linked', async () => {
    const s = k();
    await pool.query(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on) VALUES ('Shipping and Delivery','To Majeed',9000,$1,'2026-11-01')`, [`To Abdul ${s} Majeed`]);
    const b = await pool.query<{ id: string }>(`INSERT INTO bank_transactions (posted_on, amount_fils, direction, merchant, source, dedupe_key, status)
        VALUES ('2001-05-06', 95000, 'debit', $1, 'zoho', $2, 'pending') RETURNING id::text`, [`To ABDUL ${s.toUpperCase()} MAJEED`, `test-exp-${s}`]);
    const tag = randomBytes(4).toString('hex').toUpperCase();
    const ev = `EV-2001-${String(Math.floor(10000 + Math.random() * 89999))}`;
    await pool.query(`INSERT INTO customers (id, name, phone) VALUES ($1, 'QA Test', '0501234567')`, [`CUST-EX${tag}`]);
    await pool.query(`INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote) VALUES ($1,'booking',$2,'paid',350000,'{}'::jsonb,'{}'::jsonb)`, [`ORD-EX${tag}`, `CUST-EX${tag}`]);
    await pool.query(`INSERT INTO events (id, order_id, customer_id, celebration_type, event_date, start_time, base_end_time, emirate, address, map_lat, map_lng)
       VALUES ($1,$2,$3,'kids', (now() AT TIME ZONE 'Asia/Dubai')::date + 30, '16:00','20:00','dubai','{}'::jsonb, 25.2, 55.3)`, [ev, `ORD-EX${tag}`, `CUST-EX${tag}`]);
    const line = await expenseAction({ type: 'save_expense', photo: await photo(`paid Majeed for ${ev}`), kind: 'transfer', recipient: `Abdul ${s} Majeed`, supplier: 'ADIB', date: '2001-05-06', totalAED: 950 });
    expect(line).toContain('✅ Saved transfer');
    expect(line).toContain('category Shipping and Delivery');
    const row = (await pool.query(`SELECT status, expense_id FROM bank_transactions WHERE id = $1`, [b.rows[0]!.id])).rows[0];
    expect(row.status).toBe('approved');
    const e = (await pool.query(`SELECT category, source, receipt_url, event_id FROM expenses WHERE id = $1`, [row.expense_id])).rows[0];
    expect(e.category).toBe('Shipping and Delivery');
    expect(e.source).toBe('bank');
    expect(e.receipt_url).toBeTruthy();
    expect(e.event_id).toBe(ev);
  });

  it('supplier names match across suffixes and case', () => {
    expect(sameSupplier('Party Time Trading LLC', 'PARTY TIME')).toBe(true);
    expect(sameSupplier('To ABDUL MAJEED', 'Abdul Majeed')).toBe(true);
    expect(sameSupplier('Union Coop', 'Lulu Hypermarket')).toBe(false);
  });
});
