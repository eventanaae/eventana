/**
 * Owner, 11 Dec («شيخة تقرا كل فاتورة مصاريف يطرشونها لها»): every expense invoice / receipt photo the team sends
 * Sheikha is read (she sees the photo) and saved into the expenses log:
 *   • total, VAT, invoice number (the most important), supplier, location, line items, date and the photo;
 *   • an amount or invoice number she can't read is ASKED from the sender, never guessed;
 *   • the category comes from what we already know about the supplier (vendor rule, the supplier's default,
 *     or past expenses from it); a new / unknown supplier is asked to Marsha with a suggestion, and her answer
 *     becomes the supplier's default from then on;
 *   • a second copy (same supplier + invoice number, or same amount + date + supplier) is never saved twice;
 *   • a bank-transfer screenshot is money we sent to a person: it is recorded like the other transfers
 *     (vendor «To <name>», category by who was paid);
 *   • a payment already waiting in the bank inbox (Expenses needing approval) is closed with this receipt
 *     instead of adding a second expense; otherwise a new expense is made;
 *   • a party named in the message (EV-…) is linked.
 * Everything waiting for an answer is kept in sheikha_expense_drafts, so the next message can finish it.
 */
import { pool } from '../db/pool.js';
import { cleanExpenseItems, cleanExpenseCharges } from '@eventana/shared';

export type ExpenseItemIn = { name?: unknown; qty?: unknown; unitAED?: unknown; unit_price?: unknown; priceAED?: unknown };
export type ExpenseDraft = {
  kind: 'purchase' | 'transfer';
  supplier: string | null;
  recipient: string | null;
  location: string | null;
  phone: string | null;
  invoiceNumber: string | null;
  noInvoiceNumber: boolean;
  date: string | null;
  totalFils: number | null;
  vatFils: number | null;
  items: Array<{ name: string; qty: number; unitFils: number | null }>;
  category: string | null;
  categorySuggestion: string | null;
  categoryConfirmed: boolean;
  paymentMethod: string | null;
  eventId: string | null;
  photoUrl: string | null;
  photoRef: string | null;
  note: string | null;
};

const ACTOR = 'Sheikha (WhatsApp receipt)';
const JUNK_CAT = /^(general|other|others|uncategori[sz]ed|transfer|misc|miscellaneous|)$/i;
const SUFFIX = new Set(['llc', 'l', 'c', 'trading', 'trad', 'general', 'est', 'establishment', 'fze', 'fzco', 'fzc', 'fz', 'co', 'company', 'ltd', 'the', 'branch', 'br', 'shop', 'store', 'dmcc', 'uae', 'dubai', 'llc.']);

const aed = (f: number) => (f / 100).toLocaleString('en-US', { minimumFractionDigits: f % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** «AED 1,234.50» / 1234.5 / "1234" → fils; anything unreadable → null. */
export function toFils(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** A supplier name reduced to what identifies it («Party Time Trading LLC» ≈ «PARTY TIME»). */
export function supplierKey(name: string | null | undefined): string {
  return String(name ?? '').toLowerCase().replace(/^\s*to\s+/, '').replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .split(' ').filter((w) => w && !SUFFIX.has(w)).join(' ').trim();
}

export function sameSupplier(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = supplierKey(a), y = supplierKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.length >= 4 && (` ${l} `).includes(` ${s} `);
}

function cleanInvoiceNo(v: unknown): string | null {
  // Kept as printed; only a label in front («Invoice No: », «#») is dropped.
  const s = String(v ?? '').replace(/^\s*(?:(?:tax\s+)?(?:invoice|receipt|bill|inv)\s*(?:no|number|#)\.?\s*[:#]?\s*|#\s*)/i, '').trim().slice(0, 60);
  return s && !/^(null|none|n\/?a|-|unknown)$/i.test(s) ? s : null;
}
/** «INV-0077», «inv 77», «No. 77» → «77»: the invoice number without its label, spaces and leading zeros. */
export const invKey = (v: string | null) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(invoice|inv|receipt|rcpt|bill|no|tax)+/, '').replace(/^0+/, '');
/** The digits only (what the database filter compares), or the whole key when there are none. */
const invDigits = (v: string | null) => { const k = invKey(v); const d = k.replace(/\D/g, '').replace(/^0+/, ''); return d || k; };

/** The vendor name the expense carries: the shop, or «To <name>» for a transfer (as the bank rows are). */
export function vendorOf(d: Pick<ExpenseDraft, 'kind' | 'supplier' | 'recipient'>): string | null {
  if (d.kind === 'transfer') { const r = String(d.recipient ?? '').trim(); return r ? (/^to\s/i.test(r) ? r : `To ${r}`) : null; }
  return String(d.supplier ?? '').trim() || null;
}

export function itemsShort(items: ExpenseDraft['items']): string {
  if (!items.length) return '';
  const names = items.slice(0, 3).map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`);
  return names.join(', ') + (items.length > 3 ? ` +${items.length - 3} more` : '');
}

export function draftFromAction(a: any, ctx: { text?: string } = {}): ExpenseDraft {
  const kind: ExpenseDraft['kind'] = /transfer/i.test(String(a?.kind ?? a?.payment_type ?? '')) ? 'transfer' : 'purchase';
  const items = cleanExpenseItems((Array.isArray(a?.items) ? a.items : []).map((i: ExpenseItemIn) => ({
    name: i?.name, qty: i?.qty, unitFils: toFils(i?.unitAED ?? i?.unit_price ?? i?.priceAED),
  }))).map((i) => ({ name: i.name, qty: i.qty, unitFils: i.unitFils ?? null }));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a?.date ?? '')) ? String(a.date) : null;
  const ev = /\bEV-\d{4}-\d{3,5}\b/i.exec(`${a?.eventId ?? ''} ${a?.note ?? ''} ${ctx.text ?? ''}`)?.[0]?.toUpperCase() ?? null;
  const s = (v: unknown, n = 200) => { const t = String(v ?? '').trim(); return t && !/^(null|unknown|n\/?a)$/i.test(t) ? t.slice(0, n) : null; };
  return {
    kind, supplier: s(a?.supplier ?? a?.supplier_name), recipient: s(a?.recipient), location: s(a?.location ?? a?.supplier_location),
    phone: s(a?.phone ?? a?.supplier_phone, 40), invoiceNumber: cleanInvoiceNo(a?.invoiceNumber ?? a?.invoice_number),
    noInvoiceNumber: Boolean(a?.noInvoiceNumber), date, totalFils: toFils(a?.totalAED ?? a?.total), vatFils: a?.vatAED === 0 || a?.vatAED === '0' ? 0 : toFils(a?.vatAED ?? a?.tax),
    items, category: s(a?.category, 80), categorySuggestion: s(a?.categorySuggestion ?? a?.suggestedCategory, 80), categoryConfirmed: false,
    paymentMethod: ['card', 'cash', 'bank_transfer', 'cheque', 'other'].includes(String(a?.paymentMethod)) ? String(a.paymentMethod) : null,
    eventId: ev, photoUrl: null, photoRef: s(a?.photo, 20), note: s(a?.note, 500),
  };
}

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS sheikha_expense_drafts (id BIGSERIAL PRIMARY KEY, data JSONB NOT NULL, asked TEXT,
      status TEXT NOT NULL DEFAULT 'open', expense_id BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS default_category TEXT`);
  ready = true;
}

/** The photo's hosted copy: a P-ref, or Marsha's newest photo. */
async function photoUrl(ref: string | null, senderLast9: string): Promise<{ url: string | null; ref: string | null; caption: string }> {
  const n = String(ref ?? '').replace(/\D/g, '');
  const r = await pool.query<{ id: string; url: string | null; caption: string | null }>(n
    ? `SELECT id::text, url, caption FROM wa_media WHERE id = $1::bigint`
    : `SELECT id::text, url, caption FROM wa_media WHERE right(phone,9) = $1 AND kind IN ('image','document') ORDER BY created_at DESC LIMIT 1`, [n || senderLast9]).catch(() => ({ rows: [] as { id: string; url: string | null; caption: string | null }[] }));
  return { url: r.rows[0]?.url ?? null, ref: r.rows[0] ? `P${r.rows[0].id}` : (n ? `P${n}` : null), caption: String(r.rows[0]?.caption ?? '') };
}

/** The category we already know for this supplier, or null (then Marsha is asked). */
export async function knownCategory(vendor: string | null): Promise<{ category: string; from: string } | null> {
  if (!vendor) return null;
  await ensure();
  const { matchVendorRule } = await import('./bankInbox.js');
  const rule = await matchVendorRule(vendor).catch(() => null);
  if (rule?.category) return { category: rule.category, from: 'rule' };
  const word = supplierKey(vendor).split(' ').sort((a, b) => b.length - a.length)[0];
  if (!word || word.length < 3) return null;
  const sup = await pool.query<{ name: string; default_category: string | null }>(
    `SELECT name, default_category FROM suppliers WHERE default_category IS NOT NULL AND name ILIKE '%' || $1 || '%'`, [word]);
  const s = sup.rows.find((x) => sameSupplier(x.name, vendor) && !JUNK_CAT.test(String(x.default_category ?? '').trim()));
  if (s?.default_category) return { category: s.default_category, from: 'supplier' };
  const past = await pool.query<{ vendor: string; category: string; n: number }>(
    `SELECT vendor, category, count(*)::int n FROM expenses WHERE vendor ILIKE '%' || $1 || '%' AND spent_on > current_date - 730
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50`, [word]);
  const tally = new Map<string, number>();
  for (const p of past.rows) if (sameSupplier(p.vendor, vendor) && !JUNK_CAT.test(String(p.category ?? '').trim())) tally.set(p.category, (tally.get(p.category) ?? 0) + p.n);
  const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? { category: best[0], from: 'past' } : null;
}

/** An expense already saved for this receipt (same supplier + invoice no., same amount + date + supplier, or the same photo). */
export async function findDuplicate(d: ExpenseDraft): Promise<{ id: string; why: string } | null> {
  const vendor = vendorOf(d);
  if (d.photoUrl) {
    const p = await pool.query<{ id: string }>(`SELECT id::text FROM expenses WHERE receipt_url = $1 ORDER BY expenses.id LIMIT 1`, [d.photoUrl]);
    if (p.rows[0]) return { id: p.rows[0].id, why: 'this photo' };
  }
  if (!vendor) return null;
  if (d.invoiceNumber && invKey(d.invoiceNumber)) {
    const r = await pool.query<{ id: string; vendor: string | null; supplier: string | null; ref: string | null }>(
      `SELECT e.id::text, e.vendor, o.supplier_name AS supplier, COALESCE(NULLIF(e.ref_no,''), o.invoice_number) AS ref FROM expenses e LEFT JOIN receipt_ocr o ON o.expense_id = e.id
        WHERE ltrim(regexp_replace(lower(COALESCE(NULLIF(e.ref_no,''), o.invoice_number, '')), $2, '', 'g'), '0') = $1
        ORDER BY e.id LIMIT 50`, [invDigits(d.invoiceNumber), /\d/.test(invKey(d.invoiceNumber)) ? '[^0-9]' : '[^a-z0-9]']);
    const hit = r.rows.find((x) => invKey(x.ref) === invKey(d.invoiceNumber) && (sameSupplier(x.vendor, vendor) || sameSupplier(x.supplier, vendor)));
    if (hit) return { id: hit.id, why: `invoice #${d.invoiceNumber}` };
  }
  if (d.totalFils) {
    const r = await pool.query<{ id: string; vendor: string | null; description: string | null }>(
      `SELECT id::text, vendor, description FROM expenses WHERE amount_fils = $1
          AND spent_on = COALESCE($2::date, (now() AT TIME ZONE 'Asia/Dubai')::date) ORDER BY expenses.id LIMIT 50`, [d.totalFils, d.date]);
    const hit = r.rows.find((x) => sameSupplier(x.vendor, vendor) || sameSupplier(x.description, vendor));
    if (hit) return { id: hit.id, why: 'same amount, date and supplier' };
  }
  return null;
}

/** A payment waiting in the bank inbox that this receipt belongs to (same amount, within 3 days; a transfer also by name). */
async function pendingBankRow(d: ExpenseDraft): Promise<{ id: string; merchant: string | null } | null> {
  if (!d.totalFils) return null;
  const r = await pool.query<{ id: string; merchant: string | null }>(
    `SELECT id::text, merchant FROM bank_transactions
      WHERE status = 'pending' AND COALESCE(direction,'debit') NOT IN ('in','credit') AND amount_fils = $1
        AND (posted_on IS NULL OR posted_on BETWEEN COALESCE($2::date, current_date) - 3 AND COALESCE($2::date, current_date) + 3)
      ORDER BY abs(COALESCE(posted_on, COALESCE($2::date, current_date)) - COALESCE($2::date, current_date)), bank_transactions.id LIMIT 10`, [d.totalFils, d.date]);
  if (d.kind === 'transfer') return r.rows.find((x) => sameSupplier(x.merchant, d.recipient) || sameSupplier(x.merchant, vendorOf(d))) ?? null;
  return r.rows.find((x) => sameSupplier(x.merchant, d.supplier)) ?? r.rows.find((x) => !/^to\s/i.test(String(x.merchant ?? ''))) ?? null;
}

/** Category names the team really uses, so a suggestion fits the chart. */
export async function categoriesInUse(): Promise<string[]> {
  const r = await pool.query<{ category: string }>(`SELECT category FROM expenses WHERE spent_on > current_date - 365 AND source <> 'quickbooks'
      GROUP BY 1 ORDER BY count(*) DESC LIMIT 30`).catch(() => ({ rows: [] as { category: string }[] }));
  return r.rows.map((x) => x.category).filter((c) => c && !JUNK_CAT.test(c.trim()));
}

async function canonicalCategory(c: string): Promise<string> {
  const t = c.trim().slice(0, 80);
  const hit = (await categoriesInUse()).find((x) => x.toLowerCase() === t.toLowerCase());
  return hit ?? t;
}

/** What still has to be asked before the receipt can be saved. */
export function questions(d: ExpenseDraft, categoryKnown: boolean): string[] {
  const q: string[] = [];
  const who = d.kind === 'transfer' ? d.recipient : d.supplier;
  if (!who) q.push(d.kind === 'transfer' ? 'Who was the transfer to?' : "I can't read the shop / supplier name. Who is it?");
  if (!d.totalFils) q.push(`I can't read the total amount${d.photoRef ? ` on ${d.photoRef}` : ''}. How much is it (AED)?`);
  if (d.kind === 'purchase' && !d.invoiceNumber && !d.noInvoiceNumber) q.push("I can't read the invoice number. What is it? (or tell me it has none)");
  if (who && !categoryKnown) {
    const facts = [d.location, itemsShort(d.items)].filter(Boolean).join(', ');
    q.push(`🆕 New ${d.kind === 'transfer' ? 'person' : 'supplier'} «${vendorOf(d)}»${facts ? ` (${facts})` : ''}. I suggest category «${d.categorySuggestion ?? 'Supplies/Purchase'}». Is that right?`);
  }
  return q;
}

export function savedLine(d: ExpenseDraft, category: string): string {
  const vat = d.vatFils ? ` (VAT ${aed(d.vatFils)})` : '';
  const items = itemsShort(d.items);
  const head = d.kind === 'transfer' ? `✅ Saved transfer${d.invoiceNumber ? ` ref ${d.invoiceNumber}` : ''}`
    : d.invoiceNumber ? `✅ Saved invoice #${d.invoiceNumber}` : '✅ Saved receipt (no invoice number)';
  return [head, vendorOf(d), `AED ${aed(d.totalFils ?? 0)}${vat}`, items, `category ${category}`].filter(Boolean).join(' — ')
    + (d.eventId ? ` — for ${d.eventId}` : '') + '.';
}

/** Write the expense (closing a waiting bank row when there is one) + the OCR row + the supplier memory. */
async function writeExpense(d: ExpenseDraft, category: string): Promise<{ ok: boolean; expenseId?: string; error?: string }> {
  const vendor = vendorOf(d)!;
  const items = d.items;
  const charges = cleanExpenseCharges({ vatFils: d.vatFils ?? 0 });
  const description = (d.kind === 'transfer' ? vendor : [d.invoiceNumber ? `Invoice #${d.invoiceNumber}` : '', itemsShort(items)].filter(Boolean).join(' · ') || vendor).slice(0, 300);
  const eventId = d.eventId ? (await pool.query<{ id: string }>(`SELECT id FROM events WHERE id = $1`, [d.eventId])).rows[0]?.id ?? null : null;
  let expenseId: string | null = null;
  const bank = await pendingBankRow(d);
  if (bank) {
    const { approveBankTransaction } = await import('./bankInbox.js');
    // Our own duplicate check (supplier-aware) already ran, so the bank inbox's amount-only check is skipped.
    const r = await approveBankTransaction(bank.id, { allowDuplicate: true, category, vendor: d.kind === 'transfer' ? null : vendor, receiptUrl: d.photoUrl,
      spentOn: d.date, description: d.kind === 'transfer' ? null : description, amountFils: d.totalFils, note: d.note, lineItems: items, charges }, ACTOR);
    if (r.ok && r.expenseId) expenseId = r.expenseId;
  }
  if (!expenseId) {
    const r = await pool.query<{ id: string }>(
      `INSERT INTO expenses (category, description, amount_fils, vendor, event_id, spent_on, receipt_url, payment_method, recorded_by, line_items, extra_charges, ref_no, tax_fils, note, source)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, (now() AT TIME ZONE 'Asia/Dubai')::date),$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,'manual') RETURNING id::text`,
      [category, description, d.totalFils, vendor, eventId, d.date, d.photoUrl, d.paymentMethod ?? (d.kind === 'transfer' ? 'bank_transfer' : null), ACTOR,
        JSON.stringify(items), JSON.stringify(charges), d.invoiceNumber, d.vatFils ?? 0, d.note]);
    expenseId = r.rows[0]!.id;
  } else {
    await pool.query(`UPDATE expenses SET ref_no = COALESCE($2, ref_no), tax_fils = $3, event_id = COALESCE($4, event_id) WHERE id = $1`,
      [expenseId, d.invoiceNumber, d.vatFils ?? 0, eventId]);
  }
  // The receipt reader's row, so the nightly reader skips it and the supplier memory learns from it.
  await pool.query(
    `INSERT INTO receipt_ocr (expense_id, payment_type, supplier_name, recipient, supplier_phone, supplier_location, invoice_number, currency, tax_fils, total_fils, category_guess, items, raw, status, model)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'AED',$8,$9,$10,$11::jsonb,'read by Sheikha on WhatsApp','ok','sheikha') ON CONFLICT (expense_id) DO NOTHING`,
    [expenseId, d.kind, d.kind === 'transfer' ? null : d.supplier, d.recipient, d.phone, d.location, d.invoiceNumber, d.vatFils, d.totalFils, category,
      JSON.stringify(items.map((i) => ({ name: i.name, qty: i.qty, unit_price: i.unitFils != null ? i.unitFils / 100 : null })))]).catch(() => {});
  if (d.kind === 'purchase' && d.supplier) {
    await pool.query(`INSERT INTO suppliers (name, location, phone, supplies, created_by) SELECT $1, $2, $3, $4, 'Sheikha'
        WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE lower(btrim(name)) = lower(btrim($1)))`,
      [d.supplier, d.location, d.phone, itemsShort(items) || null]).catch(() => {});
    await pool.query(`UPDATE suppliers SET location = COALESCE(NULLIF(btrim(location),''), $2), phone = COALESCE(NULLIF(btrim(phone),''), $3) WHERE lower(btrim(name)) = lower(btrim($1))`,
      [d.supplier, d.location, d.phone]).catch(() => {});
    for (const i of items.filter((x) => x.unitFils)) {
      await pool.query(`INSERT INTO supplier_items (supplier_name, item_name, times_bought, avg_price_fils, last_price_fils, min_price_fils, max_price_fils)
          VALUES ($1,$2,1,$3,$3,$3,$3)
          ON CONFLICT (lower(supplier_name), lower(item_name)) DO UPDATE SET times_bought = supplier_items.times_bought + 1,
            avg_price_fils = round((COALESCE(supplier_items.avg_price_fils, EXCLUDED.last_price_fils) * supplier_items.times_bought + EXCLUDED.last_price_fils) / (supplier_items.times_bought + 1.0))::bigint,
            last_price_fils = EXCLUDED.last_price_fils, min_price_fils = LEAST(supplier_items.min_price_fils, EXCLUDED.last_price_fils),
            max_price_fils = GREATEST(supplier_items.max_price_fils, EXCLUDED.last_price_fils), updated_at = now()`,
        [d.supplier, i.name, i.unitFils]).catch(() => {});
    }
  }
  return { ok: true, expenseId };
}

/** Marsha confirmed the category: it becomes this supplier's default. */
async function rememberCategory(vendor: string, category: string, location: string | null): Promise<void> {
  await pool.query(`INSERT INTO suppliers (name, location, created_by) SELECT $1, $2, 'Sheikha'
      WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE lower(btrim(name)) = lower(btrim($1)))`, [vendor, location]);
  await pool.query(`UPDATE suppliers SET default_category = $2 WHERE lower(btrim(name)) = lower(btrim($1))`, [vendor, category]);
}

/** Run a draft as far as it goes: duplicate → questions → save. Returns the line for Marsha. */
async function proceed(draftId: string, d: ExpenseDraft): Promise<string> {
  const dup = await findDuplicate(d);
  if (dup) {
    await pool.query(`UPDATE sheikha_expense_drafts SET status = 'duplicate', expense_id = $2, data = $3, updated_at = now() WHERE id = $1`, [draftId, dup.id, JSON.stringify(d)]);
    return `🔁 Already saved: ${vendorOf(d) ?? 'this receipt'}${d.totalFils ? ` AED ${aed(d.totalFils)}` : ''} is expense ${dup.id} (${dup.why}), so I didn't save it twice.`;
  }
  const vendor = vendorOf(d);
  let category = d.categoryConfirmed && d.category ? d.category : null;
  if (!category) category = (await knownCategory(vendor))?.category ?? null;
  const q = questions(d, Boolean(category));
  if (q.length) {
    await pool.query(`UPDATE sheikha_expense_drafts SET data = $2, asked = $3, updated_at = now() WHERE id = $1`, [draftId, JSON.stringify(d), q.join(' | ')]);
    return `🧾 ${q.join('\n')}`;
  }
  const w = await writeExpense(d, category!);
  if (!w.ok) return `⚠️ I couldn't save that receipt just now, I've flagged it.`;
  await pool.query(`UPDATE sheikha_expense_drafts SET status = 'saved', expense_id = $2, data = $3, asked = NULL, updated_at = now() WHERE id = $1`, [draftId, w.expenseId, JSON.stringify(d)]);
  return savedLine(d, category!);
}

/**
 * The save_expense / answer_expense / drop_expense actions. `text` is what Marsha wrote with the photo (an EV-… there
 * links the party). Returns one line for the reply, from the real result.
 */
export async function expenseAction(act: any, ctx: { text?: string; senderLast9?: string } = {}): Promise<string> {
  await ensure();
  const t = String(act?.type ?? '');
  if (t === 'save_expense') {
    const ph = await photoUrl(String(act?.photo ?? '') || null, ctx.senderLast9 ?? '564500777');
    // A party named with the photo (its caption, or the message she sent with it) is linked.
    const d = draftFromAction(act, { text: `${ph.caption} ${ctx.text ?? ''}` });
    d.photoUrl = ph.url; d.photoRef = ph.ref;
    // The same photo already waiting for an answer: ask again instead of opening a second one.
    if (d.photoUrl) {
      const open = await pool.query<{ id: string; data: ExpenseDraft }>(`SELECT id::text, data FROM sheikha_expense_drafts WHERE status = 'open' AND data->>'photoUrl' = $1 ORDER BY sheikha_expense_drafts.id DESC LIMIT 1`, [d.photoUrl]);
      if (open.rows[0]) return proceed(open.rows[0].id, { ...open.rows[0].data, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))) } as ExpenseDraft);
    }
    const r = await pool.query<{ id: string }>(`INSERT INTO sheikha_expense_drafts (data) VALUES ($1) RETURNING id::text`, [JSON.stringify(d)]);
    return proceed(r.rows[0]!.id, d);
  }
  const id = String(act?.draft ?? '').replace(/\D/g, '');
  const row = id ? (await pool.query<{ id: string; data: ExpenseDraft; status: string }>(`SELECT id::text, data, status FROM sheikha_expense_drafts WHERE id = $1`, [id])).rows[0] : null;
  if (!row) return `⚠️ I couldn't find that receipt to finish it. Can you send the photo again?`;
  if (row.status !== 'open') return `(That receipt is already ${row.status === 'saved' ? 'saved' : row.status}.)`;
  if (t === 'drop_expense') {
    await pool.query(`UPDATE sheikha_expense_drafts SET status = 'dropped', updated_at = now() WHERE id = $1`, [row.id]);
    return `👍 OK, I won't save that receipt.`;
  }
  // answer_expense: what Marsha told us fills the gaps; a category from her is final and the supplier's default.
  const d: ExpenseDraft = { ...row.data };
  const s = (v: unknown) => String(v ?? '').trim();
  if (s(act.supplier)) d.supplier = s(act.supplier).slice(0, 200);
  if (s(act.recipient)) d.recipient = s(act.recipient).slice(0, 200);
  if (toFils(act.totalAED)) d.totalFils = toFils(act.totalAED);
  if (act.vatAED != null && act.vatAED !== '') d.vatFils = toFils(act.vatAED) ?? 0;
  if (cleanInvoiceNo(act.invoiceNumber)) d.invoiceNumber = cleanInvoiceNo(act.invoiceNumber);
  if (act.noInvoiceNumber) d.noInvoiceNumber = true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s(act.date))) d.date = s(act.date);
  const ev = /\bEV-\d{4}-\d{3,5}\b/i.exec(s(act.eventId))?.[0];
  if (ev) d.eventId = ev.toUpperCase();
  const cat = s(act.category) || (act.categoryOk === true || /^(yes|ok|correct|right)$/i.test(s(act.confirm)) ? s(d.categorySuggestion) : '');
  if (cat) {
    d.category = await canonicalCategory(cat); d.categoryConfirmed = true;
    const v = vendorOf(d);
    if (v) await rememberCategory(v, d.category, d.location).catch(() => {});
  }
  return proceed(row.id, d);
}

/** For Sheikha's prompt: how to handle receipt photos, the receipts waiting for an answer and the category names. */
export async function expenseDraftsText(): Promise<string> {
  await ensure().catch(() => {});
  const open = await pool.query<{ id: string; data: ExpenseDraft; asked: string | null; at: string }>(
    `SELECT id::text, data, asked, to_char(created_at AT TIME ZONE 'Asia/Dubai','DD Mon HH24:MI') at FROM sheikha_expense_drafts
      WHERE status = 'open' AND created_at > now() - interval '14 days' ORDER BY sheikha_expense_drafts.id DESC LIMIT 10`).catch(() => ({ rows: [] as any[] }));
  const cats = await categoriesInUse();
  return [
    'EXPENSE RECEIPTS (owner, 11 Dec): when Marsha / the team sends a photo of an invoice or receipt for something WE paid (a shop purchase, a supplier invoice, or a bank-transfer screenshot of money we SENT to a person), save it with ONE action per photo:',
    '{"type":"save_expense","photo":"P<ref>","kind":"purchase|transfer","supplier":"<shop name as printed>","recipient":"<transfer: the person paid>","location":"<area/emirate>","phone","invoiceNumber":"<exactly as printed, or null>","date":"YYYY-MM-DD","totalAED":<number or null>,"vatAED":<number or null>,"items":[{"name","qty","unitAED"}],"categorySuggestion":"<one of the categories below>","paymentMethod":"card|cash|bank_transfer","eventId":"EV-… only if her message names that party","note"}.',
    'Read every field from the photo. If you are not sure of the total or the invoice number, put null: NEVER guess a number (the system asks her). Do NOT save: a customer\'s payment to US, a bill / statement she asks you to check or compare (e.g. a driver\'s trip bill), a quotation, a design or reference photo, or anything she asks you to do something else with. Not sure it is our expense? Ask her one short line instead.',
    'The category, duplicates, the bank inbox and the reply line are handled for you: keep your own reply EMPTY or one short line, never write "saved" yourself.',
    'Her answer to a receipt question below: {"type":"answer_expense","draft":"E<id>","totalAED","vatAED","invoiceNumber","noInvoiceNumber":true,"supplier","recipient","date","eventId","category":"<the category she confirmed or gave>"}. "yes / correct" to a suggested category = that suggested category. She says don\'t save it: {"type":"drop_expense","draft":"E<id>"}.',
    cats.length ? `Categories in use: ${cats.join(', ')}.` : '',
    open.rows.length ? 'RECEIPTS WAITING FOR HER ANSWER (newest first):\n' + open.rows.map((r: any) => {
      const d = r.data as ExpenseDraft;
      return `E${r.id} · ${r.at} · ${d.photoRef ?? ''} · ${vendorOf(d) ?? 'supplier unknown'} · ${d.totalFils ? `AED ${aed(d.totalFils)}` : 'amount unknown'} · inv ${d.invoiceNumber ?? '?'}${d.categorySuggestion ? ` · suggested «${d.categorySuggestion}»` : ''} · asked: ${r.asked ?? '-'}`;
    }).join('\n') : 'RECEIPTS WAITING FOR HER ANSWER: none.',
  ].filter(Boolean).join('\n');
}
