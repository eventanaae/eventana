import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CELEBRATION_TYPES, packageItemNames, packageItemDetail, expenseNeedsItems, cleanExpenseItems, cleanExpenseCharges, expenseItemsTotal } from '@eventana/shared';
import { api } from '../api';
import { Badge, Button, C, Panel, Spinner, fredoka, money } from '../ui';
import { NewOrder } from './NewOrder';
import { dubaiToday, toAsciiDigits } from '../locale';

/** Parse a user-typed money string into fils, tolerating Arabic-Indic digits
 *  (٠-٩ / ۰-۹) and the Arabic decimal/thousands marks. Our team types on an
 *  Arabic keyboard, and a plain Number() cast turned "٤٠٫٦٠" into NaN — so a
 *  manual expense (and edited prices / discounts) silently refused to save. */
const parseAedFils = (s: string): number => {
  const n = Number(toAsciiDigits(s).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/**
 * The dashboard's finance hub — a lean, QuickBooks-style set of tools:
 *   Accounting · Sales & Get Paid (Invoices + Sales receipts) · Expenses.
 * Deliberately simple: a list per document with a single "+" that opens one
 * short form. Cash on hand is the only account. Uses the migrated customer book
 * and the catalogue for line items.
 */

type Tab = 'sales' | 'expenses' | 'accounting';

export function FinanceHub({ role }: { role?: string }) {
  const [tab, setTab] = useState<Tab>('sales');
  // Accounting (cash-on-hand balance) is an income total — Owner only.
  const canSeeAccounting = role === 'owner';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 900 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <TabBtn on={tab === 'sales'} onClick={() => setTab('sales')}>💸 Sales &amp; Get Paid</TabBtn>
        <TabBtn on={tab === 'expenses'} onClick={() => setTab('expenses')}>🧾 Expenses</TabBtn>
        {canSeeAccounting && <TabBtn on={tab === 'accounting'} onClick={() => setTab('accounting')}>🏦 Accounting</TabBtn>}
      </div>
      {tab === 'sales' && <SalesTab isOwner={role === 'owner'} />}
      {tab === 'expenses' && <ExpensesTab role={role} />}
      {tab === 'accounting' && canSeeAccounting && <AccountingTab />}
    </div>
  );
}

function TabBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} style={{
      border: `1.5px solid ${on ? C.pink : C.line}`, background: on ? C.pinkSoft : '#fff', color: on ? C.pinkDeep : C.muted2,
      fontWeight: 800, fontSize: 13, padding: '9px 16px', borderRadius: 14, cursor: 'pointer',
    }}>{children}</button>
  );
}

// ── Accounting · Chart of Accounts ───────────────────────────────────────────
// Professional, QuickBooks-style: cash/receivables summary on top, then the full
// chart of accounts. Tap an account → its suppliers (each with spend); tap a
// supplier → its individual transactions (date, note, amount, receipt).
function AccountingTab() {
  const [acc, setAcc] = useState<any>(null);   // finAccounting (cash / A/R)
  const [coa, setCoa] = useState<any>(null);   // expense accounts → suppliers
  const [q, setQ] = useState('');
  const [year, setYear] = useState('all');
  const [openAcct, setOpenAcct] = useState<Record<string, boolean>>({});
  const [openSup, setOpenSup] = useState<Record<string, boolean>>({});
  const [txns, setTxns] = useState<Record<string, any[] | 'loading'>>({});
  // Inline vendor edit (rename + move account).
  const [edit, setEdit] = useState<{ key: string; vendor: string; name: string; account: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Finance review (owner, 4 Dec): a failed load shows an error, never «AED 0.00» as if real; a year change
  // keeps the page (no full spinner) and only the newest answer is used (fast clicks can't mix years).
  const [err, setErr] = useState<string | null>(null);
  const [coaLoading, setCoaLoading] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const reqId = useRef(0);
  const reloadCoa = (y: string) => {
    const my = ++reqId.current;
    setCoaLoading(true); setTxns({}); setOpenSup({});
    api.expenseAccounts(y).then((r) => { if (my === reqId.current) { setCoa(r); setErr(null); } })
      .catch(() => { if (my === reqId.current) setErr('Could not load the accounts. Pull down to refresh.'); })
      .finally(() => { if (my === reqId.current) setCoaLoading(false); });
  };
  useEffect(() => { api.finAccounting().then(setAcc).catch(() => setErr('Could not load Cash & receivables. Pull down to refresh.')); }, []);
  useEffect(() => { reloadCoa(year); }, [year]);
  if (err && (!acc || !coa)) return <Empty>⚠️ {err}</Empty>;
  if (!acc || !coa) return <Spinner />;

  const allAccounts: string[] = (coa.accounts ?? []).map((a: any) => a.account);
  const loadTxns = (account: string, vendor: string) => {
    const key = `${account}|||${vendor}`;
    setOpenSup((o) => ({ ...o, [key]: !o[key] }));
    if (!txns[key]) {
      setTxns((t) => ({ ...t, [key]: 'loading' }));
      api.expenseTxns(account, vendor, year).then((r) => setTxns((t) => ({ ...t, [key]: r.rows })))
        .catch(() => setTxns((t) => { const n = { ...t }; delete n[key]; return n; }));
    }
  };
  const saveEdit = async () => {
    if (!edit) return;
    const nm = edit.name.trim(); const ac = edit.account.trim();
    const oldAc = edit.key.split('|||')[0];
    const newName = nm && nm !== edit.vendor ? nm : undefined;
    // Finance review: a rename used to also send the current account, moving the vendor's OTHER accounts into it.
    const newAcct = ac && ac !== oldAc ? ac : undefined;
    if (!newName && !newAcct) { setEdit(null); return; }
    setSaving(true); setEditErr(null);
    try {
      await api.vendorEdit(edit.vendor, newName, newAcct);
      setEdit(null); reloadCoa(year);
    } catch (e) { setEditErr((e as Error)?.message || 'Could not save. Try again.'); } finally { setSaving(false); }
  };

  const years = ['all', ...((coa.years as string[] | undefined)?.length ? coa.years as string[] : ['2026', '2025', '2024', '2023'])];
  const needle = q.trim().toLowerCase();
  const accounts: any[] = (coa.accounts ?? []).filter((a: any) => !needle
    || prettyCat(a.account).toLowerCase().includes(needle)
    || a.suppliers.some((s: any) => (s.vendor || '').toLowerCase().includes(needle)));
  // Finance review: the total is the total of what is shown (it ignored the filter before).
  const grand = accounts.reduce((n: number, a: any) => n + a.totalFils, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Cash & receivables summary */}
      <Panel title="Cash & receivables">
        {(acc.accounts ?? []).map((a: any) => (
          <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 2px', borderBottom: `1px solid ${C.lineSoft}` }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 800, color: C.muted, letterSpacing: '.5px' }}>{String(a.group || '').toUpperCase()}</div>
              <div style={{ ...fredoka(14.5), color: C.ink }}>{a.name}</div>
              {a.note && <div style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>{a.note}</div>}
            </div>
            <div style={{ ...fredoka(17), color: a.balanceFils < 0 ? C.red : C.ink, fontVariantNumeric: 'tabular-nums' }}>AED {money(a.balanceFils)}</div>
          </div>
        ))}
      </Panel>

      {/* Chart of accounts */}
      <Panel title="Chart of accounts">
        <div style={{ fontSize: 12, fontWeight: 600, color: C.muted2, marginBottom: 10 }}>
          Every account is built from your real receipts. Tap an account to see its vendors, then a vendor to see its transactions.
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {years.map((y) => (
            <button key={y} type="button" onClick={() => setYear(y)}
              style={{ border: `1px solid ${year === y ? C.pink : C.line}`, background: year === y ? C.pink : '#fff', color: year === y ? '#fff' : C.ink, borderRadius: 20, padding: '6px 13px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
              {y === 'all' ? 'All years' : y}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#fbeff5', borderRadius: 10, marginBottom: 10 }}>
          <span style={{ ...fredoka(13.5), color: C.ink }}>Total{year !== 'all' ? ` · ${year}` : ''}{needle ? ' · filtered' : ''}{coaLoading ? ' · updating…' : ''}</span>
          <span style={{ ...fredoka(16), color: C.pinkDeep, fontVariantNumeric: 'tabular-nums' }}>AED {money(grand)}</span>
        </div>
        {(coa.hiddenAccounts ?? []).length > 0 && <div style={{ fontSize: 11, color: C.muted2, fontWeight: 600, margin: '-4px 0 10px' }}>Excludes owner-only accounts: {(coa.hiddenAccounts as string[]).join(', ')}</div>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 Filter by account or vendor…"
          style={{ width: '100%', boxSizing: 'border-box', border: `1px solid ${C.line}`, borderRadius: 10, padding: '9px 12px', fontWeight: 600, fontSize: 12.5, color: C.ink, marginBottom: 12 }} />
        {accounts.length === 0 && <Empty>No matching accounts.</Empty>}
        {accounts.map((a: any) => {
          const aOpen = needle ? true : openAcct[a.account];
          return (
            <div key={a.account} style={{ border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 8, overflow: 'hidden' }}>
              <button type="button" onClick={() => setOpenAcct((o) => ({ ...o, [a.account]: !o[a.account] }))}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '13px 13px', background: '#faf6f8', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ color: C.muted2, fontSize: 11, fontWeight: 700 }}>{aOpen ? '▾' : '▸'}</span>
                  <span style={{ ...fredoka(14), color: C.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{prettyCat(a.account)}</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: C.muted2 }}>· {a.suppliers.length}</span>
                </span>
                <span style={{ ...fredoka(14.5), color: C.pinkDeep, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>AED {money(a.totalFils)}</span>
              </button>
              {aOpen && (
                <div style={{ padding: '4px 8px 8px' }}>
                  {a.suppliers.map((s: any, i: number) => {
                    const key = `${a.account}|||${s.vendor}`;
                    const sOpen = openSup[key];
                    const rows = txns[key];
                    const editing = edit && edit.key === key;
                    return (
                      <div key={i} style={{ borderTop: i === 0 ? 'none' : `1px solid ${C.lineSoft}` }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <button type="button" onClick={() => loadTxns(a.account, s.vendor)}
                            style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 5px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              <span style={{ color: C.muted2, fontSize: 10, fontWeight: 700 }}>{sOpen ? '▾' : '▸'}</span>
                              <span style={{ fontSize: 12.5, fontWeight: 700, color: s.vendor === '(no vendor)' ? C.muted2 : C.ink, fontStyle: s.vendor === '(no vendor)' ? 'italic' : 'normal', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.vendor}</span>
                            </span>
                            <span style={{ fontSize: 11.5, color: C.muted2, fontWeight: 700, whiteSpace: 'nowrap' }}>{s.count}× · AED {money(s.totalFils)}</span>
                          </button>
                          {s.vendor !== '(no vendor)' && (
                            <button type="button" title="Edit vendor" onClick={() => setEdit({ key, vendor: s.vendor, name: s.vendor, account: a.account })}
                              style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, opacity: 0.6, padding: '4px 6px' }}>✎</button>
                          )}
                        </div>
                        {editing && (
                          <div style={{ padding: '6px 6px 12px 20px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <input value={edit!.name} onChange={(e) => setEdit({ ...edit!, name: e.target.value })} placeholder="Vendor name"
                              style={{ border: `1px solid ${C.line}`, borderRadius: 8, padding: '8px 10px', fontSize: 12.5, fontWeight: 700, color: C.ink }} />
                            <select value={edit!.account} onChange={(e) => setEdit({ ...edit!, account: e.target.value })}
                              style={{ border: `1px solid ${C.line}`, borderRadius: 8, padding: '8px 10px', fontSize: 12.5, fontWeight: 700, color: C.ink, background: '#fff' }}>
                              {allAccounts.map((ac) => <option key={ac} value={ac}>{prettyCat(ac)}</option>)}
                            </select>
                            {editErr && <div style={{ fontSize: 11.5, color: C.red, fontWeight: 700 }}>⚠️ {editErr}</div>}
                            <div style={{ display: 'flex', gap: 8 }}>
                              <Button onClick={saveEdit} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                              <Button tone="ghost" onClick={() => setEdit(null)}>Cancel</Button>
                            </div>
                          </div>
                        )}
                        {sOpen && (
                          <div style={{ padding: '2px 6px 8px 20px' }}>
                            {rows === 'loading' && <div style={{ fontSize: 11.5, color: C.muted2, fontWeight: 600, padding: '4px 0' }}>Loading…</div>}
                            {Array.isArray(rows) && rows.length === 0 && <div style={{ fontSize: 11.5, color: C.muted2, padding: '4px 0' }}>No transactions.</div>}
                            {Array.isArray(rows) && rows.map((t: any) => (
                              <div key={t.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderTop: `1px solid ${C.lineSoft}` }}>
                                <span style={{ minWidth: 0 }}>
                                  <span style={{ fontSize: 11.5, color: C.ink, fontWeight: 600 }}>{fmtDate(t.spentOn)}</span>
                                  {t.description && <span style={{ fontSize: 11, color: C.muted2, fontWeight: 600 }}> · {t.description}</span>}
                                  {t.receiptUrl && <a href={t.receiptUrl} target="_blank" rel="noreferrer" style={{ fontSize: 10.5, color: C.pink, fontWeight: 800, marginInlineStart: 6, textDecoration: 'none' }}>receipt</a>}
                                </span>
                                <span style={{ fontSize: 11.5, color: C.ink, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>AED {money(t.amountFils)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </Panel>
    </div>
  );
}

// ── Sales & Get Paid (Invoices + Receipts) ───────────────────────────────────
function SalesTab({ isOwner }: { isOwner?: boolean }) {
  const [sub, setSub] = useState<'invoices' | 'receipts'>('receipts');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <SubBtn on={sub === 'receipts'} onClick={() => setSub('receipts')}>Sales receipts</SubBtn>
        <SubBtn on={sub === 'invoices'} onClick={() => setSub('invoices')}>Invoices</SubBtn>
      </div>
      {sub === 'invoices' ? <InvoicesList isOwner={isOwner} /> : <ReceiptsList isOwner={isOwner} />}
    </div>
  );
}
function SubBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} style={{
      border: 'none', borderBottom: `2.5px solid ${on ? C.pink : 'transparent'}`, background: 'none',
      color: on ? C.ink : C.muted, fontWeight: 800, fontSize: 13.5, padding: '6px 4px', cursor: 'pointer',
    }}>{children}</button>
  );
}

function InvoicesList({ isOwner }: { isOwner?: boolean }) {
  const [data, setData] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [sel, setSel] = useState<any>(null);
  const load = () => api.finInvoices().then(setData).catch(() => setData({ invoices: [] }));
  useEffect(() => { load(); }, []);
  if (!data) return <Spinner />;
  return (
    <Panel
      title="Invoices"
      action={<Button onClick={() => setCreating(true)}>+ New invoice</Button>}
    >
      {/* Invoice income totals are OWNER-only — managers must not see company income. */}
      {isOwner && (data.paidDisplay != null || data.unpaidDisplay != null) && (
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted2, marginBottom: 12 }}>
        Paid <b style={{ color: C.green }}>AED {data.paidDisplay ?? '0'}</b> · Unpaid <b style={{ color: C.red }}>AED {data.unpaidDisplay ?? '0'}</b>
      </div>
      )}
      {(data.invoices ?? []).length === 0 && <Empty>No invoices yet. Create one to bill a customer.</Empty>}
      {(data.invoices ?? []).map((inv: any) => (
        <DocRow key={inv.id} onClick={() => setSel(inv)}
          title={inv.customer_name}
          sub={`Invoice ${inv.number} · ${fmtDate(inv.issue_date)}${inv.status !== 'paid' && inv.amount_paid_fils > 0 ? ` · paid ${money(inv.amount_paid_fils)}, balance AED ${money(inv.balanceFils)}` : ''}`}
          amount={inv.totalDisplay}
          badge={<StatusBadge status={inv.status} overdueDays={inv.overdueDays} />}
          action={inv.status !== 'paid' ? <button style={linkBtn} onClick={async () => { await api.finSetInvoiceStatus(inv.id, 'paid'); load(); }}>Mark paid</button> : null}
        />
      ))}
      {creating && <DocForm kind="invoice" isOwner={isOwner} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />}
      {sel && <DocDetail doc={sel} kind="invoice" isOwner={isOwner} onClose={() => setSel(null)} onChanged={load} />}
    </Panel>
  );
}

/**
 * Add-on flow: pick an upcoming paid booking (or one passed in), then build the
 * extra products for it. Reused from the Sales page and a receipt's detail view.
 */
export function AddonFlow({ onClose, initialEventId }: { onClose: () => void; initialEventId?: string }) {
  const [eventId, setEventId] = useState(initialEventId ?? '');
  const [events, setEvents] = useState<any[] | null>(initialEventId ? [] : null);
  useEffect(() => {
    if (initialEventId) return;
    const today = dubaiToday(); // Dubai date, not UTC
    api.events()
      .then((list: any[]) => setEvents(
        (list || [])
          .filter((e) => String(e.event_date).slice(0, 10) >= today && e.order_status === 'paid' && e.phase !== 'Cancelled')
          .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date))),
      ))
      .catch(() => setEvents([]));
  }, [initialEventId]);

  if (eventId) {
    return (
      <Modal title="Add-on — build the extras" onClose={onClose}>
        <NewOrder addonEventId={eventId} />
      </Modal>
    );
  }
  return (
    <Modal title="Add-on — pick the booking" onClose={onClose}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 10 }}>Choose the upcoming booking to add to.</div>
      {!events ? <Spinner /> : events.length === 0 ? (
        <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, padding: 8 }}>No upcoming paid bookings to add to.</div>
      ) : (
        <div style={{ maxHeight: 380, overflowY: 'auto' }}>
          {events.map((e) => (
            <button key={e.id} onClick={() => setEventId(e.id)} style={{ ...rowBtn }}>
              <span style={{ fontWeight: 700, color: C.ink }}>{e.customer} · {fmtDate(e.event_date)}</span>
              <span style={{ fontSize: 11, color: C.muted }}>{e.id} · {e.emirate}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

function ReceiptsList({ isOwner }: { isOwner?: boolean }) {
  const [data, setData] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [newOrder, setNewOrder] = useState(false);
  const [addon, setAddon] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [sel, setSel] = useState<any>(null);
  const [refundPick, setRefundPick] = useState(false);
  const [refundTarget, setRefundTarget] = useState<any>(null);
  const [q, setQ] = useState('');
  const load = () => api.finReceipts().then(setData).catch(() => setData({ receipts: [] }));
  useEffect(() => { load(); }, []);

  const fixNames = async (file: File | undefined) => {
    if (!file) return;
    setFixing(true);
    try {
      const { parseSheetFile } = await import('../sheet');
      const grid = await parseSheetFile(file);
      const headerIdx = grid.findIndex((r) => r.some((c) => /transaction date|number|amount/i.test(String(c))));
      if (headerIdx < 0) { alert('Could not read that report.'); return; }
      const header = grid[headerIdx].map((c) => String(c).trim());
      const isDate = (s: any) => /^\d{1,2}\/\d{1,2}\/\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(String(s).trim());
      const dateCol = header.findIndex((h) => /transaction date|^date$/i.test(h));
      const numCol = header.findIndex((h) => /number|^num$|^no\.?$/i.test(h));
      let current = '';
      const map: Record<string, string> = {};
      for (const row of grid.slice(headerIdx + 1)) {
        const label = String(row[0] ?? '').trim();
        const dateVal = dateCol >= 0 ? String(row[dateCol] ?? '').trim() : '';
        if (!isDate(dateVal) && label && !/^total\b/i.test(label)) { current = label.replace(/\s*\(\d+\)\s*$/, '').trim(); continue; }
        if (!isDate(dateVal)) continue;
        const doc = numCol >= 0 ? String(row[numCol] ?? '').trim() : '';
        if (doc && current) map[doc] = current;
      }
      const entries = Object.entries(map);
      let updated = 0;
      for (let i = 0; i < entries.length; i += 400) { const r = await api.finAttribute(Object.fromEntries(entries.slice(i, i + 400))); updated += r.updated; }
      alert(`Fixed customer names on ${updated} receipts.`);
      load();
    } catch (e: any) { alert('Could not fix names: ' + (e?.message || '')); } finally { setFixing(false); }
  };

  if (!data) return <Spinner />;
  return (
    <Panel title="Sales receipts">
      {/* auto-fit: three equal 1fr columns of nowrap buttons were wider than a
          phone (the page scrolled sideways and "New manual receipt" / "Refund"
          were cut off). */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 12 }}>
        <Button onClick={() => setNewOrder(true)}>+ New order</Button>
        <Button tone="ghost" onClick={() => setAddon(true)}>+ Add-on</Button>
        <Button tone="ghost" onClick={() => setCreating(true)}>+ New manual receipt</Button>
        <Button tone="danger" onClick={() => setRefundPick(true)} style={{ gridColumn: '1 / -1' }}>↩ Refund</Button>
      </div>
      {data.totalDisplay != null && (
        <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted2, marginBottom: 6 }}>
          All-time sales collected: <b style={{ color: C.green }}>AED {data.totalDisplay}</b>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 2 }}>
            Total of every receipt (including imported past sales). Current <b>Cash on hand</b> — after expenses — is on the Accounting tab.
          </span>
        </div>
      )}
      {(data.receipts ?? []).some((r: any) => r.customer_name === 'Customer') && (
        <label style={{ display: 'inline-block', marginBottom: 12, fontSize: 11.5, fontWeight: 700, color: C.pinkDeep, cursor: fixing ? 'wait' : 'pointer' }}>
          {fixing ? 'Fixing names…' : '⚙ Fix customer names (upload the Sales by Customer Detail CSV)'}
          <input type="file" accept=".csv,.xlsx" disabled={fixing} style={{ display: 'none' }} onChange={(e) => fixNames(e.target.files?.[0])} />
        </label>
      )}
      {(data.receipts ?? []).length > 0 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="🔍 Search by name, mobile, or emirate…"
          style={{
            width: '100%', boxSizing: 'border-box', border: `1px solid ${C.line}`, borderRadius: 12,
            padding: '10px 13px', fontSize: 13, fontWeight: 600, outline: 'none', background: '#fff',
            color: C.ink, marginBottom: 12,
          }}
        />
      )}
      {(data.receipts ?? []).length === 0 && (
        <div style={{ textAlign: 'center', padding: '14px 4px' }}>
          <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, marginBottom: 10 }}>No receipts yet.</div>
          <Button tone="ghost" onClick={async () => { const r = await api.finImportHistory(); alert(`Loaded ${r.receipts} past sales.`); load(); }}>Load past sales history</Button>
        </div>
      )}
      {(() => {
        const s = q.trim().toLowerCase();
        const list = (data.receipts ?? []).filter((r: any) =>
          !s ||
          `${r.customer_name ?? ''} ${r.customer_phone ?? ''} ${r.city ?? ''} ${r.number ?? ''} ${r.event_for ?? ''} ${r.theme ?? ''}`
            .toLowerCase()
            .includes(s),
        );
        if (s && list.length === 0) {
          return <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, padding: '10px 2px' }}>No receipts match “{q}”.</div>;
        }
        // Group into months (list is already newest-first). The Owner sees a
        // per-month collected total in each divider; the Manager sees the
        // divider + count only (income totals stay the Owner's alone).
        const showTotals = data.totalDisplay != null;
        const monthKey = (d: any) => { const t = new Date(d); return isNaN(+t) ? '—' : `${t.getFullYear()}-${String(t.getMonth()).padStart(2, '0')}`; };
        const monthLabel = (d: any) => { const t = new Date(d); return isNaN(+t) ? 'Undated' : t.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
        // Receipts whose event date isn't decided yet (TBD) float to the TOP in
        // their own group, shown as "TBD" — not buried under a placeholder month.
        const tbdList = list.filter((r: any) => r.date_tbd);
        const dated = list.filter((r: any) => !r.date_tbd);
        const totals: Record<string, number> = {};
        const counts: Record<string, number> = {};
        // Use the NET total (gross − refunds), matching the server's own sum and
        // the opened receipt; a fully/partly refunded row shouldn't read PAID @ gross.
        for (const r of dated) { const k = monthKey(r.date); totals[k] = (totals[k] ?? 0) + Number(r.netTotalFils ?? r.total_fils ?? 0); counts[k] = (counts[k] ?? 0) + 1; }
        const out: ReactNode[] = [];
        const receiptRow = (r: any, tbd: boolean) => {
          const refunded = Number(r.refundedFils ?? 0) || 0;
          const net = Number(r.netTotalFils ?? (Number(r.total_fils) - refunded));
          const badge = r.event_cancelled
            ? <span style={{ ...pill, background: C.redSoft, color: C.red }}>CANCELLED</span>
            : refunded <= 0
            ? <span style={{ ...pill, background: C.greenSoft, color: C.green }}>PAID</span>
            : net <= 0
              ? <span style={{ ...pill, background: C.redSoft, color: C.red }}>REFUNDED</span>
              : <span style={{ ...pill, background: C.yellowSoft, color: C.yellowInk }}>PART. REFUND</span>;
          return (
            <DocRow key={r.id} onClick={() => setSel(r)}
              title={r.customer_name} sub={`EV-${r.number} · ${tbd ? 'TBD' : fmtDate(r.date)}${r.city ? ` · ${r.city}` : ''}`}
              amount={r.netTotalDisplay ?? r.totalDisplay}
              badge={badge}
            />
          );
        };
        if (tbdList.length) {
          const tbdTotal = tbdList.reduce((s: number, r: any) => s + Number(r.netTotalFils ?? r.total_fils ?? 0), 0);
          out.push(
            <div key="m-tbd" style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4, marginBottom: 6, paddingBottom: 6, borderBottom: `2px solid ${C.line}` }}>
              <span style={{ ...fredoka(14), color: C.ink }}>🗓️ Date to be confirmed</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>· {tbdList.length} receipt{tbdList.length > 1 ? 's' : ''}</span>
              {showTotals && <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800, color: C.green }}>AED {money(tbdTotal)}</span>}
            </div>,
          );
          for (const r of tbdList) out.push(receiptRow(r, true));
        }
        let cur: string | null = null;
        for (const r of dated) {
          const k = monthKey(r.date);
          if (k !== cur) {
            cur = k;
            out.push(
              <div key={`m-${k}`} style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: out.length ? 16 : 4, marginBottom: 6, paddingBottom: 6, borderBottom: `2px solid ${C.line}` }}>
                <span style={{ ...fredoka(14), color: C.ink }}>{monthLabel(r.date)}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.muted }}>· {counts[k]} receipt{counts[k] > 1 ? 's' : ''}</span>
                {showTotals && (
                  <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800, color: C.green }}>AED {money(totals[k])}</span>
                )}
              </div>,
            );
          }
          out.push(receiptRow(r, false));
        }
        return out;
      })()}
      {creating && <DocForm kind="receipt" isOwner={isOwner} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load(); }} />}
      {newOrder && (
        <Modal title="New order — send a link" onClose={() => setNewOrder(false)}>
          <NewOrder />
        </Modal>
      )}
      {addon && <AddonFlow onClose={() => setAddon(false)} />}
      {sel && <DocDetail doc={sel} kind="receipt" isOwner={isOwner} onClose={() => setSel(null)} onChanged={load} />}
      {refundPick && (
        <RefundPicker
          receipts={data.receipts ?? []}
          onPick={(r) => { setRefundTarget(r); setRefundPick(false); }}
          onClose={() => setRefundPick(false)}
        />
      )}
      {refundTarget && refundTarget.order_id && (
        <RefundDialog
          orderId={refundTarget.order_id}
          lineItems={refundTarget.lineItems ?? []}
          customerName={refundTarget.customer_name}
          remainingFils={Number(refundTarget.total_fils ?? 0) - (Number(refundTarget.refundedFils ?? 0) || 0)}
          onDone={() => load()}
          onClose={() => setRefundTarget(null)}
        />
      )}
    </Panel>
  );
}

// ── Expenses ─────────────────────────────────────────────────────────────────
function ReceiptViewer({ url, onClose }: { url: string; onClose: () => void }) {
  const isPdf = /\.pdf(\?|$)/i.test(url);
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.72)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ position: 'relative', maxWidth: '94vw', maxHeight: '90vh' }}>
        <button type="button" onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: -14, insetInlineEnd: -14, width: 34, height: 34, borderRadius: '50%', border: 'none', background: '#fff', color: C.ink, fontWeight: 800, fontSize: 16, cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,.35)', zIndex: 1 }}>✕</button>
        {isPdf ? (
          <iframe src={url} title="Receipt" style={{ width: '94vw', height: '86vh', border: 'none', borderRadius: 12, background: '#fff' }} />
        ) : (
          <img src={url} alt="Receipt" style={{ maxWidth: '94vw', maxHeight: '86vh', objectFit: 'contain', borderRadius: 12, background: '#fff' }} />
        )}
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <a href={url} target="_blank" rel="noreferrer" style={{ color: '#fff', fontWeight: 700, fontSize: 12.5 }}>Open full size ↗</a>
        </div>
      </div>
    </div>
  );
}

function ExpensesTab({ role }: { role?: string }) {
  // Finance review: "this month" in Dubai time, not the phone's clock.
  const thisMonth = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const expReq = useRef(0);
  // Finance review 2: the Bank Inbox reloads with the list (after a delete the bank row returns to it).
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const searching = search.trim().length > 0;
  const load = () => {
    const my = ++expReq.current;
    return (searching ? api.expenses(undefined, search.trim()) : api.expenses(month))
      .then((r) => { if (my === expReq.current) { setData(r); setLoadErr(null); setReloadKey((n) => n + 1); } })
      .catch(() => { if (my === expReq.current) setLoadErr('Could not load expenses. Pull down to refresh.'); });
  };
  useEffect(() => {
    const t = setTimeout(load, searching ? 300 : 0); // debounce while typing a search
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, search]);
  if (!data && loadErr) return <Empty>⚠️ {loadErr}</Empty>;
  if (!data) return <Spinner />;
  const rows = data.expenses ?? [];
  // Search: the server's total covers every match (only the first 300 rows are listed).
  const total = searching && data.searchTotalFils != null ? Number(data.searchTotalFils) : rows.reduce((s: number, e: any) => s + (Number(e.amount_fils) || 0), 0);
  const matchCount = searching && data.searchCount != null ? Number(data.searchCount) : rows.length;
  const shiftMonth = (delta: number) => {
    const [y, mo] = month.split('-').map(Number);
    const d = new Date(y, mo - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  return (
    <>
    <BankReview role={role} categories={data.categories ?? []} onApproved={load} reloadKey={reloadKey} />
    <Panel title="Expenses" action={
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button onClick={() => setCreating(true)}>+ New expense</Button>
      </div>
    }>
      {/* Search across ALL months by account name, supplier, or exact amount. */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="🔎 Search by account, vendor, or amount…"
        style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #e7dfe3', borderRadius: 10, padding: '9px 12px', fontWeight: 600, fontSize: 12.5, color: C.ink, marginBottom: 10 }}
      />
      {/* Month navigator — imported QuickBooks expenses sit on their original
          (historical) dates, so browse past months to see them. Hidden while searching. */}
      {!searching && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <button type="button" style={linkBtn} onClick={() => shiftMonth(-1)}>‹ Prev</button>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || thisMonth)}
            style={{ border: '1px solid #e7dfe3', borderRadius: 8, padding: '5px 9px', fontWeight: 700, fontSize: 12.5, color: C.ink }}
          />
          <button type="button" style={linkBtn} onClick={() => shiftMonth(1)}>Next ›</button>
        </div>
      )}
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted2, marginBottom: 12 }}>
        {searching ? `Results: ` : 'Total: '}
        <b style={{ color: C.ink }}>AED {money(total)}</b> · {matchCount} item(s){matchCount > rows.length ? ` (showing ${rows.length})` : ''}
        {loadErr && <span style={{ color: C.red }}> · ⚠️ {loadErr}</span>}
      </div>
      {rows.length === 0 && <Empty>{searching ? 'No matching expenses.' : 'No expenses in this month. Use ‹ Prev to browse imported history.'}</Empty>}
      {rows.map((e: any) => (
        <DocRow key={e.id}
          title={prettyCat(e.category)}
          sub={`${fmtDate(e.spent_on)}${e.vendor ? ' · ' + e.vendor : ''}${e.ref_no ? ' · Invoice #' + e.ref_no : ''}${e.event_id ? ' · ' + e.event_id : ''}${e.project ? ' · Project: ' + e.project : ''}`}
          badge={itemsSummary(e.line_items) ? <div style={{ fontSize: 11.5, color: C.ink, fontWeight: 600, marginTop: 2 }}>🛒 {itemsSummary(e.line_items)}</div> : undefined}
          amount={money(Number(e.amount_fils))}
          action={
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              {e.receipt_url && (
                <button type="button" style={linkBtn} onClick={() => setViewing(e.receipt_url)}>🧾 Receipt</button>
              )}
              <button type="button" style={linkBtn} onClick={() => setEditing(e)}>Edit</button>
              <button type="button" style={{ ...linkBtn, color: C.red }} onClick={async () => { if (confirm('Delete this expense?')) { try { await api.deleteExpense(e.id); } catch { alert('Could not delete it. Try again.'); } load(); } }}>Delete</button>
            </div>
          }
        />
      ))}
      {creating && <ExpenseForm categories={data.categories ?? []} onClose={() => setCreating(false)} onSaved={(d?: string) => { setCreating(false); if (d && !searching && d.slice(0, 7) !== month) setMonth(d.slice(0, 7)); else load(); }} />}
      {editing && <EditExpenseForm expense={editing} categories={data.categories ?? []} onClose={() => setEditing(null)} onSaved={(d?: string) => { setEditing(null); if (d && !searching && d.slice(0, 7) !== month) setMonth(d.slice(0, 7)); else load(); }} />}
      {viewing && <ReceiptViewer url={viewing} onClose={() => setViewing(null)} />}
    </Panel>
    </>
  );
}

/**
 * Supplier autocomplete: type a name and matching suppliers from our list drop
 * down live; tap one to fill it, or keep typing to enter a brand-new supplier.
 * Built by hand (not <datalist>, which iOS Safari ignores).
 */
function SupplierField({ value, suppliers, onChange }: { value: string; suppliers: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const matches = (q ? suppliers.filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q) : suppliers).slice(0, 8);
  const show = open && matches.length > 0;
  const fs = { fontFamily: 'inherit', fontSize: 12.5, padding: '7px 9px', borderRadius: 9, border: `1px solid ${C.line}`, background: '#fff', color: C.ink, width: '100%', boxSizing: 'border-box' as const };
  return (
    <div style={{ position: 'relative' }}>
      <input value={value} placeholder="Vendor name" style={fs}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {show && (
        <div style={{ position: 'absolute', top: '100%', insetInlineStart: 0, insetInlineEnd: 0, zIndex: 30, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 9, marginTop: 2, boxShadow: '0 8px 22px rgba(0,0,0,.14)', maxHeight: 210, overflowY: 'auto' }}>
          {matches.map((s) => (
            <div key={s} onMouseDown={(e) => { e.preventDefault(); onChange(s); setOpen(false); }}
              style={{ padding: '9px 11px', fontSize: 12.5, fontWeight: 600, color: C.ink, cursor: 'pointer', borderBottom: `1px solid ${C.line}` }}>
              {s}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Expenses awaiting approval — pending transactions from bank / Tabby / Tamara
 * emails, shown at the top of the Expenses page. Owner + Marsha can approve →
 * it posts as an expense under the chosen account and supplier. Only the OWNER
 * can reject. Renders nothing when there's nothing to review.
 */
function BankReview({ role, categories, onApproved, reloadKey = 0 }: { role?: string; categories: string[]; onApproved: () => void; reloadKey?: number }) {
  const isOwner = role === 'owner';
  const [rows, setRows] = useState<any[] | null>(null);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [cat, setCat] = useState<Record<string, string>>({});
  const [vendor, setVendor] = useState<Record<string, string>>({});
  const [amt, setAmt] = useState<Record<string, string>>({}); // manual amount for rows captured at 0
  const [items, setItems] = useState<Record<string, ItemRow[]>>({});
  const [charges, setCharges] = useState<Record<string, Charges>>({});
  const [err, setErr] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [mAmt, setMAmt] = useState('');
  const [mMerch, setMMerch] = useState('');
  const [vendorAcct, setVendorAcct] = useState<Record<string, string>>({});
  // Which row the last message belongs to — shown right under THAT row's
  // buttons. All hooks stay ABOVE the loading return (a hook after it crashed).
  const [errRow, setErrRow] = useState<number | null>(null);

  useEffect(() => {
    api.bankTransactions('pending').then((r) => setRows(Array.isArray(r) ? r : [])).catch(() => setRows([]));
    api.suppliers().then((d: any) => {
      const names = (d?.rows ?? []).map((s: any) => s.name ?? s.vendor ?? s.supplier).filter(Boolean);
      setSuppliers(Array.from(new Set(names)).sort() as string[]);
    }).catch(() => setSuppliers([]));
    api.vendorAccounts().then((r) => setVendorAcct(r.map || {})).catch(() => setVendorAcct({}));
  }, [reloadKey]);
  // When a known vendor is chosen, auto-fill that row's account from history.
  const pickVendor = (id: string, val: string) => {
    setVendor((v) => ({ ...v, [id]: val }));
    const a = vendorAcct[val.trim().toLowerCase()];
    if (a && categories.includes(a)) setCat((c) => ({ ...c, [id]: a }));
  };

  if (rows === null) return null; // still loading
  // Owner's rule (2026-11-10): Marsha only sees normal expenses. Rows the system
  // isn't sure about ("close to" another payment) are shown to the OWNER only;
  // exact duplicates and customer refund payouts never reach this list at all.
  const shown = isOwner ? rows : rows.filter((r) => !r.possible_dup_of);

  const tag = (s?: string) => s === 'tabby' ? 'Tabby' : s === 'tamara' ? 'Tamara' : s === 'rakbank' ? 'RAKBANK' : s === 'wio' ? 'Wio' : s === 'manual' ? 'Manual' : null;

  async function addManual() {
    const fils = parseAedFils(mAmt);
    setErrRow(null);
    if (fils <= 0) { setErr('Enter an amount.'); return; }
    setBusy('manual'); setErr(null);
    try {
      await api.bankTxManual({ amountFils: fils, merchant: mMerch.trim() || undefined, source: 'manual' });
      setMAmt(''); setMMerch(''); setAdding(false);
      const r = await api.bankTransactions('pending');
      setRows(Array.isArray(r) ? r : []);
      onApproved();
    } catch (e: any) { setErr(e?.message || 'Could not add — please try again.'); } finally { setBusy(null); }
  }

  async function approve(r: any) {
    setErrRow(r.id);
    const category = cat[r.id] ?? '';
    if (!category) { setErr('Please choose an account for each transaction before approving.'); return; }
    const v = (vendor[r.id] ?? r.merchant ?? '').trim();
    if (!v) { setErr('Please enter a vendor before approving — vendor is required on every expense.'); return; }
    // Amount: use the typed amount for rows captured at 0, else the row's amount.
    const typed = parseAedFils(amt[r.id] ?? '');
    const amountFils = typed > 0 ? typed : Number(r.amount_fils);
    if (!(amountFils > 0)) { setErr('Please enter the amount before approving.'); return; }
    const lineItems = itemsPayload(items[r.id] ?? []);
    if (expenseNeedsItems(category) && lineItems.length === 0) { setErr('Add the items bought, one by one (name + quantity), before approving.'); return; }
    setBusy(r.id); setErr(null);
    try {
      await api.bankTxApprove(r.id, { category, vendor: v, amountFils, lineItems, charges: chargesPayload(charges[r.id] ?? blankCharges()) });
      setRows((rs) => rs?.filter((x) => x.id !== r.id) ?? rs);
      onApproved();
    } catch (e: any) { setErr(e?.message || 'Could not approve — please try again.'); } finally { setBusy(null); }
  }
  async function reject(r: any) {
    if (!isOwner) return;
    setErrRow(r.id);
    setBusy(r.id); setErr(null);
    try {
      await api.bankTxIgnore(r.id);
      setRows((rs) => rs?.filter((x) => x.id !== r.id) ?? rs);
    } catch (e: any) { setErr(e?.message || 'Could not reject.'); } finally { setBusy(null); }
  }
  async function upload(r: any, file: File) {
    setBusy(r.id); setErr(null); setErrRow(r.id);
    try {
      const url = await api.uploadImage(file, 'receipts');
      await api.bankTxReceipt(r.id, url);
      setRows((rs) => rs?.map((x) => x.id === r.id ? { ...x, receipt_url: url } : x) ?? rs);
    } catch { setErr('Could not upload the receipt — please try again.'); } finally { setBusy(null); }
  }

  const fieldStyle = { fontFamily: 'inherit', fontSize: 12.5, padding: '7px 9px', borderRadius: 9, border: `1px solid ${C.line}`, background: '#fff', color: C.ink } as const;

  return (
    <Panel
      title={`🧾 Expenses needing approval (${shown.length})`}
      style={{ marginBottom: 14, border: `1px solid ${C.pink}` }}
      action={<button onClick={() => { setAdding((v) => !v); setErr(null); }} style={{ ...fieldStyle, fontWeight: 800, color: C.pinkDeep, borderColor: C.pink, cursor: 'pointer' }}>{adding ? 'Close' : '+ Add expense'}</button>}
    >
      {err && errRow == null && <div style={{ color: C.red, fontWeight: 700, fontSize: 12.5, marginBottom: 8 }}>{err}</div>}
      {adding && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', border: `1px dashed ${C.pink}`, borderRadius: 12, padding: 10, marginBottom: 10 }}>
          <input value={mMerch} onChange={(e) => setMMerch(e.target.value)} placeholder="Where (e.g. ADNOC)" style={{ ...fieldStyle, flex: 1, minWidth: 130 }} />
          <input value={mAmt} onChange={(e) => setMAmt(e.target.value)} inputMode="decimal" placeholder="Amount AED" style={{ ...fieldStyle, width: 120 }} />
          <button onClick={addManual} disabled={busy === 'manual'} style={{ ...fieldStyle, fontWeight: 800, color: '#fff', background: C.pink, borderColor: C.pink, cursor: 'pointer' }}>{busy === 'manual' ? 'Adding…' : 'Add for approval'}</button>
        </div>
      )}
      {shown.length === 0 && !adding && <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600 }}>Nothing pending. Tap “+ Add expense” to log a Wio/cash spend for approval.</div>}
      <div style={{ display: 'grid', gap: 10 }}>
        {shown.map((r) => (
          <div key={r.id} style={{ border: `1px solid ${C.line}`, borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              {Number(r.amount_fils) > 0 ? (
                <div style={{ fontSize: 18, fontWeight: 800, color: r.direction === 'credit' ? C.mintDeep : C.ink, fontVariantNumeric: 'tabular-nums' }}>
                  {r.direction === 'credit' ? '+' : ''}AED {r.amountDisplay}
                </div>
              ) : (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: C.ink }}>AED</span>
                  <input
                    value={amt[r.id] ?? ''} inputMode="decimal" placeholder="0.00"
                    onChange={(e) => setAmt((a) => ({ ...a, [r.id]: e.target.value }))}
                    style={{ ...fieldStyle, width: 96, fontWeight: 800 }}
                  />
                </label>
              )}
              {tag(r.source) && <span style={{ fontSize: 11, fontWeight: 800, color: C.pinkDeep, background: C.pinkSoft, borderRadius: 8, padding: '2px 8px' }}>{tag(r.source)}</span>}
              <div style={{ flex: 1 }} />
              <div style={{ fontSize: 12.5, color: C.muted2, fontWeight: 700 }}>📅 {fmtDate(r.posted_on)}</div>
            </div>
            {r.possible_dup_of && (
              // Owner-only: the system wasn't sure (close amount / date) — the owner decides.
              <div style={{ marginTop: 8, fontSize: 12.5, fontWeight: 800, color: '#7a5a00', background: '#fff4c2', border: '1px solid #f2d36b', borderRadius: 9, padding: '6px 10px' }}>
                {String(r.possible_dup_of).startsWith('customer refund')
                  ? <>⚠️ This looks like a customer refund — don't approve as an expense <span style={{ fontWeight: 600 }}>({r.possible_dup_of})</span></>
                  : <>⚠️ Owner check: {r.possible_dup_of} — same payment twice? Approve only if it's a different spend.</>}
              </div>
            )}

            <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
              <label style={{ display: 'grid', gap: 3 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.muted2 }}>Vendor</span>
                <SupplierField value={vendor[r.id] ?? r.merchant ?? ''} suppliers={suppliers}
                  onChange={(val) => pickVendor(r.id, val)} />
              </label>
              <label style={{ display: 'grid', gap: 3 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.muted2 }}>Account</span>
                <select value={cat[r.id] ?? ''} onChange={(e) => setCat((c) => ({ ...c, [r.id]: e.target.value }))} style={{ ...fieldStyle, width: '100%' }}>
                  <option value="">— Select account —</option>
                  {categories.map((c) => <option key={c} value={c}>{prettyCat(c)}</option>)}
                </select>
              </label>
            </div>
            {(cat[r.id] ?? '') && (
              <div style={{ marginTop: 10 }}>
                <ItemsEditor rows={items[r.id] ?? [blankItem()]} setRows={(rs) => setItems((m) => ({ ...m, [r.id]: rs }))}
                  charges={charges[r.id] ?? blankCharges()} setCharges={(c) => setCharges((m) => ({ ...m, [r.id]: c }))}
                  required={expenseNeedsItems(cat[r.id])} amountFils={parseAedFils(amt[r.id] ?? '') || Number(r.amount_fils)} />
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 10 }}>
              <label style={{ fontSize: 12.5, fontWeight: 700, color: C.pinkDeep, cursor: 'pointer', border: `1px dashed ${C.pink}`, borderRadius: 9, padding: '7px 10px', background: C.pinkSoft }}>
                {r.receipt_url ? '✓ Receipt — change' : '📎 Receipt'}
                <input type="file" accept="image/*,application/pdf" hidden disabled={busy === r.id}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(r, f); }} />
              </label>
              {r.receipt_url && <button type="button" style={linkBtn} onClick={() => setViewing(r.receipt_url)}>🧾 View</button>}
              <div style={{ flex: 1 }} />
              <Button onClick={() => approve(r)} disabled={busy === r.id}>{busy === r.id ? '…' : '✅ Approve'}</Button>
              {isOwner && (
                <button type="button" onClick={() => reject(r)} disabled={busy === r.id}
                  style={{ fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', borderRadius: 9, padding: '8px 12px', border: `1px solid ${C.line}`, background: '#fff', color: C.muted2 }}>🚫 Reject</button>
              )}
            </div>
            {err && errRow === r.id && (
              <div role="alert" style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, background: C.redSoft, color: C.red, fontWeight: 800, fontSize: 12.5 }}>⚠️ {err}</div>
            )}
          </div>
        ))}
      </div>
      {viewing && <ReceiptViewer url={viewing} onClose={() => setViewing(null)} />}
    </Panel>
  );
}


// ── Items bought (owner's rule, Nov 2026) ───────────────────────────────────
// Every purchase expense lists what was bought, one item per row, under the
// receipt — so the photo, the amount and the items are all clear.
type ItemRow = { name: string; qty: string; price: string };
const blankItem = (): ItemRow => ({ name: '', qty: '1', price: '' });
const itemsFromExpense = (li: any): ItemRow[] => {
  const arr = Array.isArray(li) ? li : [];
  return arr.length
    ? arr.map((x: any) => ({ name: String(x.name ?? ''), qty: String(x.qty ?? 1), price: x.unitFils ? String(Number(x.unitFils) / 100) : '' }))
    : [blankItem()];
};
const itemsPayload = (rows: ItemRow[]) =>
  cleanExpenseItems(rows.map((r) => ({ name: r.name, qty: Number(r.qty) || 1, unitFils: r.price.trim() ? parseAedFils(r.price) : null })));
const itemsSummary = (li: any): string => {
  const arr = Array.isArray(li) ? li : [];
  if (!arr.length) return '';
  const s = arr.slice(0, 4).map((x: any) => `${x.qty > 1 ? x.qty + '× ' : ''}${x.name}`).join(', ');
  return arr.length > 4 ? `${s} +${arr.length - 4} more` : s;
};

type Charges = { vat: string; delivery: string; discount: string; other: string };
const blankCharges = (): Charges => ({ vat: '', delivery: '', discount: '', other: '' });
const chargesFromExpense = (c: any): Charges => {
  const f = (v: any) => (Number(v) > 0 ? String(Number(v) / 100) : '');
  return { vat: f(c?.vatFils), delivery: f(c?.deliveryFils), discount: f(c?.discountFils), other: f(c?.otherFils) };
};
const chargesPayload = (c: Charges) => cleanExpenseCharges({
  vatFils: parseAedFils(c.vat), deliveryFils: parseAedFils(c.delivery), discountFils: parseAedFils(c.discount), otherFils: parseAedFils(c.other),
});

function ItemsEditor({ rows, setRows, charges, setCharges, required, amountFils }: {
  rows: ItemRow[]; setRows: (r: ItemRow[]) => void; charges: Charges; setCharges: (c: Charges) => void; required: boolean; amountFils?: number;
}) {
  const set = (i: number, k: keyof ItemRow, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const setC = (k: keyof Charges, v: string) => setCharges({ ...charges, [k]: v });
  const items = itemsPayload(rows);
  const anyPrice = items.some((i) => (i.unitFils ?? 0) > 0);
  const allPriced = items.length > 0 && items.every((i) => (i.unitFils ?? 0) > 0);
  const { subtotalFils, totalFils } = expenseItemsTotal(items, chargesPayload(charges));
  const diff = amountFils && amountFils > 0 ? totalFils - amountFils : 0;
  const matches = allPriced && amountFils && amountFils > 0 && Math.abs(diff) <= 100; // within 1 AED rounding
  const cell: CSSProperties = { ...input, marginBottom: 0 };
  const chargeRow = (k: keyof Charges, label: string, extra?: ReactNode) => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 6, alignItems: 'center', marginBottom: 5 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: C.muted2, display: 'flex', alignItems: 'center', gap: 6 }}>{label}{extra}</span>
      <input value={charges[k]} onChange={(e) => setC(k, e.target.value)} inputMode="decimal" placeholder="0.00" style={cell} />
    </div>
  );
  return (
    <div style={{ marginBottom: 12, border: `1px solid ${required ? C.pink : C.line}`, borderRadius: 12, padding: 10, background: required ? C.pinkSoft : '#fff' }}>
      <div style={{ fontSize: 11.5, fontWeight: 800, color: required ? C.pinkDeep : C.muted, marginBottom: 6 }}>
        🛒 Items bought {required ? '* (one by one)' : '(optional for this account)'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 54px 78px 26px', gap: 6, fontSize: 10.5, fontWeight: 700, color: C.muted, marginBottom: 4 }}>
        <span>Item</span><span>Qty</span><span>Price/each</span><span />
      </div>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 54px 78px 26px', gap: 6, marginBottom: 6 }}>
          <input value={r.name} onChange={(e) => set(i, 'name', e.target.value)} placeholder="e.g. Pink balloons 12in" style={cell} maxLength={160} />
          <input value={r.qty} onChange={(e) => set(i, 'qty', e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" style={cell} />
          <input value={r.price} onChange={(e) => set(i, 'price', e.target.value)} inputMode="decimal" placeholder="opt." style={cell} />
          <button type="button" aria-label="Remove item" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blankItem()])}
            style={{ border: 'none', background: 'none', color: C.muted, fontSize: 16, fontWeight: 800, cursor: 'pointer', padding: 0 }}>×</button>
        </div>
      ))}
      <button type="button" onClick={() => setRows([...rows, blankItem()])}
        style={{ border: `1px dashed ${C.pink}`, background: '#fff', color: C.pinkDeep, borderRadius: 9, padding: '6px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
        ＋ Add item
      </button>

      {/* The rest of the receipt, so items + VAT + delivery − discount = the total. */}
      <div style={{ borderTop: `1px dashed ${C.line}`, marginTop: 10, paddingTop: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, marginBottom: 6 }}>Rest of the receipt (if any)</div>
        {anyPrice && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, color: C.muted2, marginBottom: 5 }}>
            <span>Items subtotal</span><span>AED {money(subtotalFils)}</span>
          </div>
        )}
        {chargeRow('vat', 'VAT', anyPrice ? (
          <button type="button" onClick={() => setC('vat', (Math.round(subtotalFils * 0.05) / 100).toFixed(2))}
            style={{ border: `1px solid ${C.line}`, background: '#fff', color: C.pinkDeep, borderRadius: 7, padding: '2px 7px', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}>+5%</button>
        ) : null)}
        {chargeRow('delivery', 'Delivery / shipping')}
        {chargeRow('discount', 'Discount (−)')}
        {chargeRow('other', 'Other fees')}
        {allPriced && amountFils ? (
          <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 6, color: matches ? C.green : C.red }}>
            {matches
              ? `✓ Adds up to the receipt: AED ${money(totalFils)}`
              : `Adds up to AED ${money(totalFils)}: ${diff > 0 ? 'AED ' + money(diff) + ' more' : 'AED ' + money(-diff) + ' less'} than the amount (AED ${money(amountFils)})`}
          </div>
        ) : anyPrice ? (
          <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted2, marginTop: 6 }}>Add a price to every item to check it against the total.</div>
        ) : null}
      </div>
    </div>
  );
}

function ExpenseForm({ categories, onClose, onSaved }: { categories: string[]; onClose: () => void; onSaved: (spentOn?: string) => void }) {
  // Finance review 2: every manual expense was saved as «cash», but Eventana pays by card or transfer.
  const [payMethod, setPayMethod] = useState('card');
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [supplier, setSupplier] = useState('');
  const [supOpen, setSupOpen] = useState(false);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newSupplier, setNewSupplier] = useState('');
  const [category, setCategory] = useState(categories[0] ?? 'other');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [spentOn, setSpentOn] = useState(dubaiToday());
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [refNo, setRefNo] = useState('');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [vendorAcct, setVendorAcct] = useState<Record<string, string>>({});
  const [items, setItems] = useState<ItemRow[]>([blankItem()]);
  const [charges, setCharges] = useState<Charges>(blankCharges());
  useEffect(() => { api.suppliers().then((r) => setSuppliers(r.rows)).catch(() => setSuppliers([])); }, []);
  useEffect(() => { api.vendorAccounts().then((r) => setVendorAcct(r.map || {})).catch(() => setVendorAcct({})); }, []);
  // Pick a vendor and auto-fill its usual account (learned from history).
  const applyVendor = (name: string) => {
    setSupplier(name);
    const a = vendorAcct[name.trim().toLowerCase()];
    if (a && categories.includes(a)) setCategory(a);
  };
  // Attach the receipt photo to the expense.
  const handleReceipt = async (f: File) => {
    setUploading(true); setErr(null);
    let url: string | null = null;
    try { url = await api.uploadImage(f, 'receipts'); setReceiptUrl(url); }
    catch (e: any) { setErr(e?.message ?? 'Upload failed'); }
    finally { setUploading(false); }
  };
  const addNew = async () => {
    const name = newSupplier.trim(); if (!name) return;
    try { await api.supplierCreate({ name }); const r = await api.suppliers(); setSuppliers(r.rows); setSupplier(name); setAddingSupplier(false); setNewSupplier(''); }
    catch (e: any) { setErr(e?.message || 'Could not add supplier.'); }
  };
  const save = async () => {
    if (!supplier.trim()) { setErr('Vendor is required — pick or type a vendor.'); return; }
    const fils = parseAedFils(amount);
    if (fils <= 0) { setErr('Enter an amount.'); return; }
    const lineItems = itemsPayload(items);
    if (expenseNeedsItems(category) && lineItems.length === 0) { setErr('Add the items bought, one by one (name + quantity).'); return; }
    setBusy(true); setErr(null);
    try {
      await api.addExpense({ category, description: description || prettyCat(category), amountFils: fils, vendor: supplier.trim(), spentOn, receiptUrl: receiptUrl || null, paymentMethod: payMethod, lineItems, charges: chargesPayload(charges), refNo: refNo.trim() || null });
      onSaved(spentOn);
    } catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setBusy(false); }
  };
  return (
    <Modal title="New expense" onClose={onClose} onSave={save} busy={busy || uploading} err={err}>
      <Field label="Receipt (optional)">
        <label style={{ ...input, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, color: receiptUrl ? C.green : C.pinkDeep, fontWeight: 700 }}>
          {uploading ? 'Uploading…' : receiptUrl ? '✓ Attached — tap to replace' : '📸 Snap or upload receipt'}
          <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleReceipt(f); }} />
        </label>
      </Field>
      {receiptUrl && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <a href={receiptUrl} target="_blank" rel="noreferrer"><img src={receiptUrl} alt="receipt" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 10, border: `1px solid ${C.line}` }} /></a>
        </div>
      )}
      <Field label="Vendor *">
        {addingSupplier ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} placeholder="New vendor name" style={input} autoFocus />
            <Button onClick={addNew}>Add</Button>
            <Button tone="ghost" onClick={() => setAddingSupplier(false)}>✕</Button>
          </div>
        ) : (
          // Custom tap-to-pick list. Native <datalist> is unreliable on iOS
          // Safari (the suggestions never drop down), which is why suppliers
          // "weren't showing" — this renders our own list so they always do.
          <div style={{ position: 'relative' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={supplier}
                onChange={(e) => { setSupplier(e.target.value); setSupOpen(true); }}
                onFocus={() => setSupOpen(true)}
                onBlur={() => { setTimeout(() => setSupOpen(false), 150); applyVendor(supplier); }}
                placeholder="Type to search vendor…"
                style={input}
              />
              <Button tone="ghost" onClick={() => setAddingSupplier(true)}>+ New</Button>
            </div>
            {supOpen && (() => {
              const needle = supplier.trim().toLowerCase();
              const matches = (needle
                ? suppliers.filter((s) => String(s.name).toLowerCase().includes(needle))
                : suppliers
              ).slice(0, 8);
              if (matches.length === 0) return null;
              return (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: C.shadowLg, marginTop: 4, maxHeight: 220, overflowY: 'auto' }}>
                  {matches.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={(e) => { e.preventDefault(); applyVendor(String(s.name)); setSupOpen(false); }}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 13px', border: 'none', borderBottom: `1px solid ${C.lineSoft}`, background: 'transparent', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: C.ink }}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
      </Field>
      <Field label="Date"><input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} style={input} /></Field>
      <Field label="Invoice number"><input value={refNo} onChange={(e) => setRefNo(e.target.value)} style={input} maxLength={60} placeholder="As printed on the invoice" /></Field>
      <Field label="Type of expense *">
        <select value={category} onChange={(e) => setCategory(e.target.value)} style={input}>
          {categories.map((c) => <option key={c} value={c}>{prettyCat(c)}</option>)}
        </select>
      </Field>
      <Field label="Paid with"><select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={input}>
        <option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="cash">Cash</option><option value="other">Other</option>
      </select></Field>
      <Field label="Amount (AED) *"><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} style={input} placeholder="0.00" /></Field>
      <ItemsEditor rows={items} setRows={setItems} charges={charges} setCharges={setCharges} required={expenseNeedsItems(category)} amountFils={parseAedFils(amount)} />
      <Field label="Description / memo"><input value={description} onChange={(e) => setDescription(e.target.value)} style={input} /></Field>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.muted2 }}>Paid from: <b style={{ color: C.ink }}>Cash on hand</b></div>
    </Modal>
  );
}

function EditExpenseForm({ expense, categories = [], onClose, onSaved }: { expense: any; categories?: string[]; onClose: () => void; onSaved: (spentOn?: string) => void }) {
  const [category, setCategory] = useState<string>(expense.category || 'other');
  const [vendor, setVendor] = useState<string>(expense.vendor || '');
  const [amount, setAmount] = useState<string>(String((Number(expense.amount_fils) || 0) / 100));
  const [description, setDescription] = useState<string>(expense.description || '');
  const [spentOn, setSpentOn] = useState<string>(String(expense.spent_on || '').slice(0, 10));
  const [receiptUrl, setReceiptUrl] = useState<string | null>(expense.receipt_url ?? null);
  const [refNo, setRefNo] = useState<string>(expense.ref_no ?? '');
  const [eventId, setEventId] = useState<string>(expense.event_id ?? '');
  const [project, setProject] = useState<string>(expense.project ?? '');
  const [items, setItems] = useState<ItemRow[]>(itemsFromExpense(expense.line_items));
  const [charges, setCharges] = useState<Charges>(chargesFromExpense(expense.extra_charges));
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const fils = parseAedFils(amount);
    if (fils <= 0) { setErr('Enter an amount.'); return; }
    if (!vendor.trim()) { setErr('Vendor is required — every expense must have a vendor.'); return; }
    setBusy(true); setErr(null);
    try {
      await api.updateExpense(expense.id, {
        category: (category || 'other').trim(),
        vendor: vendor.trim(),
        amountFils: fils,
        description: description.trim() || undefined,
        spentOn: spentOn || undefined,
        receiptUrl, // null clears the receipt, a URL sets/replaces it
        refNo: refNo.trim(), // '' clears it
        eventId: eventId.trim(), // '' clears it
        project: project.trim(),
        lineItems: itemsPayload(items),
        charges: chargesPayload(charges),
      });
      onSaved(spentOn);
    } catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Edit expense" onClose={onClose} onSave={save} busy={busy || uploading} err={err}>
      <Field label="Account name">
        {categories.length ? (
          <select value={categories.some((c) => c.toLowerCase() === category.toLowerCase()) ? categories.find((c) => c.toLowerCase() === category.toLowerCase()) : category} onChange={(e) => setCategory(e.target.value)} style={input}>
            {!categories.some((c) => c.toLowerCase() === category.toLowerCase()) && <option value={category}>{category}</option>}
            {categories.map((c) => <option key={c} value={c}>{prettyCat(c)}</option>)}
          </select>
        ) : <input value={category} onChange={(e) => setCategory(e.target.value)} style={input} placeholder="e.g. Fuel, Salaries, Supplies" />}
      </Field>
      <Field label="Supplier name"><input value={vendor} onChange={(e) => setVendor(e.target.value)} style={input} placeholder="e.g. Hot Pack Packaging" /></Field>
      <Field label="Date"><input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} style={input} /></Field>
      <Field label="Invoice number"><input value={refNo} onChange={(e) => setRefNo(e.target.value)} style={input} maxLength={60} placeholder="As printed on the invoice" /></Field>
      <Field label="Amount (AED) *"><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} style={input} placeholder="0.00" /></Field>
      <ItemsEditor rows={items} setRows={setItems} charges={charges} setCharges={setCharges} required={expenseNeedsItems(category)} amountFils={parseAedFils(amount)} />
      <Field label="Description / memo"><input value={description} onChange={(e) => setDescription(e.target.value)} style={input} /></Field>
      <Field label="Party (EV-…)"><input value={eventId} onChange={(e) => setEventId(e.target.value)} style={input} maxLength={40} placeholder="e.g. EV-2026-0332 (empty = general)" /></Field>
      <Field label="Project"><input value={project} onChange={(e) => setProject(e.target.value)} style={input} maxLength={120} placeholder="e.g. Dubai TV (invoice #1642)" /></Field>
      <Field label="Receipt">
        <label style={{ ...input, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, color: receiptUrl ? C.green : C.muted, fontWeight: 700 }}>
          {uploading ? 'Uploading…' : receiptUrl ? '✓ Attached — tap to replace' : '📎 Upload / take photo'}
          <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setUploading(true); setErr(null);
            try { setReceiptUrl(await api.uploadImage(f, 'receipts')); }
            catch (err2: any) { setErr(err2?.message ?? 'Upload failed'); }
            finally { setUploading(false); }
          }} />
        </label>
      </Field>
      {receiptUrl && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <a href={receiptUrl} target="_blank" rel="noreferrer"><img src={receiptUrl} alt="receipt" style={{ width: 80, height: 80, objectFit: 'cover', borderRadius: 10, border: `1px solid ${C.line}` }} /></a>
          <button type="button" style={{ ...linkBtn, color: C.red }} onClick={() => setReceiptUrl(null)}>Remove receipt</button>
        </div>
      )}
    </Modal>
  );
}

// ── Shared: invoice / receipt create form ────────────────────────────────────

/** Payment methods we take: Tabby / Tamara / Debit (owner rule — Debit covers
 *  card). Audit 11 Dec: an older receipt saved as e.g. 'Card' or
 *  'Complimentary' keeps showing its real method in Edit instead of the select
 *  silently falling back to 'Tabby'. */
const PAID_WITH = ['Tabby', 'Tamara', 'Debit'];
const paidWithOptions = (current: string) => (current && !PAID_WITH.includes(current) ? [...PAID_WITH, current] : PAID_WITH);

function DocForm({ kind, onClose, onSaved, initial, editId, isOwner }: { kind: 'invoice' | 'receipt'; onClose: () => void; onSaved: () => void; initial?: any; editId?: number; isOwner?: boolean }) {
  const [customer, setCustomer] = useState<{ id: number | null; name: string } | null>(initial?.customer ?? null);
  const [items, setItems] = useState<Array<{ name: string; qty: number; priceFils: number; description?: string }>>(initial?.items ?? []);
  const [discount, setDiscount] = useState(initial?.discount ?? '');
  const [shipping, setShipping] = useState(initial?.shipping ?? '');
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  // Event date starts EMPTY (never silently "today") so a receipt can't go out
  // showing today's date for a future party — the user must set the real date or
  // tick "date not decided yet".
  const [date, setDate] = useState(initial?.date ?? '');
  const [message, setMessage] = useState(initial?.message ?? '');
  const [eventFor, setEventFor] = useState(initial?.eventFor ?? '');
  const [age, setAge] = useState(initial?.age ?? '');
  const [theme, setTheme] = useState(initial?.theme ?? '');
  const [eventTime, setEventTime] = useState(initial?.eventTime ?? '');
  const [addressNote, setAddressNote] = useState(initial?.addressNote ?? '');
  const [dateTbd, setDateTbd] = useState<boolean>(initial?.dateTbd ?? false);
  const [celebrationType, setCelebrationType] = useState<string>(initial?.celebrationType ?? 'kids');
  const [paidWith, setPaidWith] = useState<string>(initial?.paidWith ?? 'Debit');
  const [pickCustomer, setPickCustomer] = useState(false);
  const [pickItem, setPickItem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // In-progress text for each row's editable unit price (keyed by row index), so
  // typing a decimal like "150." isn't reformatted away mid-entry. Reset whenever
  // the row set changes (a removal shifts indices) so values re-sync to priceFils.
  const [priceText, setPriceText] = useState<Record<number, string>>({});
  // A NEW sales receipt is created through a short step-by-step wizard (owner's
  // request #17 — the single long form was too much). Editing, and invoices,
  // keep the single form. 0 Customer · 1 Items · 2 Party · 3 Review.
  const wizard = kind === 'receipt' && !editId;
  const [step, setStep] = useState(0);

  const discountFils = parseAedFils(discount);
  const shippingFils = parseAedFils(shipping);
  const subtotal = items.reduce((s, l) => s + Math.round(l.qty * l.priceFils), 0);
  const total = subtotal - discountFils + shippingFils;

  const save = async () => {
    if (!customer) { setErr('Choose a customer.'); return; }
    if (items.length === 0) { setErr('Add at least one item.'); return; }
    // A receipt shows the event date to the customer — never let it go out blank
    // or as a silent "today". Require a real date, or an explicit "TBD".
    if (kind === 'receipt' && !dateTbd && !date) { setErr('Set the event date, or tick “date not decided yet”.'); return; }
    setBusy(true); setErr(null);
    const body = { customerId: customer.id, customerName: customer.name, items, discountFils, shippingFils, message: message || undefined, eventFor: eventFor.trim() || null, age: age.trim() || null, theme: theme.trim() || null, eventTime: eventTime || null, addressNote: addressNote.trim() || null, dateTbd, celebrationType };
    try {
      if (kind === 'invoice') {
        const commissionRep = initial?.commissionRep ?? null;
        if (editId) await api.finUpdateInvoice(editId, { ...body, dueDate: dueDate || null, commissionRep });
        else await api.finCreateInvoice({ ...body, dueDate: dueDate || null, status: 'sent', commissionRep });
      } else {
        const commissionRep = initial?.commissionRep ?? null;
        if (editId) await api.finUpdateReceipt(editId, { ...body, date: date || null, paidWith, commissionRep });
        else await api.finCreateReceipt({ ...body, date: date || null, paidWith, commissionRep });
      }
      onSaved();
    } catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setBusy(false); }
  };

  // Shared pieces so the wizard and the single form never drift apart.
  const itemsEditor = (
    <>
      <div style={{ margin: '10px 0 4px', fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: '.4px' }}>ITEMS</div>
      {items.map((l, i) => (
        <div key={i} style={{ padding: '7px 0', borderBottom: `1px solid ${C.lineSoft}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>{l.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <input value={String(l.qty)} inputMode="numeric" aria-label="Quantity"
                  onChange={(e) => setItems((a) => a.map((x, j) => j === i ? { ...x, qty: Number(e.target.value.replace(/[^\d]/g, '')) || 0 } : x))}
                  style={{ ...input, width: 46, marginBottom: 0, padding: '5px 7px', textAlign: 'center' }} />
                <span style={{ fontSize: 11, color: C.muted, fontWeight: 700 }}>× AED</span>
                <input value={priceText[i] ?? (l.priceFils ? String(l.priceFils / 100) : '')} inputMode="decimal" aria-label="Unit price in AED" placeholder="0"
                  onChange={(e) => { const t = toAsciiDigits(e.target.value).replace(/[^\d.]/g, ''); setPriceText((p) => ({ ...p, [i]: t })); const fils = Math.round((Number(t) || 0) * 100); setItems((a) => a.map((x, j) => j === i ? { ...x, priceFils: fils } : x)); }}
                  style={{ ...input, width: 88, marginBottom: 0, padding: '5px 7px' }} />
              </div>
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: C.ink, width: 92, textAlign: 'right' }}>AED {money(Math.round(l.qty * l.priceFils))}</div>
            <button onClick={() => { setItems((a) => a.filter((_, j) => j !== i)); setPriceText({}); }} style={{ ...linkBtn, color: C.red }}>✕</button>
          </div>
          <textarea value={l.description ?? ''} onChange={(e) => setItems((a) => a.map((x, j) => j === i ? { ...x, description: e.target.value } : x))}
            placeholder="What's included / description (shows on the customer's invoice)…" rows={2}
            style={{ ...input, marginTop: 6, marginBottom: 0, padding: '7px 10px', fontSize: 12, fontWeight: 600, resize: 'vertical', width: '100%', boxSizing: 'border-box' }} />
        </div>
      ))}
      <button onClick={() => setPickItem(true)} style={{ ...linkBtn, color: C.pinkDeep, marginTop: 8, fontWeight: 800 }}>+ Add product or service</button>
    </>
  );
  const totalsBox = (
    <div style={{ marginTop: 8, padding: '10px 12px', background: C.pinkSoft, borderRadius: 12 }}>
      <Row label="Subtotal" value={`AED ${money(subtotal)}`} />
      {discountFils > 0 && <Row label="Discount" value={`− AED ${money(discountFils)}`} />}
      {shippingFils > 0 && <Row label="Shipping" value={`AED ${money(shippingFils)}`} />}
      <div style={{ height: 1, background: C.line, margin: '6px 0' }} />
      <Row label={<b>Total</b>} value={<b style={{ ...fredoka(16), color: C.pinkDeep }}>AED {money(total)}</b>} />
    </div>
  );
  const pickers = (
    <>
      {pickCustomer && <CustomerPicker onPick={(c) => { setCustomer(c); setPickCustomer(false); }} onClose={() => setPickCustomer(false)} />}
      {pickItem && <ItemPicker onPick={(it) => { setItems((a) => [...a, { name: it.name, qty: 1, priceFils: it.priceFils, description: it.description ?? '' }]); setPickItem(false); }} onClose={() => setPickItem(false)} />}
    </>
  );

  if (wizard) {
    const titles = ['Customer', 'Items', 'Party', 'Review'];
    const valid = step === 0 ? !!customer : step === 1 ? items.length > 0 : step === 2 ? (dateTbd || !!date) : true;
    const stepMsg = step === 0 ? 'Choose a customer first.' : step === 1 ? 'Add at least one item.' : 'Set the event date, or tick “date not decided yet”.';
    const next = () => { if (!valid) { setErr(stepMsg); return; } setErr(null); if (step < 3) setStep(step + 1); else save(); };
    return (
      <Modal title={`New receipt · ${step + 1} of 4`} onClose={onClose} onSave={next} busy={busy} err={err} saveLabel={step < 3 ? 'Next →' : '✓ Create receipt'}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
          {titles.map((t, i) => (
            <div key={t} style={{ flex: 1 }}>
              <div style={{ height: 4, borderRadius: 4, background: i <= step ? C.pinkDeep : C.line }} />
              <div style={{ fontSize: 10, fontWeight: 800, textAlign: 'center', marginTop: 5, color: i === step ? C.pinkDeep : C.muted }}>{t}</div>
            </div>
          ))}
        </div>
        {step > 0 && <button onClick={() => { setErr(null); setStep(step - 1); }} style={{ ...linkBtn, color: C.muted, marginBottom: 8, fontWeight: 800 }}>‹ Back</button>}

        {step === 0 && (
          <>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, marginBottom: 8 }}>Who is this receipt for?</div>
            <button onClick={() => setPickCustomer(true)} style={pickRow}>
              <span style={{ color: customer ? C.ink : C.muted, fontWeight: 700 }}>{customer ? customer.name : 'Select or add a customer'}</span>
              <span style={{ color: C.pinkDeep, fontWeight: 800 }}>›</span>
            </button>
          </>
        )}

        {step === 1 && itemsEditor}

        {step === 2 && (
          <>
            <Field label="Celebration type">
              <select value={celebrationType} onChange={(e) => setCelebrationType(e.target.value)} style={input}>
                {CELEBRATION_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Event date"><input type="date" value={dateTbd ? '' : date} disabled={dateTbd} onChange={(e) => setDate(e.target.value)} style={{ ...input, opacity: dateTbd ? 0.5 : 1 }} /></Field>
              <Field label="Event time"><input type="time" value={eventTime} onChange={(e) => setEventTime(e.target.value)} style={input} /></Field>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 6px', fontSize: 12.5, fontWeight: 700, color: C.ink, cursor: 'pointer' }}>
              <input type="checkbox" checked={dateTbd} onChange={(e) => setDateTbd(e.target.checked)} />
              Date not decided yet (TBD — no reminders until a date is set)
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Baby / celebrant name"><input value={eventFor} onChange={(e) => setEventFor(e.target.value)} style={input} placeholder="e.g. Sara" /></Field>
              <Field label="Age"><input value={age} onChange={(e) => setAge(e.target.value)} style={input} placeholder="e.g. 3" /></Field>
              <Field label="Theme"><input value={theme} onChange={(e) => setTheme(e.target.value)} style={input} placeholder="e.g. Mermaid" /></Field>
            </div>
            <Field label="Villa / building / place name (delivery address)"><input value={addressNote} onChange={(e) => setAddressNote(e.target.value)} style={input} placeholder="e.g. Villa 24, Al Falah St" maxLength={300} /></Field>
          </>
        )}

        {step === 3 && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Discount (AED)"><input value={discount} inputMode="decimal" onChange={(e) => setDiscount(e.target.value)} style={input} placeholder="0" /></Field>
              <Field label="Shipping (AED)"><input value={shipping} inputMode="decimal" onChange={(e) => setShipping(e.target.value)} style={input} placeholder="0" /></Field>
            </div>
            <Field label="Payment method">
              <select value={paidWith} onChange={(e) => setPaidWith(e.target.value)} style={input}>
                {paidWithOptions(paidWith).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Message to customer (optional)"><input value={message} onChange={(e) => setMessage(e.target.value)} style={input} /></Field>
            {totalsBox}
            <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
              {customer?.name ?? '—'} · {items.length} item{items.length === 1 ? '' : 's'} · {dateTbd ? 'date TBD' : (date || 'no date')}
            </div>
          </>
        )}

        {pickers}
      </Modal>
    );
  }

  return (
    <Modal title={editId ? (kind === 'invoice' ? 'Edit invoice' : 'Edit sales receipt') : (kind === 'invoice' ? 'New invoice' : 'New sales receipt')} onClose={onClose} onSave={save} busy={busy} err={err} saveLabel={kind === 'invoice' ? 'Save & send' : 'Save'}>
      {/* Customer */}
      <button onClick={() => setPickCustomer(true)} style={pickRow}>
        <span style={{ color: customer ? C.ink : C.muted, fontWeight: 700 }}>{customer ? customer.name : 'Select or add a customer'}</span>
        <span style={{ color: C.pinkDeep, fontWeight: 800 }}>›</span>
      </button>

      {/* Items */}
      {itemsEditor}

      {/* Amounts */}
      <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field label="Discount (AED)"><input value={discount} inputMode="decimal" onChange={(e) => setDiscount(e.target.value)} style={input} placeholder="0" /></Field>
        <Field label="Shipping (AED)"><input value={shipping} inputMode="decimal" onChange={(e) => setShipping(e.target.value)} style={input} placeholder="0" /></Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {kind === 'invoice'
          ? <Field label="Due date"><input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} style={input} /></Field>
          : <Field label="Event date">
              <input type="date" value={dateTbd ? '' : date} disabled={dateTbd} onChange={(e) => setDate(e.target.value)} style={{ ...input, opacity: dateTbd ? 0.5 : 1 }} placeholder={dateTbd ? 'TBD' : undefined} />
            </Field>}
        <Field label="Event time"><input type="time" value={eventTime} onChange={(e) => setEventTime(e.target.value)} style={input} /></Field>
      </div>
      {kind === 'receipt' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 6px', fontSize: 12.5, fontWeight: 700, color: C.ink, cursor: 'pointer' }}>
          <input type="checkbox" checked={dateTbd} onChange={(e) => setDateTbd(e.target.checked)} />
          Date not decided yet (show “TBD” — no reminders sent until a date is set)
        </label>
      )}

      {/* Owner, 29 Nov: the sales-commission option was removed from Ops. */}

      {/* Type of event — so a manual booking is not always a kids birthday.
          Carried onto the operational event when a receipt is converted. On an
          invoice (often corporate) it reads "Type of event"; on a receipt it
          stays "Celebration type". */}
      <Field label={kind === 'invoice' ? 'Type of event' : 'Celebration type'}>
        <select value={celebrationType} onChange={(e) => setCelebrationType(e.target.value)} style={input}>
          {CELEBRATION_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </Field>

      {/* Party details echoed on the receipt — guest of honour + age + theme. */}
      <div style={{ marginTop: 4, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field label="Baby / celebrant name"><input value={eventFor} onChange={(e) => setEventFor(e.target.value)} style={input} placeholder="e.g. Sara" /></Field>
        <Field label="Age"><input value={age} onChange={(e) => setAge(e.target.value)} style={input} placeholder="e.g. 3" /></Field>
        <Field label="Theme"><input value={theme} onChange={(e) => setTheme(e.target.value)} style={input} placeholder="e.g. Mermaid" /></Field>
      </div>
      <Field label="Villa / building / place name (delivery address)"><input value={addressNote} onChange={(e) => setAddressNote(e.target.value)} style={input} placeholder="e.g. Villa 24, Al Falah St" maxLength={300} /></Field>

      {totalsBox}
      <Field label="Message to customer (optional)"><input value={message} onChange={(e) => setMessage(e.target.value)} style={input} /></Field>
      {kind === 'receipt' && (
        <Field label="Payment method">
          <select value={paidWith} onChange={(e) => setPaidWith(e.target.value)} style={input}>
            {paidWithOptions(paidWith).map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
      )}

      {pickers}
    </Modal>
  );
}

// ── Detail view (tap a row): full document + Print / Email / Edit / Copy / Delete
// A refund, driven by WHAT HAPPENED — the SAME reason-driven flow as the event
// drawer's Refund panel (Events.tsx). A cancelled / missing item is removed from
// the receipt; a quality / other refund is taken off as a discount. The money is
// always returned by hand — this only records the refund and emails the customer
// the updated receipt. Reused by the receipt modal and the top-of-page picker.
function RefundDialog({ orderId, lineItems, customerName, remainingFils, onClose, onDone }: {
  orderId: string;
  lineItems: any[];
  customerName?: string;
  /** What is still refundable on this sale (paid − already refunded), when known. */
  remainingFils?: number | null;
  onClose: () => void;
  onDone: () => void;
}) {
  // 'whole_party' = the customer cancelled the WHOLE party → refund what's left
  // (pre-filled, editable e.g. to keep card fees) and cancel the event.
  const [category, setCategory] = useState<'whole_party' | 'customer_cancellation' | 'missing_item' | 'quality_issue'>('whole_party');
  // The picked line's INDEX in `items` (as a string; '' = none). Matching by
  // name picked the wrong line when two lines share a name (e.g. two "Extra hour").
  const [itemIdx, setItemIdx] = useState('');
  const remainingAed = remainingFils != null && remainingFils > 0 ? String(remainingFils / 100) : '';
  const [amount, setAmount] = useState(remainingAed);
  // Whole party: refund + cancellation charge must equal what is left on the booking.
  const [charge, setCharge] = useState('0');
  const remaining = remainingFils != null ? Math.max(0, remainingFils) : null;
  const refundFilsNow = Math.round((Number(amount) || 0) * 100);
  const chargeFilsNow = Math.round((Number(charge) || 0) * 100);
  const sumMatches = category !== 'whole_party' || remaining == null || Math.abs(refundFilsNow + chargeFilsNow - remaining) <= 1;
  const [note, setNote] = useState('');
  const [cancelEvent, setCancelEvent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const needsItem = category === 'customer_cancellation' || category === 'missing_item';
  const items = (lineItems ?? []).filter((l: any) => Number(l.amountFils) > 0);
  const picked = itemIdx === '' ? null : items[Number(itemIdx)] ?? null;
  const item = picked ? String(picked.name ?? '') : '';

  const submit = async () => {
    if (busy) return;
    const amt = Number(amount);
    // A whole-party cancellation may refund nothing (the charge is the full amount).
    const zeroOk = category === 'whole_party' && cancelEvent && amt === 0 && amount.trim() !== '';
    if ((!amt && !zeroOk) || !Number.isFinite(amt)) return;
    if (needsItem && !picked) return;
    if (!sumMatches) return;
    // A clear confirmation BEFORE anything happens — amount, item and reason —
    // so a stray tap can't quietly refund a customer, and a reminder that the
    // money is always returned by hand. Mirrors Events.tsx exactly.
    const reasonLabels: Record<string, string> = {
      whole_party: 'Customer cancelled the whole party',
      customer_cancellation: 'Customer cancelled an item',
      quality_issue: 'Quality issue',
      missing_item: 'Missing item or service',
    };
    const lines = [
      `Refund AED ${amt.toLocaleString()} on ${orderId}?`,
      '',
      `• For: ${item || 'no specific item (free amount)'}`,
      `• Reason: ${reasonLabels[category] || category}${note.trim() ? ` — ${note.trim()}` : ''}`,
    ];
    if (category === 'whole_party') lines.push(`• Cancellation charge kept: AED ${(chargeFilsNow / 100).toLocaleString()}`);
    if (cancelEvent) lines.push('• The EVENT will also be CANCELLED (reservations released, emails stopped).');
    lines.push('', 'This only RECORDS the refund and emails the customer — you return the money by hand. Confirm ONLY after you have actually sent the money back.');
    if (!window.confirm(lines.join('\n'))) return;
    setBusy(true); setMsg(null);
    try {
      const res = await api.refund(orderId, Math.round(amt * 100), {
        // A whole-party cancellation is a customer cancellation with no single item.
        reasonCategory: category === 'whole_party' ? 'customer_cancellation' : category,
        reason: note.trim() || undefined,
        cancelEvent,
        itemLabel: item || undefined,
        cancellationChargeFils: category === 'whole_party' ? chargeFilsNow : undefined,
      });
      const apology = category === 'quality_issue' || category === 'missing_item';
      setMsg(`Refund recorded — order is now ${res.status}.${res.eventCancelled ? ' Event cancelled.' : ''} The customer has been ${apology ? 'sent an apology + the updated receipt' : 'emailed the updated receipt'}.`);
      setDone(true);
      onDone();
    } catch (e: any) {
      setMsg(e?.message || 'Could not record the refund.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Refund" onClose={onClose}>
      {done ? (
        <div style={{ textAlign: 'center', padding: '8px 4px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.green, lineHeight: 1.6, marginBottom: 14 }}>{msg}</div>
          <Button onClick={onClose} style={{ width: '100%' }}>Done</Button>
        </div>
      ) : (
        <>
          {customerName && <div style={{ fontSize: 13, fontWeight: 800, color: C.ink, marginBottom: 2 }}>{customerName}</div>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: C.muted }}>Order {orderId}</span>
            <Badge tone="warn">Records only — pay by hand</Badge>
          </div>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 12, lineHeight: 1.6 }}>
            First pick <b>what happened</b>. For a whole-party cancellation the amount still left on the
            booking is filled in — change it if you keep a fee. For one item, pick the item. The refund shows on
            the receipt as its own <b>Refunded</b> line. <b>You return the money by hand</b> — this records it and
            emails the customer the updated receipt. A confirmation shows everything before anything happens.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* 1) What happened — this drives everything below. */}
            <select
              value={category}
              onChange={(e) => {
                const v = e.target.value as any;
                setCategory(v); setItemIdx('');
                setAmount(v === 'whole_party' ? remainingAed : '');
                setCharge('0');
                setCancelEvent(v === 'whole_party');
              }}
              style={input}
            >
              <option value="whole_party">Customer cancelled the whole party</option>
              <option value="customer_cancellation">Customer cancelled one item</option>
              <option value="missing_item">An item or service was missing</option>
              <option value="quality_issue">Quality issue (part refund)</option>
            </select>

            {needsItem ? (
              // Remove a specific item — pick it, the amount fills automatically.
              <select
                value={itemIdx}
                onChange={(e) => {
                  const idx = e.target.value;
                  setItemIdx(idx);
                  const li = idx === '' ? null : items[Number(idx)];
                  setAmount(li ? String((Number(li.amountFils) || 0) / 100) : '');
                }}
                style={input}
              >
                <option value="">Choose the item to remove…</option>
                {items.map((l: any, i: number) => (
                  <option key={i} value={String(i)}>
                    {l.name} — AED {(Number(l.amountFils) / 100).toLocaleString()}
                  </option>
                ))}
              </select>
            ) : (
              // Whole party / quality → an amount (whole party starts at what's left).
              <>
              {category === 'whole_party' && <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted2 }}>Refund amount (AED) — back to the customer</div>}
              <input
                placeholder={category === 'whole_party' ? 'Amount to refund (AED) — what is left is filled in' : 'Amount to refund (AED)'}
                value={amount}
                // Convert Arabic-Indic digits to ASCII FIRST (our team types on an
                // Arabic keyboard) — otherwise the \d filter strips them and the
                // field stays empty, blocking the refund.
                onChange={(e) => {
                  const v = toAsciiDigits(e.target.value).replace(/[^\d.]/g, '');
                  setAmount(v);
                  // Whole party: the charge is whatever is left after the refund.
                  if (category === 'whole_party' && remaining != null) setCharge(String(Math.max(0, remaining - Math.round((Number(v) || 0) * 100)) / 100));
                }}
                style={input}
              />
              </>
            )}

            {category === 'whole_party' && (
              <>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted2 }}>Cancellation charge (AED) — what Eventana keeps, e.g. card fees</div>
                <input
                  value={charge}
                  inputMode="decimal"
                  onChange={(e) => {
                    const v = toAsciiDigits(e.target.value).replace(/[^\d.]/g, '');
                    setCharge(v);
                    // Keep refund + charge = what's left on the booking.
                    if (remaining != null) setAmount(String(Math.max(0, remaining - Math.round((Number(v) || 0) * 100)) / 100));
                  }}
                  style={input}
                />
                {remaining != null && (
                  <div style={{ fontSize: 12.5, fontWeight: 800, lineHeight: 1.6, padding: '8px 10px', borderRadius: 10,
                    background: sumMatches ? C.greenSoft : C.redSoft, color: sumMatches ? C.green : C.red }}>
                    Refund AED {money(refundFilsNow)} + Charge AED {money(chargeFilsNow)} = AED {money(refundFilsNow + chargeFilsNow)}
                    {sumMatches ? ' ✓ matches the booking' : ` ✗ must equal AED ${money(remaining)}`}
                  </div>
                )}
              </>
            )}
            {picked && needsItem && (
              <div style={{ fontSize: 12, fontWeight: 700, color: C.muted2, lineHeight: 1.5 }}>
                Removing <b>{item}</b> — AED {Number(amount || 0).toLocaleString()} back to the customer.
              </div>
            )}

            <input
              placeholder="Note (optional — the specifics)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              style={input}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: cancelEvent ? C.red : C.muted2, cursor: 'pointer' }}>
              <input type="checkbox" checked={cancelEvent} onChange={(e) => setCancelEvent(e.target.checked)} />
              Cancel the event too (releases reservations, stops emails, moves it to Cancelled)
            </label>
            <Button
              tone="danger"
              disabled={busy || amount.trim() === '' || (Number(amount) === 0 && !(category === 'whole_party' && cancelEvent)) || (needsItem && !picked) || !sumMatches}
              onClick={submit}
            >
              {busy ? '…' : '↩ Refund'}
            </Button>
            {msg && !done && <div style={{ fontWeight: 700, fontSize: 12.5, color: C.red }}>{msg}</div>}
          </div>
        </>
      )}
    </Modal>
  );
}

// Top-of-page picker: find the sale to refund (search by name / EV-number /
// mobile), then hand its order id + line items to the RefundDialog. Imported
// receipts with no linked order can't be refunded here, so they're disabled.
function RefundPicker({ receipts, onPick, onClose }: { receipts: any[]; onPick: (r: any) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const list = (receipts ?? [])
    .filter((r: any) => !s || `${r.customer_name ?? ''} ${r.number ?? ''} ${r.customer_phone ?? ''}`.toLowerCase().includes(s))
    .slice(0, 60);
  return (
    <Modal title="Refund — pick the booking" onClose={onClose}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 10, lineHeight: 1.6 }}>
        Pick the sale to refund. You return the money by hand — the next step records the refund and emails the customer the updated receipt.
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search by name, EV-number, or mobile…" style={{ ...input, marginBottom: 10 }} autoFocus />
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
        {list.map((r: any) => {
          const linked = !!r.order_id;
          return (
            <button
              key={r.id}
              disabled={!linked}
              onClick={() => { if (linked) onPick(r); }}
              style={{ ...rowBtn, cursor: linked ? 'pointer' : 'not-allowed', opacity: linked ? 1 : 0.55 }}
            >
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 700, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.customer_name}</span>
                <span style={{ fontSize: 11, color: C.muted }}>EV-{r.number}{linked ? '' : ' · not linked to an order yet'}</span>
              </span>
              <span style={{ fontSize: 12, fontWeight: 800, color: C.muted2, whiteSpace: 'nowrap', marginLeft: 8 }}>AED {r.totalDisplay}</span>
            </button>
          );
        })}
        {list.length === 0 && <div style={{ fontSize: 12.5, color: C.muted, padding: 10 }}>No matching receipts.</div>}
      </div>
    </Modal>
  );
}

function DocDetail({ doc, kind, onClose, onChanged, isOwner }: { doc: any; kind: 'invoice' | 'receipt'; onClose: () => void; onChanged: () => void; isOwner?: boolean }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'copy'>('view');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [addon, setAddon] = useState(false);
  const [refund, setRefund] = useState(false);
  const refundedRef = useRef(false);
  const [payAmt, setPayAmt] = useState('');
  const [atts, setAtts] = useState<string[]>(Array.isArray(doc.attachments) ? doc.attachments : []);
  const [viewing, setViewing] = useState<string | null>(null);
  const [attBusy, setAttBusy] = useState(false);

  const toInitial = () => ({
    customer: { id: doc.customer_id ?? null, name: doc.customer_name },
    items: (doc.lineItems ?? []).map((l: any) => ({ name: l.name, qty: l.qty, priceFils: l.priceFils, description: l.description ?? '' })),
    discount: doc.discount_fils ? String(doc.discount_fils / 100) : '',
    shipping: doc.shipping_fils ? String(doc.shipping_fils / 100) : '',
    dueDate: doc.due_date ? String(doc.due_date).slice(0, 10) : '',
    date: doc.date ? String(doc.date).slice(0, 10) : dubaiToday(),
    message: doc.message ?? '',
    eventFor: doc.event_for ?? '',
    age: doc.age ?? '',
    theme: doc.theme ?? '',
    eventTime: doc.event_time ?? '',
    addressNote: doc.location_note ?? '',
    dateTbd: doc.date_tbd ?? false,
    celebrationType: doc.celebration_type ?? 'kids',
    paidWith: doc.paid_with ?? 'Debit',
    commissionRep: doc.commission_rep ?? doc.commissionRep ?? null,
  });

  const print = () => {
    const w = window.open('', '_blank', 'width=680,height=860');
    if (!w) { setMsg('Allow pop-ups to download/print.'); return; }
    w.document.write(docHtml(doc, kind));
    void api.finDocHtml(kind, doc.id).then((r) => { try { w.document.open(); w.document.write(r.html); w.document.close(); } catch { /* */ } }).catch(() => {});
    w.document.close(); w.focus();
    setTimeout(() => { try { w.print(); } catch { /* */ } }, 400);
  };
  // Marsha, 6 Dec: «ما في أوبشن داونلود». The print popup does nothing on a phone or the installed
  // app, so build a real PDF in the browser and download it (or open the phone's share sheet).
  const downloadPdf = async () => {
    setBusy(true); setMsg(null);
    let host: HTMLDivElement | null = null;
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      // Same template as the email the customer receives (owner, 6 Dec); fall back to the plain one.
      const emailHtml = await api.finDocHtml(kind, doc.id).then((r) => r.html).catch(() => docHtml(doc, kind));
      const parsed = new DOMParser().parseFromString(emailHtml, 'text/html');
      parsed.querySelectorAll('style').forEach((st) => parsed.body.prepend(st));
      host = document.createElement('div');
      host.setAttribute('style', `${parsed.body.getAttribute('style') ?? ''};position:fixed;left:-10000px;top:0;width:640px;background:#fff`);
      host.innerHTML = parsed.body.innerHTML;
      await Promise.all(Array.from(host.querySelectorAll('img')).map((im) => (im.complete ? null : new Promise((ok) => { im.onload = im.onerror = ok; }))));
      document.body.appendChild(host);
      const canvas = await html2canvas(host, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
      const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight(), margin = 24;
      const w = pageW - margin * 2, h = (canvas.height * w) / canvas.width;
      const img = canvas.toDataURL('image/jpeg', 0.92);
      let y = 0;
      for (;;) {
        pdf.addImage(img, 'JPEG', margin, margin - y, w, h);
        y += pageH - margin * 2;
        if (y >= h) break;
        pdf.addPage();
      }
      const name = `Eventana-${kind === 'receipt' ? 'receipt-EV' : 'invoice-'}${doc.number}.pdf`;
      const file = new File([pdf.output('blob')], name, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare?.({ files: [file] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await nav.share({ files: [file], title: name }).catch(() => pdf.save(name));
      } else {
        pdf.save(name);
      }
    } catch {
      setMsg('Could not make the PDF — use Print instead.');
    } finally {
      host?.remove();
      setBusy(false);
    }
  };
  const email = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = kind === 'receipt' ? await api.finEmailReceipt(doc.id) : await api.finEmailInvoice(doc.id);
      setMsg(r.sent ? `✓ Emailed to ${r.to}` : r.reason === 'no_email' ? 'This customer has no email on file.' : r.reason === 'email_disabled' ? 'Email is not set up yet.' : 'Could not send.');
    } catch { setMsg('Could not send.'); } finally { setBusy(false); }
  };
  const del = async () => {
    const warn = kind === 'receipt'
      ? 'Delete this receipt? If this sale has no event (a standalone sale), its order and any refund are removed too, so nothing is left behind. This cannot be undone.'
      : 'Delete this invoice? This cannot be undone.';
    if (!confirm(warn)) return;
    if (kind === 'receipt') await api.finDeleteReceipt(doc.id); else await api.finDeleteInvoice(doc.id);
    onChanged(); onClose();
  };

  if (mode === 'edit') return <DocForm kind={kind} editId={doc.id} initial={toInitial()} isOwner={isOwner} onClose={() => setMode('view')} onSaved={() => { onChanged(); onClose(); }} />;
  if (mode === 'copy') return <DocForm kind={kind} initial={toInitial()} isOwner={isOwner} onClose={() => setMode('view')} onSaved={() => { onChanged(); onClose(); }} />;

  const paid = kind === 'receipt' || doc.status === 'paid';
  const rv = receiptView(doc);
  const headTotal = kind === 'receipt' && rv.isRefund ? money(rv.shownTotal) : doc.totalDisplay;
  const headStatus = kind === 'receipt' && rv.isRefund
    ? (rv.shownTotal > 0 ? 'PARTIALLY REFUNDED' : 'REFUNDED')
    : (paid ? 'PAID' : (doc.status || 'SENT').toUpperCase());
  return (
    <Modal title={kind === 'receipt' ? 'Sales receipt' : 'Invoice'} onClose={onClose}>
      <div style={{ background: paid ? `linear-gradient(135deg,${C.mint},#3fb8ad)` : `linear-gradient(135deg,${C.pink},${C.pinkDeep})`, color: '#fff', borderRadius: 16, padding: '18px 20px', textAlign: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 700, opacity: 0.95 }}>{doc.customer_name}</div>
        <div style={{ ...fredoka(30), marginTop: 2 }}>AED {headTotal}</div>
        <div style={{ fontWeight: 800, letterSpacing: '1px', marginTop: 4, fontSize: 12 }}>{headStatus}</div>
      </div>
      <div style={{ fontSize: 11.5, color: C.muted, fontWeight: 700, marginBottom: 4 }}>
        {kind === 'receipt' ? `SALES RECEIPT · EV-${doc.number}` : `INVOICE #${doc.number}`} · {doc.date_tbd ? 'Event date TBD' : fmtDate(doc.date ?? doc.issue_date)}{kind === 'receipt' && !doc.date_tbd ? ' (event)' : ''}
      </div>
      {kind === 'receipt' && <div style={{ fontSize: 12, color: C.muted2, marginBottom: 10 }}>Deposit to: <b style={{ color: C.ink }}>Cash on hand</b></div>}
      {(() => {
        // Show BOTH dates: the party (event) date is in the header above; add the
        // booking date (booked_on = when the money came in) when it differs, so the
        // receipt makes clear a party booked months ahead was paid earlier.
        const bk = doc.bookedOn ? String(doc.bookedOn).slice(0, 10) : '';
        const ev = doc.date ? String(doc.date).slice(0, 10) : '';
        const showBooked = kind === 'receipt' && bk && bk !== ev;
        if (!(doc.event_for || doc.age || doc.theme || showBooked)) return null;
        return (
          <div style={{ marginBottom: 6 }}>
            {showBooked && <Row label="Booked on" value={fmtDate(doc.bookedOn)} />}
            {doc.event_for && <Row label="Celebration for" value={doc.event_for} />}
            {doc.age && <Row label="Age" value={String(doc.age)} />}
            {doc.theme && <Row label="Theme" value={doc.theme} />}
          </div>
        );
      })()}
      <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: '.4px', margin: '8px 0 4px' }}>{rv.items.length} ITEM(S)</div>
      {rv.items.map((l: any, i: number) => {
        const pkgItems = packageItemNames(l.name);
        return (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: `1px solid ${C.lineSoft}` }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: doc.event_cancelled ? C.muted : C.ink, textDecoration: doc.event_cancelled ? 'line-through' : undefined }}>
                {l.name}{doc.event_cancelled && <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: C.red, textDecoration: 'none', display: 'inline-block' }}>CANCELLED</span>}
              </div>
              {l.description && String(l.description).trim() && <div style={{ fontSize: 11.5, color: C.muted2, whiteSpace: 'pre-wrap', lineHeight: 1.5, marginTop: 2 }}>{l.description}</div>}
              {/* Package contents, so the customer sees exactly what's included. */}
              {pkgItems.length > 0 && (
                <div style={{ fontSize: 11.5, color: C.muted2, lineHeight: 1.6, marginTop: 3 }}>
                  {pkgItems.map((it) => {
                    const d = packageItemDetail(it);
                    return (
                      <div key={it}>
                        • {it}
                        {d && <div style={{ fontSize: 10.5, color: C.muted, marginLeft: 10, lineHeight: 1.45 }}>{d}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{l.qty} × AED {money(l.priceFils)}</div>
            </div>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.ink }}>AED {l.amountDisplay}</div>
          </div>
        );
      })}
      <div style={{ marginTop: 10 }}>
        {/* A refunded receipt shows what was PAID, then the refund on its own line
            and what is left — the refund is never hidden inside "Discount". */}
        <Row label="Subtotal" value={`AED ${money(doc.subtotal_fils)}`} />
        {doc.discount_fils > 0 && <Row label={doc.discount_label ? `Discount (${doc.discount_label})` : 'Discount'} value={`− AED ${money(doc.discount_fils)}`} />}
        {doc.shipping_fils > 0 && <Row label="Shipping" value={`AED ${money(doc.shipping_fils)}`} />}
        {kind === 'receipt' && rv.isRefund ? (
          <>
            {doc.event_cancelled && (
              <div style={{ margin: '6px 0', padding: '8px 10px', borderRadius: 10, background: C.redSoft, color: C.red, fontSize: 12.5, fontWeight: 800 }}>
                ✕ Party cancelled by the customer — the items above were not delivered and nothing is reserved.
              </div>
            )}
            <Row label="Total paid" value={`AED ${doc.totalDisplay}`} />
            {doc.cancellation_charge_fils != null && Number(doc.cancellation_charge_fils) > 0 && (
              <Row label="Cancellation charge" value={`AED ${money(Number(doc.cancellation_charge_fils))}`} />
            )}
            <Row label={<span style={{ color: C.red }}>Refunded</span>} value={<span style={{ color: C.red }}>− AED {money(rv.refundedFils)}</span>} />
            <Row label={<b>Net after refund</b>} value={<b style={{ ...fredoka(15), color: C.pinkDeep }}>AED {money(rv.shownTotal)}</b>} />
          </>
        ) : (
          <Row label={<b>Total</b>} value={<b style={{ ...fredoka(15), color: C.pinkDeep }}>AED {doc.totalDisplay}</b>} />
        )}
      </div>
      {kind === 'receipt' && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: C.muted, letterSpacing: '.4px', marginBottom: 6 }}>ATTACHMENTS ({atts.length})</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {atts.map((u) => (
              <button key={u} type="button" onClick={() => setViewing(u)} style={{ width: 64, height: 64, borderRadius: 10, border: `1px solid ${C.line}`, padding: 0, overflow: 'hidden', cursor: 'pointer', background: C.lineSoft }}>
                {/\.pdf($|\?)/i.test(u) ? <span style={{ fontSize: 11, fontWeight: 800 }}>PDF</span> : <img src={u} alt="Attachment" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </button>
            ))}
            <label style={{ fontSize: 12, fontWeight: 800, color: C.pinkDeep, cursor: 'pointer', padding: '8px 10px', border: `1px dashed ${C.line}`, borderRadius: 10 }}>
              {attBusy ? 'Uploading…' : '📎 Attach photo'}
              <input type="file" accept="image/*,application/pdf" hidden disabled={attBusy} onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return;
                setAttBusy(true); setMsg(null);
                try { const url = await api.uploadImage(f, 'receipts'); const r = await api.finReceiptAttach(doc.id, url); setAtts(r.attachments); onChanged(); }
                catch { setMsg('Could not attach the photo — please try again.'); } finally { setAttBusy(false); }
              }} />
            </label>
          </div>
        </div>
      )}
      {viewing && <ReceiptViewer url={viewing} onClose={() => setViewing(null)} />}
      {kind === 'invoice' && doc.status !== 'paid' && (
        <div style={{ marginTop: 14, padding: '12px 14px', background: C.pinkSoft, borderRadius: 12 }}>
          <Row label="Paid so far" value={`AED ${money(doc.amount_paid_fils || 0)}`} />
          <Row label={<b>Balance due</b>} value={<b style={{ color: C.red }}>AED {money(doc.balanceFils ?? doc.total_fils)}</b>} />
          {doc.unpaidSince && <div style={{ fontSize: 11.5, color: C.muted2, fontWeight: 700, marginTop: 2 }}>Unpaid since {fmtDate(doc.unpaidSince)}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <input value={payAmt} inputMode="decimal" onChange={(e) => setPayAmt(e.target.value)} placeholder="Amount just paid (AED)" style={{ ...input, marginBottom: 0 }} />
            <Button disabled={busy} onClick={async () => {
              const add = parseAedFils(payAmt);
              if (add <= 0) return;
              setBusy(true);
              try { await api.finInvoicePayment(doc.id, (doc.amount_paid_fils || 0) + add); setPayAmt(''); onChanged(); onClose(); }
              catch { setMsg('Could not record payment.'); } finally { setBusy(false); }
            }}>Record</Button>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12, fontWeight: 700, color: C.ink, cursor: 'pointer', lineHeight: 1.4 }}>
            <input type="checkbox" checked={!!doc.remindDaily} onChange={async (e) => { await api.finInvoiceReminder(doc.id, e.target.checked); onChanged(); }} />
            🔔 Send a daily balance reminder (email + WhatsApp, with a pay link) until this is paid
          </label>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
        <Button tone="ghost" onClick={downloadPdf} disabled={busy}>⬇ Download PDF</Button>
        <Button tone="ghost" onClick={print}>🖨 Print</Button>
        <Button tone="ghost" onClick={email} disabled={busy}>📧 Email</Button>
        <Button tone="ghost" onClick={() => setMode('edit')}>✏️ Edit</Button>
        <Button tone="ghost" onClick={() => setMode('copy')}>⧉ Copy</Button>
        {kind === 'receipt' && <Button tone="ghost" onClick={() => setAddon(true)}>➕ Add-on</Button>}
        {kind === 'receipt' && (
          doc.order_id ? (
            <Button tone="danger" onClick={() => setRefund(true)}>↩ Refund</Button>
          ) : (
            <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
              <Button tone="danger" disabled>↩ Refund</Button>
              <span style={{ fontSize: 9.5, color: C.muted, fontWeight: 600, maxWidth: 160, lineHeight: 1.3 }}>this imported receipt isn't linked to an order yet</span>
            </span>
          )
        )}
        <Button tone="danger" onClick={del}>🗑 Delete</Button>
      </div>
      {msg && <div style={{ marginTop: 10, fontWeight: 700, fontSize: 12.5, color: msg.startsWith('✓') ? C.green : C.red }}>{msg}</div>}
      {addon && <AddonFlow onClose={() => setAddon(false)} />}
      {refund && doc.order_id && (
        <RefundDialog
          orderId={doc.order_id}
          lineItems={doc.lineItems ?? []}
          customerName={doc.customer_name}
          remainingFils={Number(doc.total_fils ?? 0) - (Number(doc.refundedFils ?? 0) || 0)}
          onDone={() => { refundedRef.current = true; onChanged(); }}
          onClose={() => { setRefund(false); if (refundedRef.current) onClose(); }}
        />
      )}
    </Modal>
  );
}

// How a receipt is shown once money has been refunded, per the owner's rule:
// a cancelled / missing item is REMOVED from the receipt; a quality refund is
// folded into the Discount (summed with any discount already there). The bottom
// line becomes the net total. Mirrors the customer-facing refund email exactly.
function receiptView(doc: any) {
  const refs = (Array.isArray(doc.refundedItems) ? doc.refundedItems : []).filter((r: any) => Number(r.amountFils) > 0);
  const isRemoval = (r: any) => r.reasonCategory === 'customer_cancellation' || r.reasonCategory === 'missing_item';
  const pool = refs.filter(isRemoval).map((r: any) => ({ label: String(r.label ?? '').trim().toLowerCase(), amt: Number(r.amountFils), used: false }));
  const extraDiscount = refs.filter((r: any) => !isRemoval(r)).reduce((s: number, r: any) => s + Number(r.amountFils), 0);
  const items = (doc.lineItems ?? []).filter((l: any) => {
    const m = pool.find((p: any) => !p.used && p.label === String(l.name).trim().toLowerCase() && p.amt === Number(l.amountFils));
    if (m) { m.used = true; return false; }
    return true;
  });
  // A removal that matched no line is folded into the discount, so the shown
  // lines always reconcile to the net total (same rule as the email).
  const unmatchedRemoval = pool.filter((p: any) => !p.used).reduce((s: number, p: any) => s + p.amt, 0);
  const refundedFils = Math.max(Number(doc.refundedFils ?? 0) || 0, refs.reduce((s: number, r: any) => s + Number(r.amountFils), 0));
  // Catch-all so the shown lines always reconcile to the net total even when the
  // refund isn't fully itemised (legacy / partial rows) — fold any remainder not
  // covered by removed lines into the discount. Normal cases are unchanged.
  const matchedRemoval = pool.filter((p: any) => p.used).reduce((s: number, p: any) => s + p.amt, 0);
  const shownDiscount = Number(doc.discount_fils || 0) + Math.max(extraDiscount + unmatchedRemoval, refundedFils - matchedRemoval);
  const shownSubtotal = items.reduce((s: number, l: any) => s + Number(l.amountFils || 0), 0);
  const shownTotal = Number(doc.netTotalFils ?? (Number(doc.total_fils) - refundedFils));
  return { items, isRefund: refundedFils > 0, refundedFils, shownDiscount, shownSubtotal, shownTotal };
}

function docHtml(doc: any, kind: 'invoice' | 'receipt') {
  const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  // On a receipt, reflect any refund (removed item / added discount / net total).
  const rv = kind === 'receipt' ? receiptView(doc) : null;
  const refunding = !!(rv && rv.isRefund);
  const itemsOut = refunding ? rv!.items : (doc.lineItems ?? []);
  const subtotalOut = refunding ? rv!.shownSubtotal : Number(doc.subtotal_fils);
  const discountOut = refunding ? rv!.shownDiscount : Number(doc.discount_fils);
  const totalOut = rv && rv.isRefund ? money(rv.shownTotal) : doc.totalDisplay;
  const headLabel = rv && rv.isRefund ? (rv.shownTotal > 0 ? 'PARTIALLY REFUNDED' : 'REFUNDED') : 'PAID';
  const rows = itemsOut.map((l: any) => {
    const desc = l.description && String(l.description).trim() ? `<br><span style="color:#666;font-size:12px;line-height:1.5">${esc(String(l.description).trim()).replace(/\n/g, '<br>')}</span>` : '';
    // Package contents listed under the package line so the customer sees what's in it.
    const pkgItems = packageItemNames(l.name);
    const incl = pkgItems.length ? `<br><span style="color:#666;font-size:12px;line-height:1.6">${pkgItems.map((it) => { const d = packageItemDetail(it); return '• ' + esc(it) + (d ? `<br><span style="color:#999;font-size:11px;margin-left:12px">${esc(d)}</span>` : ''); }).join('<br>')}</span>` : '';
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">${esc(l.name)}${desc}${incl}<br><span style="color:#999;font-size:12px">${l.qty} × AED ${money(l.priceFils)}</span></td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:700">AED ${l.amountDisplay}</td></tr>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf8"><title>Eventana ${kind} ${esc(doc.number)}</title></head><body style="font-family:Arial,sans-serif;color:#3B3641;max-width:560px;margin:0 auto;padding:24px">
    <div style="background:linear-gradient(135deg,#F06CA8,#E94F9C);color:#fff;border-radius:18px;padding:22px;text-align:center;margin-bottom:20px">
      <div style="font-size:22px;font-weight:800">Eventana</div>
      <div style="font-size:13px;opacity:.9">${kind === 'receipt' ? `Sales Receipt · EV-${esc(doc.number)}` : `Invoice · #${esc(doc.number)}`}</div>
      <div style="font-size:30px;font-weight:800;margin-top:8px">AED ${totalOut}</div>
      ${kind === 'receipt' ? `<div style="margin-top:4px;font-weight:800;letter-spacing:1px">${headLabel}</div>` : ''}
    </div>
    <div style="font-size:14px;margin-bottom:12px"><b>${esc(doc.customer_name)}</b><br><span style="color:#999">${kind === 'receipt' ? (doc.date_tbd ? 'Event: TBD' : 'Event: ' + fmtDate(doc.date)) : fmtDate(doc.date ?? doc.issue_date)}${(kind === 'receipt' && doc.bookedOn && String(doc.bookedOn).slice(0, 10) !== String(doc.date ?? '').slice(0, 10)) ? ' · Booked ' + fmtDate(doc.bookedOn) : ''}</span></div>
    ${doc.event_for || doc.theme || doc.age ? `<table style="width:100%;font-size:13px;margin-bottom:12px">
      ${doc.event_for ? `<tr><td style="color:#999;padding:2px 0">Celebration for</td><td style="text-align:right;font-weight:700">${esc(doc.event_for)}</td></tr>` : ''}
      ${doc.age ? `<tr><td style="color:#999;padding:2px 0">Age</td><td style="text-align:right;font-weight:700">${esc(doc.age)}</td></tr>` : ''}
      ${doc.theme ? `<tr><td style="color:#999;padding:2px 0">Theme</td><td style="text-align:right;font-weight:700">${esc(doc.theme)}</td></tr>` : ''}
    </table>` : ''}
    <table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>
    <table style="width:100%;margin-top:12px;font-size:14px">
      <tr><td style="color:#777">Subtotal</td><td style="text-align:right">AED ${money(subtotalOut)}</td></tr>
      ${discountOut > 0 ? `<tr><td style="color:#777">Discount</td><td style="text-align:right">− AED ${money(discountOut)}</td></tr>` : ''}
      ${doc.shipping_fils > 0 ? `<tr><td style="color:#777">Shipping</td><td style="text-align:right">AED ${money(doc.shipping_fils)}</td></tr>` : ''}
      <tr><td style="font-weight:800;padding-top:8px">Total</td><td style="text-align:right;font-weight:800;color:#E94F9C;padding-top:8px">AED ${totalOut}</td></tr>
    </table>
    <div style="margin-top:24px;color:#bbb;font-size:12px;text-align:center">Thank you for choosing Eventana 🎉</div>
  </body></html>`;
}

function CustomerPicker({ onPick, onClose }: { onPick: (c: { id: number | null; name: string }) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [adding, setAdding] = useState(false);
  const [nc, setNc] = useState({ fullName: '', email: '', phone: '', backupPhone: '', emirate: '' });
  useEffect(() => { const t = setTimeout(() => api.finCustomers(q).then(setList).catch(() => setList([])), 250); return () => clearTimeout(t); }, [q]);
  return (
    <Modal title="Add customer" onClose={onClose}>
      {!adding ? (
        <>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers…" style={{ ...input, marginBottom: 10 }} autoFocus />
          <Button onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 10 }}>+ Add new customer</Button>
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {list.map((c) => (
              <button key={c.id} onClick={() => onPick({ id: c.id, name: c.full_name })} style={{ ...rowBtn }}>
                <span style={{ fontWeight: 700, color: C.ink }}>{c.full_name}</span>
                <span style={{ fontSize: 11, color: C.muted }}>{c.phone || c.email || c.emirate || ''}</span>
              </button>
            ))}
            {list.length === 0 && <div style={{ fontSize: 12.5, color: C.muted, padding: 10 }}>No matches.</div>}
          </div>
        </>
      ) : (
        <>
          <Field label="Customer name *"><input value={nc.fullName} onChange={(e) => setNc((s) => ({ ...s, fullName: e.target.value }))} style={input} autoFocus /></Field>
          <Field label="Email"><input value={nc.email} onChange={(e) => setNc((s) => ({ ...s, email: e.target.value }))} style={input} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Phone"><input value={nc.phone} onChange={(e) => setNc((s) => ({ ...s, phone: e.target.value }))} style={input} placeholder="05XXXXXXXX" /></Field>
            <Field label="Backup number"><input value={nc.backupPhone} onChange={(e) => setNc((s) => ({ ...s, backupPhone: e.target.value }))} style={input} placeholder="Optional" /></Field>
          </div>
          <Field label="Emirate">
            <select value={nc.emirate} onChange={(e) => setNc((s) => ({ ...s, emirate: e.target.value }))} style={input}>
              <option value="">— Select emirate —</option>
              {['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah', 'Al Ain'].map((em) => <option key={em} value={em}>{em}</option>)}
            </select>
          </Field>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button tone="ghost" onClick={() => setAdding(false)}>Back</Button>
            <div style={{ flex: 1 }} />
            <Button onClick={async () => { if (!nc.fullName.trim()) return; const c = await api.finAddCustomer(nc); onPick({ id: c.id, name: c.full_name }); }}>Save customer</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ItemPicker({ onPick, onClose }: { onPick: (it: { name: string; priceFils: number; description?: string | null }) => void; onClose: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState({ name: '', price: '', description: '' });
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.finItems().then(setItems).catch(() => setItems([])); }, []);
  const filtered = items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Add product or service" onClose={onClose}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items…" style={{ ...input, marginBottom: 10 }} autoFocus />
      <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 12 }}>
        {filtered.map((it, i) => (
          <button key={i} onClick={() => onPick({ name: it.name, priceFils: it.priceFils, description: it.description ?? '' })} style={rowBtn}>
            <span style={{ fontWeight: 700, color: C.ink }}>{it.name}</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: C.muted2 }}>AED {money(it.priceFils)}</span>
          </button>
        ))}
      </div>
      <div style={{ fontSize: 11, fontWeight: 800, color: C.pinkDeep, letterSpacing: '.4px', marginBottom: 6 }}>➕ NEW PRODUCT / SERVICE</div>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginBottom: 8, lineHeight: 1.5 }}>Not in the list? Add it here — it’s saved for next time, and the owner is notified.</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}><Field label="Name"><input value={custom.name} onChange={(e) => setCustom((s) => ({ ...s, name: e.target.value }))} style={input} /></Field></div>
        <div style={{ width: 110 }}><Field label="Price (AED)"><input value={custom.price} inputMode="decimal" onChange={(e) => setCustom((s) => ({ ...s, price: e.target.value }))} style={input} /></Field></div>
      </div>
      <Field label="Description — what's included (shows on the customer's invoice)">
        <textarea value={custom.description} onChange={(e) => setCustom((s) => ({ ...s, description: e.target.value }))} rows={3} placeholder="e.g. 2-hour setup · balloon arch · themed backdrop · 1 host" style={{ ...input, resize: 'vertical', width: '100%', boxSizing: 'border-box' }} />
      </Field>
      <Button disabled={saving} onClick={async () => {
        const name = custom.name.trim(); if (!name) return;
        const priceFils = parseAedFils(custom.price);
        const description = custom.description.trim();
        setSaving(true);
        try { await api.finCreateItem(name, priceFils, description || undefined); } catch { /* still add the line even if save fails */ }
        setSaving(false);
        onPick({ name, priceFils, description });
      }} style={{ marginTop: 4 }}>{saving ? '…' : 'Save & add'}</Button>
    </Modal>
  );
}

// ── Shared bits ──────────────────────────────────────────────────────────────
function Modal({ title, children, onClose, onSave, busy, err, saveLabel }: { title: string; children: ReactNode; onClose: () => void; onSave?: () => void; busy?: boolean; err?: string | null; saveLabel?: string }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(59,54,65,.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px 12px', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 480, maxHeight: '90dvh', display: 'flex', flexDirection: 'column', boxShadow: C.shadowLg }}
      >
        {/* Header stays put; only the body scrolls, so Save is always reachable
            even when the form is taller than the screen (mobile). */}
        <div style={{ display: 'flex', alignItems: 'center', padding: '16px 20px 12px', flex: 'none', borderBottom: `1px solid ${C.lineSoft}` }}>
          <button onClick={onClose} style={{ ...linkBtn, color: C.muted }}>Cancel</button>
          <div style={{ ...fredoka(15), flex: 1, textAlign: 'center' }}>{title}</div>
          {onSave ? <button onClick={onSave} disabled={busy} style={{ ...linkBtn, color: C.pinkDeep, fontWeight: 800 }}>{busy ? '…' : (saveLabel ?? 'Save')}</button> : <span style={{ width: 40 }} />}
        </div>
        <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '14px 20px 20px', flex: 1 }}>
          {children}
          {err && <div style={{ marginTop: 10, color: C.red, fontWeight: 700, fontSize: 12.5 }}>{err}</div>}
        </div>
      </div>
    </div>
  );
}

function DocRow({ title, sub, amount, badge, action, onClick }: { title: string; sub: string; amount: string; badge?: ReactNode; action?: ReactNode; onClick?: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 13px', border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 8, background: '#fff' }}>
      <div onClick={onClick} style={{ flex: 1, minWidth: 0, cursor: onClick ? 'pointer' : 'default' }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: C.ink }}>{title}</div>
        <div style={{ fontSize: 11.5, color: C.muted, fontWeight: 600 }}>{sub}</div>
        {badge}
      </div>
      <div style={{ textAlign: 'right' }}>
        <div onClick={onClick} style={{ ...fredoka(15), color: C.ink, cursor: onClick ? 'pointer' : 'default' }}>AED {amount}</div>
        {action}
      </div>
    </div>
  );
}

function StatusBadge({ status, overdueDays }: { status: string; overdueDays: number }) {
  const map: Record<string, { bg: string; fg: string; text: string }> = {
    paid: { bg: C.greenSoft, fg: C.green, text: 'PAID' },
    overdue: { bg: C.redSoft, fg: C.red, text: `OVERDUE ${overdueDays}d` },
    sent: { bg: C.pinkSoft, fg: C.pinkDeep, text: 'SENT' },
    viewed: { bg: C.yellowSoft, fg: C.yellowInk, text: 'VIEWED' },
    draft: { bg: '#F6EDF2', fg: C.muted2, text: 'DRAFT' },
  };
  const s = map[status] ?? map.draft;
  return <span style={{ ...pill, background: s.bg, color: s.fg, marginTop: 4, display: 'inline-block' }}>{s.text}</span>;
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700, color: C.muted2, padding: '2px 0' }}><span>{label}</span><span>{value}</span></div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label style={{ display: 'block', marginBottom: 10 }}><span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: C.muted, marginBottom: 4 }}>{label}</span>{children}</label>;
}
function Empty({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, padding: '18px 4px', textAlign: 'center' }}>{children}</div>;
}

const fmtDate = (d: string) => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const prettyCat = (c: string) => {
  const s = (c || 'other').trim();
  // A real account name (already spaced or capitalised, e.g. a QuickBooks
  // account) is shown EXACTLY as stored. Only the old snake_case presets
  // (e.g. "food_beverage") get prettified into Title Case.
  if (/[A-Z]/.test(s) || /\s/.test(s)) return s;
  return s.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
};

const input: CSSProperties = { width: '100%', border: `1px solid ${C.line}`, borderRadius: 10, padding: '9px 11px', fontSize: 12.5, fontWeight: 600, outline: 'none', background: '#fff', color: C.ink, marginBottom: 2 };
const linkBtn: CSSProperties = { background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: 2 };
const rowBtn: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '11px 8px', border: 'none', borderBottom: `1px solid ${C.lineSoft}`, background: 'none', cursor: 'pointer', textAlign: 'left' };
const pickRow: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '13px 12px', border: `1px solid ${C.line}`, borderRadius: 12, background: '#fff', cursor: 'pointer' };
const pill: CSSProperties = { fontSize: 10, fontWeight: 800, padding: '3px 8px', borderRadius: 8, letterSpacing: '.3px' };
