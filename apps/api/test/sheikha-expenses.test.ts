/**
 * Owner, 11-12 Dec: Sheikha (and Shamma for the owner) read expense receipts sent on WhatsApp with #bill and save them:
 * bank first (the receipt goes on its bank row), asked when unreadable / new supplier / not in the bank.
 * Includes the independent review's probes (12 Dec), turned into real checks.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import {
  expenseAction, sameSupplier, supplierKey, expenseDraftsText, isBillTag, processBill, sweepExpenseDrafts, bankNameMatch, toFils, parseReceiptDate,
} from '../src/domain/sheikhaExpenses.js';
import { parseInbound } from '../src/integrations/whatsapp.js';
import { imagesFor } from '../src/integrations/waMedia.js';
import { mediaBlock } from '../src/integrations/anthropic.js';

const k = () => randomBytes(3).toString('hex').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
/** A date n days from today (Dubai). */
const day = (n = 0) => new Date(Date.now() + 4 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
async function photo(caption: string | null = null, phone = '971564500777', ext = 'jpg'): Promise<string> {
  const id = `wamid.test-${randomBytes(6).toString('hex')}`;
  const r = await pool.query<{ id: string }>(`INSERT INTO wa_media (wa_message_id, phone, line, kind, media_id, mime, caption, url)
      VALUES ($1,$2,'meta',$3,'m1',$4,$5,$6) RETURNING id::text`, [id, phone, ext === 'pdf' ? 'document' : 'image', ext === 'pdf' ? 'application/pdf' : 'image/jpeg', caption, `https://res.cloudinary.com/test/${id}.${ext}`]);
  return r.rows[0]!.id;
}
/** Marsha (or the owner) sends a file with #bill; `read` is what the reader sees on it. */
async function bill(read: Record<string, unknown> | null, opts: { caption?: string; audience?: 'marsha' | 'owner'; phone?: string; mediaId?: string } = {}): Promise<string> {
  const caption = opts.caption ?? '#bill';
  const mediaId = opts.mediaId ?? await photo(caption, opts.phone ?? (opts.audience === 'owner' ? '971566069616' : '971564500777'));
  return processBill({ mediaId, file: { mime: 'image/jpeg', data: 'x' }, caption, audience: opts.audience ?? 'marsha', senderLast9: opts.audience === 'owner' ? '566069616' : '564500777', reader: async () => (read ? { vatAED: 0, ...read } : read) }); // the reader always answers the VAT (0 = none printed)
}
async function bankRow(merchant: string, fils: number, date: string): Promise<string> {
  const r = await pool.query<{ id: string }>(`INSERT INTO bank_transactions (posted_on, amount_fils, direction, merchant, source, dedupe_key, status)
      VALUES ($1, $2, 'debit', $3, 'zoho', $4, 'pending') RETURNING id::text`, [date, fils, merchant, `test-exp-${randomBytes(5).toString('hex')}`]);
  return r.rows[0]!.id;
}
const past = (vendor: string, category: string) =>
  pool.query(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on) VALUES ($1,'old-exp-test',5000,$2,(now() AT TIME ZONE 'Asia/Dubai')::date - 60)`, [category, vendor]);

// The test database is kept between runs: this file's own leftovers (receipts, bank lines) are cleared first, so an
// earlier run's «Party Time …» bank line can't make a second fit.
beforeAll(async () => {
  await pool.query(`DELETE FROM expenses WHERE description = 'old-exp-test' OR note = 'test-exp' OR recorded_by LIKE 'Sheikha%' OR receipt_url LIKE 'https://res.cloudinary.com/test/%'
      OR id IN (SELECT expense_id FROM bank_transactions WHERE dedupe_key LIKE 'test-exp-%' AND expense_id IS NOT NULL)`);
  // (review probes leave bank lines in the same test database too)
  await pool.query(`DELETE FROM bank_transactions WHERE dedupe_key LIKE ANY ('{test-exp-%,r2-%,rev2-%,rev-%}')`);
  await pool.query(`DELETE FROM sheikha_expense_drafts`).catch(() => {});
});
const lastDraft = async () => (await pool.query<{ id: string }>(`SELECT id::text FROM sheikha_expense_drafts ORDER BY sheikha_expense_drafts.id DESC LIMIT 1`)).rows[0]!.id;
const n = async (sql: string, p: unknown[]) => (await pool.query(sql, p)).rows[0].n as number;
async function party(customer: string): Promise<string> {
  const tag = randomBytes(4).toString('hex').toUpperCase();
  const ev = `EV-2001-${String(Math.floor(10000 + Math.random() * 89999))}`;
  await pool.query(`INSERT INTO customers (id, name, phone) VALUES ($1, $2, '0501234567')`, [`CUST-EX${tag}`, customer]);
  await pool.query(`INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote) VALUES ($1,'booking',$2,'paid',350000,'{}'::jsonb,'{}'::jsonb)`, [`ORD-EX${tag}`, `CUST-EX${tag}`]);
  await pool.query(`INSERT INTO events (id, order_id, customer_id, celebration_type, event_date, start_time, base_end_time, emirate, address, map_lat, map_lng)
     VALUES ($1,$2,$3,'kids', (now() AT TIME ZONE 'Asia/Dubai')::date + 30, '16:00','20:00','dubai','{}'::jsonb, 25.2, 55.3)`, [ev, `ORD-EX${tag}`, `CUST-EX${tag}`]);
  return ev;
}

describe('Sheikha expense receipts (#bill, bank first)', () => {
  it('known supplier is put on its waiting bank row (same supplier + amount, bank date after the invoice); confirmation line; duplicates', async () => {
    const s = k();
    await past(`Party Time ${s} Trading LLC`, 'Balloons');
    await bankRow(`Party Time ${s} Trading`, 99999, day(-3)); // another amount: not this one
    const bank = await bankRow(`POS PARTY TIME ${s.toUpperCase()} TRADING DXB`, 31655, day(-2));
    const line = await bill({ kind: 'purchase', supplier: `PARTY TIME ${s} TRADING`, invoiceNumber: 'INV-77', date: day(-4), totalAED: 316.55, vatAED: 15.07,
      items: [{ name: 'Foil balloon', qty: 10, unitAED: 25 }, { name: 'Helium', qty: 1, unitAED: 51.48 }] });
    expect(line).toBe(`✅ Saved invoice #INV-77 — PARTY TIME ${s} TRADING — AED 316.55 (VAT 15.07) — Foil balloon ×10, Helium — category Balloons.`);
    const b = (await pool.query(`SELECT status, expense_id FROM bank_transactions WHERE id = $1`, [bank])).rows[0];
    expect(b.status).toBe('approved');
    const e = (await pool.query(`SELECT * FROM expenses WHERE id = $1`, [b.expense_id])).rows[0];
    expect(e.source).toBe('bank');
    expect(e.category).toBe('Balloons');
    expect(e.ref_no).toBe('INV-77');
    expect(Number(e.amount_fils)).toBe(31655);
    expect(Number(e.tax_fils)).toBe(1507);
    expect(e.extra_charges.vatFils).toBe(1507);
    expect(e.line_items).toHaveLength(2);
    expect(e.receipt_url).toMatch(/^https:\/\/res\.cloudinary/);
    expect((await pool.query(`SELECT invoice_number FROM receipt_ocr WHERE expense_id = $1`, [e.id])).rows[0].invoice_number).toBe('INV-77');
    // Another photo of the same invoice: not saved twice.
    const again = await bill({ supplier: `Party Time ${s} Trading`, invoiceNumber: 'inv 77', totalAED: 316.55, date: day(-4) });
    expect(again).toMatch(/Already saved/);
    expect(again).toContain(`expense ${e.id}`);
  });

  it('a bank expense already APPROVED without a receipt (bank date 1 day after) gets the receipt, no second expense', async () => {
    const s = k();
    await past(`Union ${s} Coop`, 'Supplies/Purchase');
    const ex = (await pool.query<{ id: string }>(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on, source, note)
        VALUES ('Supplies/Purchase', $1, 12000, $1, $2, 'bank', 'test-exp') RETURNING id::text`, [`UNION ${s.toUpperCase()} COOP`, day(-1)])).rows[0]!.id;
    const line = await bill({ supplier: `Union ${s} Coop`, invoiceNumber: 'U-9', date: day(-2), totalAED: 120, vatAED: 5.71 });
    expect(line).toMatch(/^✅ Saved invoice #U-9/);
    const e = (await pool.query(`SELECT ref_no, receipt_url, tax_fils FROM expenses WHERE id = $1`, [ex])).rows[0];
    expect(e.ref_no).toBe('U-9');
    expect(e.receipt_url).toBeTruthy();
    expect(Number(e.tax_fils)).toBe(571);
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor ILIKE $1 AND amount_fils = 12000`, [`%${s}%`])).toBe(1);
  });

  it('new supplier: asked with a suggestion; not in the bank → nothing saved, asked how it was paid; cash → saved; category remembered', async () => {
    const s = k();
    const line = await bill({ supplier: `Zahra ${s} Decor`, location: 'Al Quoz', invoiceNumber: 'A-1', date: day(-1), totalAED: 120, vatAED: 5.71, items: [{ name: 'Ribbon', qty: 2 }], categorySuggestion: 'Decor' });
    expect(line).toContain(`New supplier «Zahra ${s} Decor» (Al Quoz, Ribbon ×2). I suggest category «Decor». Is that right?`);
    expect(await expenseDraftsText()).toContain(`Zahra ${s} Decor`);
    const draft = await lastDraft();
    const nb = await expenseAction({ type: 'answer_expense', draft: `E${draft}`, category: 'Supplies/Purchase' });
    expect(nb).toBe(`⚠️ Invoice #A-1 — Zahra ${s} Decor — AED 120 is not reflected in the bank yet. Was it paid in cash/card from another account, or not paid yet? (If it was the company card, it will show in the bank and I'll match it then.)`);
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor = $1`, [`Zahra ${s} Decor`])).toBe(0);
    expect((await pool.query(`SELECT status FROM sheikha_expense_drafts WHERE id = $1`, [draft])).rows[0].status).toBe('awaiting_bank');
    expect(await expenseAction({ type: 'answer_expense', draft: `E${draft}`, paidWith: 'not_paid' })).toMatch(/keep checking the bank/);
    const done = await expenseAction({ type: 'answer_expense', draft: `E${draft}`, paidWith: 'cash' });
    expect(done).toMatch(/^✅ Saved invoice #A-1 — Zahra .* — category Supplies\/Purchase\.$/);
    expect((await pool.query(`SELECT payment_method FROM expenses WHERE vendor = $1`, [`Zahra ${s} Decor`])).rows[0].payment_method).toBe('cash');
    expect((await pool.query(`SELECT default_category FROM suppliers WHERE name = $1`, [`Zahra ${s} Decor`])).rows[0].default_category).toBe('Supplies/Purchase');
    const next = await bill({ supplier: `ZAHRA ${s} DECOR`, invoiceNumber: 'A-2', date: day(-1), totalAED: 80, paidWith: 'card' });
    expect(next).toContain('category Supplies/Purchase');
  });

  it('new supplier with no suggestion from the reader: «yes» to the stored fallback finishes it (no loop)', async () => {
    const s = k();
    const l1 = await bill({ supplier: `Fresh ${s} Co`, invoiceNumber: 'N-1', totalAED: 60, date: day(-1), paidWith: 'cash' });
    expect(l1).toContain('I suggest category «Supplies/Purchase»');
    const l2 = await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, confirm: 'yes' });
    expect(l2).toMatch(/^✅ Saved invoice #N-1 .* category Supplies\/Purchase\.$/);
  });

  it('unreadable amount / invoice no. / date: asked, never guessed; waits for the bank and the sweep saves it when the row arrives', async () => {
    const s = k();
    await past(`Rose ${s} Flowers`, 'Flowers');
    const line = await bill({ supplier: `Rose ${s} Flowers`, totalAED: null, invoiceNumber: null, date: null });
    expect(line).toContain("I can't read the total amount");
    expect(line).toContain("I can't read the invoice number");
    expect(line).toContain("I can't read the invoice date");
    expect(line).not.toContain('New supplier');
    const draft = await lastDraft();
    expect(await expenseAction({ type: 'answer_expense', draft: `E${draft}`, totalAED: 45, date: day(-1) })).toContain('invoice number');
    expect(await expenseAction({ type: 'answer_expense', draft: `E${draft}`, noInvoiceNumber: true })).toMatch(/not reflected in the bank yet/);
    expect((await sweepExpenseDrafts(async () => {})).join('\n')).not.toContain(`Rose ${s}`);
    await bankRow(`ROSE ${s.toUpperCase()} FLOWERS LLC`, 4500, day(0));
    const sent: string[] = [];
    const out = await sweepExpenseDrafts(async (_a, t) => { sent.push(t); });
    expect(out.join('\n')).toContain(`✅ Saved receipt (no invoice number) — Rose ${s} Flowers — AED 45 — category Flowers.`);
    expect(sent.join('\n')).toContain('It showed in the bank now');
    expect((await pool.query(`SELECT status FROM sheikha_expense_drafts WHERE id = $1`, [draft])).rows[0].status).toBe('saved');
  });

  it('bank transfer goes on the bank row of THAT person; a short EV number in the caption links the party', async () => {
    const s = k();
    await past(`To Abdul ${s} Majeed`, 'Shipping and Delivery');
    await bankRow(`To SOMEONE ELSE ${s}`, 95000, day(-1)); // same amount, another person
    const b = await bankRow(`To ABDUL ${s.toUpperCase()} MAJEED`, 95000, day(-1));
    const ev = await party(`QA ${s}`);
    const line = await bill({ kind: 'transfer', recipient: `Abdul ${s} Majeed`, supplier: 'ADIB', date: day(-1), totalAED: 950 }, { caption: `#bill Majeed EV-${ev.split('-')[2]}` });
    expect(line).toContain('✅ Saved transfer');
    expect(line).toContain('category Shipping and Delivery');
    expect(line).toContain(ev);
    const row = (await pool.query(`SELECT status, expense_id FROM bank_transactions WHERE id = $1`, [b])).rows[0];
    expect(row.status).toBe('approved');
    expect((await pool.query(`SELECT event_id FROM expenses WHERE id = $1`, [row.expense_id])).rows[0].event_id).toBe(ev);
    // «Mohammed» with two bank rows to two different Mohammeds: no guess, it waits.
    const t = k();
    await bankRow(`To Mohammed ${t} Khan`, 40000, day(-1)); await bankRow(`To Mohammed ${t} Ali`, 40000, day(0));
    await past(`To Mohammed ${t} Ali`, 'Part Timers');
    expect(await bill({ kind: 'transfer', recipient: `Mohammed ${t}`, totalAED: 400, date: day(-1) }, { caption: '#bill' })).not.toMatch(/^✅/);
  });

  it('#bill PDF with a project name: read from the file (as a document), linked to that project\'s only event', async () => {
    const s = k();
    const ev = await party(`Dubai TV ${s}`);
    await past(`Studio ${s} Rentals`, 'Equipment');
    await bankRow(`STUDIO ${s.toUpperCase()} RENTALS`, 210000, day(0));
    const mediaId = await photo(`#bill Dubai TV ${s}`, '971564500777', 'pdf');
    let seenMime = '';
    const line = await processBill({ mediaId, file: { mime: 'application/pdf', data: 'JVBERi0=' }, caption: `#bill Dubai TV ${s}`, audience: 'marsha', senderLast9: '564500777',
      reader: async (f) => { seenMime = f.mime; return { kind: 'purchase', supplier: `Studio ${s} Rentals`, invoiceNumber: 'SR-5', date: day(-1), totalAED: 2100, vatAED: 100, items: [{ name: 'Lights', qty: 1, unitAED: 2000 }], project: `Dubai TV ${s}` }; } });
    expect(seenMime).toBe('application/pdf');
    expect(line).toBe(`✅ Saved invoice #SR-5 — Studio ${s} Rentals — AED 2,100 (VAT 100) — Lights — category Equipment — for ${ev}.`);
    expect((await pool.query(`SELECT event_id FROM expenses WHERE ref_no = 'SR-5' AND vendor ILIKE $1`, [`%${s}%`])).rows[0].event_id).toBe(ev);
    // The chat AI saving the same file again (her message has #bill) is ignored: no second line, no second expense.
    expect(await expenseAction({ type: 'save_expense', photo: `P${mediaId}` }, { text: '#bill' })).toBe('');
  });

  it('owner via Shamma: Gulf Arabic, project without an event kept as its invoice label, new supplier asked, not-in-bank asked in Arabic', async () => {
    const s = k();
    const num = `9${String(Math.floor(Math.random() * 1e8))}`;
    await pool.query(`INSERT INTO finance_invoices (number, customer_name) VALUES ($1, $2)`, [num, `Channel ${s} Tv`]);
    await bankRow(`CATERING ${s.toUpperCase()} KITCHEN`, 52500, day(0));
    const q = await bill({ kind: 'purchase', supplier: `Catering ${s} Kitchen`, invoiceNumber: 'CK-1', date: day(-1), totalAED: 525, vatAED: 25, items: [{ name: 'Sandwich', qty: 50 }], categorySuggestion: 'Meals and Entertainment', project: `Channel ${s}` },
      { audience: 'owner', caption: `#bill Channel ${s}` });
    expect(q).toContain(`🆕 مورد يديد «Catering ${s} Kitchen»`);
    expect(q).toContain('أقترح الكاتيجوري «Meals and Entertainment»، صح؟');
    expect(await expenseDraftsText('owner')).toContain(`Catering ${s} Kitchen`);
    expect(await expenseDraftsText('marsha')).not.toContain(`Catering ${s} Kitchen`);
    const done = await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, confirm: 'yes' }, { audience: 'owner' });
    expect(done).toBe(`✅ خزنت فاتورة رقم CK-1 — Catering ${s} Kitchen — 525 درهم (ضريبة 25) — Sandwich ×50 — الكاتيجوري Meals and Entertainment — على Channel ${s} Tv (invoice #${num})`);
    expect((await pool.query(`SELECT project FROM expenses WHERE ref_no = 'CK-1' AND vendor ILIKE $1`, [`%${s}%`])).rows[0].project).toBe(`Channel ${s} Tv (invoice #${num})`);
    const nb = await bill({ kind: 'purchase', supplier: `Catering ${s} Kitchen`, invoiceNumber: 'CK-2', date: day(-1), totalAED: 99, items: [] }, { audience: 'owner' });
    expect(nb).toBe(`⚠️ فاتورة رقم CK-2 — Catering ${s} Kitchen — 99 درهم ما طلعت في البنك للحين. دفعتوها كاش / بطاقة من حساب ثاني، ولا للحين ما انصرفت؟ (إذا بطاقة الشركة، بتطلع في البنك وأربطها أول ما تطلع.)`);
  });

  it('a project name with several events is asked; the answer links it. An EV that does not exist is asked, never claimed', async () => {
    const s = k();
    const e1 = await party(`Big Show ${s}`); const e2 = await party(`Big Show ${s}`);
    await past(`Cloth ${s} House`, 'Fabric');
    const line = await bill({ supplier: `Cloth ${s} House`, invoiceNumber: 'C-1', date: day(-1), totalAED: 70, project: `Big Show ${s}`, paidWith: 'cash' });
    expect(line).toContain(`«Big Show ${s}» has more than one event`);
    expect(line).toContain(e1); expect(line).toContain(e2);
    expect(await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, eventId: e2 })).toContain(`for ${e2}`);
    const t = k();
    await past(`Evx ${t}`, 'Decor');
    const l2 = await bill({ supplier: `Evx ${t}`, invoiceNumber: 'E-1', totalAED: 12, date: day(-1), paidWith: 'cash' }, { caption: '#bill for EV-2026-99999' });
    expect(l2).toContain("I can't find EV-2026-99999");
    expect(l2).not.toMatch(/^✅/);
    expect(await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, eventId: 'general' })).toMatch(/^✅ Saved invoice #E-1 .*category Decor\.$/);
  });
});

describe('review 12 Dec: what must never happen', () => {
  it('PDF reaches the model as a document; a document caption is kept in the message text', () => {
    const body = { entry: [{ changes: [{ value: { metadata: { phone_number_id: 'x' }, contacts: [], messages: [{
      from: '971564500777', id: 'wamid.pdf1', timestamp: '1797000000', type: 'document',
      document: { id: 'MEDIA1', mime_type: 'application/pdf', filename: 'INV-881.pdf', caption: '#bill EV-2026-0318' } }] } }] }] };
    const [m] = parseInbound(body);
    expect(m!.text).toContain('#bill EV-2026-0318');
    const pdf = imagesFor({ fetched: { bytes: new TextEncoder().encode('%PDF-1.4'), mime: 'application/pdf' } });
    expect(pdf).toHaveLength(1);
    expect(mediaBlock(pdf[0]!)).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
    expect(mediaBlock({ mime: 'image/jpeg', data: 'x' })).toMatchObject({ type: 'image' });
  });

  it('without #bill nothing is saved, even if the chat AI asks for it (a design photo); with #bill the file is re-read, not the AI\'s words', async () => {
    const s = k();
    await past(`Print ${s} Hub`, 'Printing');
    const id = await photo('design for Salama');
    expect(await expenseAction({ type: 'save_expense', photo: `P${id}`, supplier: `Print ${s} Hub`, invoiceNumber: 'D-1', totalAED: 250, date: day(-1) }, { text: 'design for Salama' })).toBe('');
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor = $1 AND ref_no = 'D-1'`, [`Print ${s} Hub`])).toBe(0);
    // With #bill: the code reads the file itself (no API key in tests → it says it couldn't read, nothing from the AI's words).
    expect(await expenseAction({ type: 'save_expense', photo: `P${id}`, supplier: `Print ${s} Hub`, totalAED: 250 }, { text: '#bill' })).toMatch(/couldn't (read|open)/);
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor = $1 AND ref_no = 'D-1'`, [`Print ${s} Hub`])).toBe(0);
  });

  it('a customer\'s photo is never an expense; a transfer to our own account is refused', async () => {
    const s = k();
    await past(`Cust ${s} Shop`, 'Decor');
    expect(await bill({ supplier: `Cust ${s} Shop`, invoiceNumber: 'C-9', totalAED: 1500, date: day(-1), paidWith: 'cash' }, { phone: '971501112233' })).toBe('');
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor = $1 AND ref_no = 'C-9'`, [`Cust ${s} Shop`])).toBe(0);
    expect(await bill({ kind: 'transfer', recipient: 'Eventana Events', totalAED: 1750, date: day(-1) })).toMatch(/own account/);
  });

  it('an unrelated bank row with the same amount is never closed (etisalat 30.11 vs a flower receipt)', async () => {
    const s = k();
    const b = await bankRow('etisalat Digital App', 3011, day(-1));
    await past(`Rosy ${s}`, 'Flowers');
    const line = await bill({ supplier: `Rosy ${s}`, invoiceNumber: 'R-3', totalAED: 30.11, date: day(-1) });
    expect(line).toMatch(/not reflected in the bank yet/);
    expect((await pool.query(`SELECT status FROM bank_transactions WHERE id = $1`, [b])).rows[0].status).toBe('pending');
  });

  it('supplier names: same words only; never an empty key', () => {
    expect(sameSupplier('Noor Trading LLC', 'Al Noor Balloons')).toBe(false);
    expect(sameSupplier('Star Trading', 'Star Gifts Trading')).toBe(false);
    expect(sameSupplier('Party Time Trading LLC', 'PARTY TIME')).toBe(true);
    expect(sameSupplier('To ABDUL MAJEED', 'Abdul Majeed')).toBe(true);
    expect(sameSupplier('Union Coop', 'Lulu Hypermarket')).toBe(false);
    expect(supplierKey('Dubai Trading LLC')).not.toBe('');
    expect(supplierKey('General Trading Co')).not.toBe('');
    expect(sameSupplier('Dubai Trading LLC', 'General Trading Co')).toBe(false);
    expect(bankNameMatch('POS UNION COOP AL WARQA 2', 'Union Coop')).toBe(true);
    expect(bankNameMatch('POS AL NOOR BALLOONS', 'Noor Trading')).toBe(true); // bank lines only: same amount + dates too
    expect(bankNameMatch('ETISALAT DIGITAL', 'Rosy Flowers')).toBe(false);
  });

  it('two invoices with different numbers, same supplier / amount / day: both saved; two files in a row stay two receipts', async () => {
    const s = k();
    await past(`Helium ${s}`, 'Balloons');
    const a = await bill({ supplier: `Helium ${s}`, invoiceNumber: 'H-1', totalAED: 50, date: day(-1), paidWith: 'card' });
    const b = await bill({ supplier: `Helium ${s}`, invoiceNumber: 'H-2', totalAED: 50, date: day(-1), paidWith: 'card' });
    expect(a).toMatch(/^✅ Saved invoice #H-1/); expect(b).toMatch(/^✅ Saved invoice #H-2/);
    const rows = (await pool.query(`SELECT ref_no, receipt_url FROM expenses WHERE vendor = $1 AND amount_fils = 5000 AND ref_no IS NOT NULL ORDER BY ref_no`, [`Helium ${s}`])).rows;
    expect(rows.map((r) => r.ref_no)).toEqual(['H-1', 'H-2']);
    expect(rows[0].receipt_url).not.toBe(rows[1].receipt_url);
  });

  it('two copies at the same time: saved once', async () => {
    const s = k();
    await past(`Race ${s}`, 'Decor');
    const r = await Promise.all([bill({ supplier: `Race ${s}`, invoiceNumber: 'RC-1', totalAED: 99, date: day(-1), paidWith: 'cash' }), bill({ supplier: `Race ${s}`, invoiceNumber: 'RC-1', totalAED: 99, date: day(-1), paidWith: 'cash' })]);
    expect(r.filter((x) => x.startsWith('✅'))).toHaveLength(1);
    expect(r.filter((x) => /Already saved/.test(x))).toHaveLength(1);
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE vendor = $1 AND ref_no = 'RC-1'`, [`Race ${s}`])).toBe(1);
  });

  it('amounts, currency, VAT and dates are checked, not guessed', async () => {
    expect(toFils('1.234,50')).toBe(123450);
    expect(toFils('1 234,50')).toBe(123450);
    expect(toFils('12,5')).toBe(1250);
    expect(toFils('AED 1,234.50')).toBe(123450);
    expect(toFils('-50')).toBeNull();
    expect(toFils(0)).toBeNull();
    expect(toFils(9_000_000)).toBeNull();
    expect(parseReceiptDate('03/04/2026')).toBe('2026-04-03'); // UAE: day first
    expect(parseReceiptDate('2026-4-3')).toBe('2026-04-03');
    expect(parseReceiptDate('31/02/2026')).toBeNull();
    const s = k();
    await past(`Canva ${s}`, 'Dues and Subscriptions');
    const usd = await bill({ supplier: `Canva ${s}`, invoiceNumber: '1', totalAED: 120, currency: 'USD', date: day(-1) });
    expect(usd).toContain('This invoice is in USD (120). How much AED was charged?');
    const vat = await bill({ supplier: `Canva ${s}`, invoiceNumber: '2', totalAED: 100, vatAED: 50, date: day(-1) });
    expect(vat).toContain("The VAT I read doesn't fit the total");
    const old = await bill({ supplier: `Canva ${s}`, invoiceNumber: '3', totalAED: 100, date: '2001-02-03' });
    expect(old).toContain("I can't read the invoice date (or it looks wrong)");
  });

  it('#bill tag', () => {
    for (const t of ['#bill', '#Bill Dubai TV', 'here #invoice', '#بل', '#فاتورة دبي']) expect(isBillTag(t), t).toBe(true);
    for (const t of ['bill', '#billing', 'my bill', '#بلاش']) expect(isBillTag(t), t).toBe(false);
  });
});

describe('review 2 (12 Dec)', () => {
  it('«card» answer: saved, then its bank line arrives → Ops approval refused as a double; the sweep closes it onto the SAME expense', async () => {
    const { approveBankTransaction } = await import('../src/domain/bankInbox.js');
    const s = k(); await past(`Late${s} Shop`, 'Decor');
    expect(await bill({ supplier: `Late${s} Shop`, invoiceNumber: `L-${s}`, totalAED: 210, date: day(-3) })).toMatch(/company card, it will show in the bank/);
    expect(await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, paidWith: 'card' })).toMatch(/^✅ Saved invoice/);
    const exp = (await pool.query<{ id: string }>(`SELECT id::text FROM expenses WHERE ref_no = $1`, [`L-${s}`])).rows[0]!.id;
    const b = await bankRow(`POS LATE${s.toUpperCase()} SHOP DXB`, 21000, day(-1));
    const r = await approveBankTransaction(b, {}, 'Marsha');
    expect(r).toEqual({ ok: false, reason: `duplicate_of_expense_${exp}` });
    const out = await sweepExpenseDrafts(async () => {}, { night: false });
    expect(out.join('\n')).toContain(`linked it to the same expense ${exp}, no second expense`);
    expect((await pool.query(`SELECT status, expense_id::text e FROM bank_transactions WHERE id = $1`, [b])).rows[0]).toEqual({ status: 'approved', e: exp });
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE amount_fils = 21000 AND vendor ILIKE $1`, [`%late${s}%`])).toBe(1);
  });

  it('«company card» keeps it waiting for the bank', async () => {
    const s = k(); await past(`Wait${s} Co`, 'Decor');
    await bill({ supplier: `Wait${s} Co`, invoiceNumber: `W-${s}`, totalAED: 33, date: day(-1) });
    expect(await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, paidWith: 'company_card' })).toMatch(/keep checking the bank/);
    expect(await n(`SELECT count(*)::int n FROM expenses WHERE ref_no = $1`, [`W-${s}`])).toBe(0);
  });

  it('legal name vs card line (ENOC, ADNOC) match; two fitting bank lines are asked and her pick is used', async () => {
    expect(bankNameMatch('ENOC 1040 DUBAI', 'Emirates National Oil Company (ENOC) LLC')).toBe(true);
    expect(bankNameMatch('ADNOC 655 DUBAI AE', 'ADNOC Distribution')).toBe(true);
    expect(bankNameMatch('NOON.COM DUBAI', 'noon.com')).toBe(true);
    expect(bankNameMatch('EMIRATES NBD CARD', 'Emirates National Oil Company')).toBe(false);
    const s = k(); await past(`Fuel${s} Station`, 'Shipping and Delivery');
    const b1 = await bankRow(`FUEL${s.toUpperCase()} 1040 DUBAI`, 15708, day(-1)); await bankRow(`FUEL${s.toUpperCase()} 77 SHJ`, 15708, day(0));
    const q = await bill({ supplier: `Fuel${s} Station`, invoiceNumber: `F-${s}`, totalAED: 157.08, date: day(-2) });
    expect(q).toContain('More than one bank payment fits');
    expect(q).toContain(`B${b1}`);
    expect(await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, bankRow: `B${b1}` })).toMatch(/^✅ Saved invoice/);
    expect((await pool.query(`SELECT status FROM bank_transactions WHERE id = $1`, [b1])).rows[0].status).toBe('approved');
  });

  it('a receipt sent again after it went on its (later-dated) bank line is «already saved»; a bank line that already has a receipt gets the invoice no.', async () => {
    const s = k(); await past(`Kiosk${s}`, 'Food');
    await bankRow(`KIOSK${s.toUpperCase()}`, 2500, day(-1));
    expect(await bill({ supplier: `Kiosk${s}`, noInvoiceNumber: true, totalAED: 25, date: day(-2) })).toMatch(/^✅ Saved receipt/);
    expect(await bill({ supplier: `Kiosk${s}`, noInvoiceNumber: true, totalAED: 25, date: day(-2) })).toMatch(/Already saved/);
    const t = k(); await past(`Shop${t}`, 'Decor');
    const ex = (await pool.query<{ id: string }>(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on, source, receipt_url, note)
        VALUES ('Decor','POS',7700,$1,$2,'bank','https://res.cloudinary.com/x/y.jpg','test-exp') RETURNING id::text`, [`SHOP${t.toUpperCase()}`, day(-1)])).rows[0]!.id;
    expect(await bill({ supplier: `Shop${t}`, invoiceNumber: `SH-${t}`, totalAED: 77, date: day(-2) })).toContain(`expense ${ex}`);
    expect((await pool.query(`SELECT ref_no FROM expenses WHERE id = $1`, [ex])).rows[0].ref_no).toBe(`SH-${t}`);
  });

  it('reader down: the file is kept and read again by the sweep', async () => {
    const s = k(); await past(`Later${s}`, 'Decor'); await bankRow(`LATER${s.toUpperCase()}`, 4400, day(0));
    expect(await bill(null)).toMatch(/try again in a few minutes/);
    const d = await lastDraft();
    expect((await pool.query(`SELECT status FROM sheikha_expense_drafts WHERE id = $1`, [d])).rows[0].status).toBe('read_failed');
    await pool.query(`UPDATE sheikha_expense_drafts SET updated_at = now() - interval '11 minutes' WHERE id = $1`, [d]);
    // The sweep re-reads the hosted copy (here a test address with no file): tried again later, at most 3 times, then asked.
    const rd = async () => ({ supplier: `Later${s}`, invoiceNumber: `LA-${s}`, totalAED: 44, date: day(-1) });
    expect(await sweepExpenseDrafts(async () => {}, { night: false, reader: rd })).toEqual([]);
    expect((await pool.query(`SELECT status, data->>'tries' t FROM sheikha_expense_drafts WHERE id = $1`, [d])).rows[0]).toEqual({ status: 'read_failed', t: '2' });
    await pool.query(`UPDATE sheikha_expense_drafts SET updated_at = now() - interval '11 minutes' WHERE id = $1`, [d]);
    expect((await sweepExpenseDrafts(async () => {}, { night: false, reader: rd })).join('\n')).toMatch(/tried 3 times/);
  });

  it('own account only by exact words («Hasheem Ali» is a person); answered dates are checked; same invoice twice before the bank is one draft; audiences stay apart', async () => {
    expect(await bill({ kind: 'transfer', recipient: `Hasheem ${k()} Ali`, totalAED: 300, date: day(-1) })).not.toMatch(/own account/);
    const s = k();
    await bill({ supplier: `Dt${s}`, invoiceNumber: 'D1', totalAED: null, date: null });
    const q = await expenseAction({ type: 'answer_expense', draft: `E${await lastDraft()}`, totalAED: 30, date: '2019-01-01', category: 'Decor' });
    expect(q).toContain("I can't read the invoice date (or it looks wrong)");
    const t = k(); await past(`Twice${t}`, 'Decor');
    await bill({ supplier: `Twice${t}`, invoiceNumber: `TW-${t}`, totalAED: 44, date: day(-1) });
    expect(await bill({ supplier: `Twice${t}`, invoiceNumber: `TW-${t}`, totalAED: 44, date: day(-1) })).toMatch(/already waiting/);
    expect(await n(`SELECT count(*)::int n FROM sheikha_expense_drafts WHERE data->>'invoiceNumber' = $1`, [`TW-${t}`])).toBe(1);
    await bill({ supplier: `Ow${t}`, invoiceNumber: 'O1', totalAED: 30, date: day(-1) }, { audience: 'owner' });
    const od = await lastDraft();
    expect(await expenseAction({ type: 'drop_expense', draft: `E${od}` }, { audience: 'marsha' })).toMatch(/couldn't find that receipt/);
    expect((await pool.query(`SELECT status FROM sheikha_expense_drafts WHERE id = $1`, [od])).rows[0].status).not.toBe('dropped');
  });

  it('at night nothing goes to the owner from the sweep', async () => {
    const s = k(); await past(`Nite${s}`, 'Decor');
    await bill({ supplier: `Nite${s}`, invoiceNumber: `NT-${s}`, totalAED: 61, date: day(-1) }, { audience: 'owner' });
    await bankRow(`NITE${s.toUpperCase()}`, 6100, day(0));
    expect((await sweepExpenseDrafts(async () => {}, { night: true })).join('\n')).not.toContain(`Nite${s}`);
    expect((await sweepExpenseDrafts(async () => {}, { night: false })).join('\n')).toContain(`Nite${s}`);
  });

  it('«#bill» as a reply keeps the file\'s own caption; a project in the caption counts even if the reader missed it', async () => {
    const s = k();
    const num = `8${String(Math.floor(Math.random() * 1e8))}`;
    await pool.query(`INSERT INTO finance_invoices (number, customer_name) VALUES ($1, $2)`, [num, `Show${s} Tv`]);
    await past(`Grip${s} Rentals`, 'Equipment'); await bankRow(`GRIP${s.toUpperCase()} RENTALS`, 9900, day(0));
    const id = await photo(`Show${s} Tv`);
    let seen = '';
    const line = await processBill({ mediaId: id, file: { mime: 'image/jpeg', data: 'x' }, caption: '#bill', audience: 'marsha', senderLast9: '564500777',
      reader: async (_f, c) => { seen = c; return { supplier: `Grip${s} Rentals`, invoiceNumber: `G-${s}`, totalAED: 99, vatAED: 0, date: day(-1), project: null }; } });
    expect(seen).toContain(`Show${s} Tv`);
    expect(line).toContain(`for Show${s} Tv (invoice #${num})`);
  });
});
