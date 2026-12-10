/**
 * Owner, 10 Dec («لازم يكون عندها اكسس على الانفويس، تحذف، تسوي تعديل، تزيد، تنقص، تسوي بيد»): Sheikha does company
 * invoices herself when Marsha or Sheem asks: mark paid (fully or part), unpaid, change lines / discount / delivery /
 * due date, add or remove a line, create, delete. Returns one line for the reply, from the real result.
 */
import { pool } from '../db/pool.js';

type Line = { name: string; qty: number; priceFils: number; description?: string | null };
const aed = (f: number) => `AED ${(f / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const fils = (v: unknown) => Math.round(Number(String(v ?? '').replace(/[^\d.]/g, '')) * 100);

async function findInvoice(ref: unknown): Promise<any | null> {
  const num = String(ref ?? '').replace(/\D/g, '');
  if (!num) return null;
  const r = await pool.query(`SELECT * FROM finance_invoices WHERE number = $1 LIMIT 2`, [num]);
  return r.rows.length === 1 ? r.rows[0] : null;
}

function linesFrom(items: unknown): Line[] | null {
  if (!Array.isArray(items)) return null;
  const out = items.map((x: any) => ({ name: String(x?.name ?? '').trim(), qty: Number(x?.qty ?? 1) || 1, priceFils: fils(x?.priceAED), description: x?.description ? String(x.description) : null }))
    .filter((l) => l.name && l.priceFils >= 0);
  return out.length ? out : null;
}

export async function invoiceAction(act: any): Promise<string> {
  const f = await import('./finance.js');
  const t = String(act?.type ?? '');
  if (t === 'create_invoice') {
    const items = linesFrom(act.items);
    if (!items || !String(act.customerName ?? '').trim()) return '⚠️ I need the company name and at least one line with its price to make the invoice.';
    const inv = await f.createInvoice({ customerName: String(act.customerName), items, discountFils: act.discountAED ? fils(act.discountAED) : 0,
      shippingFils: act.deliveryAED ? fils(act.deliveryAED) : 0, dueDate: act.dueDate ? String(act.dueDate) : null, message: act.message ? String(act.message) : undefined });
    return `✅ Invoice ${inv.number} made for ${inv.customer_name}: ${inv.totalDisplay}.`;
  }
  const row = await findInvoice(act?.invoice);
  if (!row) return `⚠️ I couldn't find invoice ${String(act?.invoice ?? '')}. What's the number?`;
  const id = Number(row.id);
  if (t === 'invoice_paid') {
    // amountAED = the total paid so far; none = paid in full.
    const paid = act.amountAED != null && String(act.amountAED).trim() !== '' ? fils(act.amountAED) : Number(row.total_fils);
    const inv = await f.setInvoicePaidAmount(id, paid);
    return inv ? `✅ Invoice ${row.number} (${row.customer_name}): paid ${inv.paidDisplay}, balance ${inv.balanceDisplay}.` : '⚠️ The invoice was not updated.';
  }
  if (t === 'invoice_unpaid') {
    const inv = await f.setInvoicePaidAmount(id, 0);
    return inv ? `✅ Invoice ${row.number} is back to unpaid (${inv.balanceDisplay}).` : '⚠️ The invoice was not updated.';
  }
  if (t === 'delete_invoice') {
    if (Number(row.amount_paid_fils ?? 0) > 0) return `⚠️ Invoice ${row.number} has money paid on it, so I didn't delete it. Mark it unpaid first if it's really a mistake.`;
    await f.deleteInvoice(id);
    return `🗑️ Invoice ${row.number} (${row.customer_name}, ${aed(Number(row.total_fils))}) deleted.`;
  }
  if (t === 'update_invoice') {
    let items: Line[] = (Array.isArray(row.line_items) ? row.line_items : []).map((l: any) => ({ name: String(l.name), qty: Number(l.qty) || 1, priceFils: Number(l.priceFils) || 0, description: l.description ?? null }));
    const full = linesFrom(act.items);
    if (full) items = full;
    const add = linesFrom(act.addItems);
    if (add) items = [...items, ...add];
    if (Array.isArray(act.removeItems)) {
      const rm = act.removeItems.map((x: unknown) => String(x).toLowerCase().trim()).filter(Boolean);
      items = items.filter((l) => !rm.some((r: string) => l.name.toLowerCase().includes(r)));
    }
    if (!items.length) return '⚠️ An invoice needs at least one line, so I left it as it was.';
    const inv = await f.updateInvoice(id, {
      customerId: row.customer_id ?? null, customerName: act.customerName ? String(act.customerName) : String(row.customer_name), items,
      discountFils: act.discountAED != null ? fils(act.discountAED) : Number(row.discount_fils ?? 0),
      shippingFils: act.deliveryAED != null ? fils(act.deliveryAED) : Number(row.shipping_fils ?? 0),
      dueDate: act.dueDate ? String(act.dueDate) : row.due_date ? new Date(row.due_date).toISOString().slice(0, 10) : null,
      message: act.message != null ? String(act.message) : row.message ?? undefined,
      eventFor: row.event_for, theme: row.theme, age: row.age, eventTime: row.event_time, addressNote: row.location_note,
    });
    if (!inv) return '⚠️ The invoice was not updated.';
    // Keep what was already paid; the status follows the new total.
    await f.setInvoicePaidAmount(id, Number(row.amount_paid_fils ?? 0));
    return `✅ Invoice ${row.number} updated: total ${inv.totalDisplay}.`;
  }
  return '';
}
