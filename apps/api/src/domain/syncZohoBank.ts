/**
 * Zoho Books → Bank Inbox bridge.
 *
 * Eventana's RAKBANK + Wio accounts are connected to Zoho Books (RAKBANK via
 * Yodlee, Wio as a direct partner feed). Zoho pulls every real bank movement
 * automatically — including charges that never trigger an SMS — and, unlike
 * QuickBooks, its API returns even the uncategorized feed lines. This job reads
 * those transactions on a schedule and drops each money-OUT (debit) into our
 * Bank Inbox as a PENDING row the owner approves with one tap (source='zoho'),
 * exactly like the Stripe fee sync.
 *
 * Only debits are queued: credits (customer money in) are already captured as
 * receipts/invoices, so queuing them would double-count income.
 *
 * Deduped by Zoho's transaction_id, so re-polling never doubles. Throttled to
 * every ~6h. No-op when Zoho isn't configured or a call fails — never throws
 * into the reconcile sweep.
 */
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { ingestExternalTxn, noteFeedSuccess, checkFeedStale, type ParsedAlert } from './bankInbox.js';
import { pushToOwner } from '../integrations/push.js';

const THROTTLE_MS = 6 * 60 * 60 * 1000;
// Feed history to consider. Yodlee/partner feeds rarely bring more than ~90
// days anyway; the watermark keeps steady-state runs cheap.
const FIRST_RUN_LOOKBACK_DAYS = 100;
// Re-scan this many days before the watermark on every run. It must be wide
// enough to absorb a bank-feed OUTAGE: when a Yodlee/partner feed disconnects
// (it needs periodic re-auth in Zoho) and is later reconnected, Zoho backfills
// the missed transactions with their ORIGINAL dates. A narrow window would see
// those as older than the watermark and skip them forever — the expense would
// silently never reach the Bank Inbox. 30 days covers a month-long outage;
// re-scanning is free because ingestExternalTxn dedupes by transaction_id.
const OVERLAP_DAYS = 30;
// Bank-feed freshness alert. If the NEWEST transaction Zoho holds (across all
// accounts) is older than this many days, the bank→Zoho feed has most likely
// disconnected (it needs a periodic reconnect + Refresh in Zoho Books) and
// expenses are silently not flowing — so we notify the owner + Marsha. 4 days
// absorbs a normal quiet weekend without crying wolf.
const STALE_FEED_DAYS = 4;
const STALE_ALERT_THROTTLE_MS = 24 * 60 * 60 * 1000; // re-warn at most once a day

/** Dubai "today" as YYYY-MM-DD. */
function dubaiToday(): string {
  return new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
}
function daysAgo(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Access token cached in memory for its lifetime (~1h), refreshed on demand.
let cachedToken: { token: string; exp: number } | null = null;

/** Refresh token from the env, else the one the bootstrap task stored in app_kv. */
async function refreshTokenValue(): Promise<string | null> {
  if (config.zoho.refreshToken) return config.zoho.refreshToken;
  const r = await pool.query<{ v: string }>(`SELECT v FROM app_secrets WHERE k = 'zoho_refresh_token'`).catch(() => ({ rows: [] as any[] }));
  return r.rows[0]?.v ?? null;
}

async function accessToken(): Promise<string | null> {
  const z = config.zoho;
  if (!z.clientId || !z.clientSecret) return null;
  const refreshToken = await refreshTokenValue();
  if (!refreshToken) return null;
  if (cachedToken && Date.now() < cachedToken.exp) return cachedToken.token;
  const qs = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: z.clientId,
    client_secret: z.clientSecret,
    grant_type: 'refresh_token',
  });
  const res = await fetch(`https://${z.accountsHost}/oauth/v2/token?${qs}`, { signal: AbortSignal.timeout(15000), method: 'POST' }).catch(() => null);
  if (!res || !res.ok) { console.error(`[zoho-sync] token request failed: ${res?.status ?? 'network'}`); return null; }
  const j: any = await res.json().catch(() => null);
  if (!j?.access_token) { console.error('[zoho-sync] no access_token in response:', j?.error ?? 'unknown'); return null; }
  cachedToken = { token: j.access_token, exp: Date.now() + (Number(j.expires_in ?? 3600) - 120) * 1000 };
  return cachedToken.token;
}

// Set when any Zoho GET fails during a run, so a partial run isn't counted as a success.
let zohoGetFailed = false;

async function zohoGet(path: string, token: string): Promise<any | null> {
  const z = config.zoho;
  const sep = path.includes('?') ? '&' : '?';
  const url = `https://${z.apiHost}/books/v3/${path}${sep}organization_id=${encodeURIComponent(z.organizationId ?? '')}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Authorization: `Zoho-oauthtoken ${token}` } }).catch(() => null);
  if (!res || !res.ok) { zohoGetFailed = true; console.error(`[zoho-sync] GET ${path} → ${res?.status ?? 'network'}`); return null; }
  return res.json().catch(() => { zohoGetFailed = true; return null; });
}

interface ZohoAccount { account_id: string; account_name: string; account_type: string; }

/** Bank / credit-card accounts to sync (config allow-list, else auto-discover). */
async function bankAccounts(token: string): Promise<ZohoAccount[]> {
  const j = await zohoGet('bankaccounts', token);
  const all: ZohoAccount[] = (j?.bankaccounts ?? []).map((a: any) => ({
    account_id: String(a.account_id),
    account_name: String(a.account_name ?? ''),
    account_type: String(a.account_type ?? ''),
  }));
  const allow = config.zoho.bankAccountIds;
  if (allow.length) return all.filter((a) => allow.includes(a.account_id));
  // Real money accounts only — not paypal/other-current-asset ledgers.
  return all.filter((a) => a.account_type === 'bank' || a.account_type === 'credit_card');
}

/** Direction from the bank-feed line. IMPORTANT: Zoho's `debit_or_credit` is from
 *  the BANK ACCOUNT's ledger perspective, which is the OPPOSITE of the statement:
 *  money OUT of the account (withdrawal/payment) = "credit"; money IN = "debit".
 *  Verified on a real feed line (a 10 AED withdrawal came through as "credit"). */
function isMoneyOut(t: any): boolean {
  const tt = String(t.transaction_type ?? '').toLowerCase();
  // EX1: an internal account-to-account transfer (Zoho 'transfer_fund', e.g.
  // RAKBANK⇄Wio) is NOT a spend — the money leaves one of our accounts and lands
  // in another. Queuing it as an expense wrongly cuts Cash on hand (the matching
  // credit side into the other account is never ingested). Skip it on EITHER
  // ledger direction so it can never post as a debit.
  if (tt === 'transfer_fund') return false;
  const dc = String(t.debit_or_credit ?? '').toLowerCase();
  if (dc === 'credit') return true;  // money OUT of the bank account
  if (dc === 'debit') return false;  // money IN
  // Fallback for categorized types (feed lines are 'uncategorized', so rarely hit).
  return ['expense', 'card_payment', 'owner_drawings', 'vendor_payment'].includes(tt);
}

export async function syncZohoBank(): Promise<void> {
  const z = config.zoho;
  if (!z.organizationId || !z.clientId || !z.clientSecret) return;
  await checkFeedStale('zoho', 'The Zoho bank feed');

  const last = await pool.query<{ v: string }>(`SELECT v FROM app_kv WHERE k = 'zoho_bank_sync_at'`).catch(() => ({ rows: [] as any[] }));
  if (last.rows[0] && Date.now() - new Date(last.rows[0].v).getTime() < THROTTLE_MS) return;

  const token = await accessToken();
  if (!token) return;
  zohoGetFailed = false;

  const accounts = await bankAccounts(token);
  if (!accounts.length) { console.log('[zoho-sync] no bank accounts to sync'); return; }

  // Only look back to the watermark (minus a small overlap), or the first-run
  // floor. ingestExternalTxn dedupes by transaction_id, so overlap is harmless.
  // The watermark column is TIMESTAMPTZ, so pg returns it as a JS Date — build the
  // floor from that Date directly (a bad String().slice() here was the "Invalid
  // time value" crash). Fall back to the first-run lookback if absent/unparseable.
  const wm = await pool.query<{ v: string }>(`SELECT v FROM app_kv WHERE k = 'zoho_bank_sync_since'`).catch(() => ({ rows: [] as any[] }));
  let floor = daysAgo(dubaiToday(), FIRST_RUN_LOOKBACK_DAYS);
  const wmVal = wm.rows[0]?.v as unknown;
  if (wmVal) {
    const d = new Date(wmVal as any);
    if (!Number.isNaN(d.getTime())) {
      d.setUTCDate(d.getUTCDate() - OVERLAP_DAYS);
      floor = d.toISOString().slice(0, 10);
    }
  }

  let pended = 0;
  let sampled = false;
  // Newest transaction date Zoho holds across all accounts — the feed-freshness
  // signal (captured from the DESC-sorted first row, BEFORE the floor cutoff, so
  // it still works even when the feed has been stale longer than the overlap).
  let newestTxnDate = '';
  for (const acc of accounts) {
    for (let page = 1; page <= 50; page++) {
      // The raw bank-FEED lines (what we want) live under Status.Uncategorized —
      // Zoho's default/Status.All list only returns categorized ledger entries,
      // which stays empty because we approve in our own app, not in Zoho.
      const j = await zohoGet(`banktransactions?account_id=${encodeURIComponent(acc.account_id)}&filter_by=Status.Uncategorized&sort_column=date&sort_order=D&page=${page}&per_page=200`, token);
      const list: any[] = j?.banktransactions ?? [];
      if (!list.length) break;
      // One-time visibility: log the raw shape of the first line so the exact
      // field names/values can be confirmed in Render logs after go-live.
      if (!sampled && list[0]) { console.log('[zoho-sync] sample txn:', JSON.stringify(list[0]).slice(0, 800)); sampled = true; }
      // Page 1 is sorted date-DESC, so list[0] is this account's newest line.
      if (page === 1 && list[0]?.date) {
        const d = String(list[0].date).slice(0, 10);
        if (d > newestTxnDate) newestTxnDate = d;
      }

      let hitFloor = false;
      for (const t of list) {
        const date = String(t.date ?? '').slice(0, 10);
        if (date && date < floor) { hitFloor = true; break; } // sorted desc → older ones follow
        if (!isMoneyOut(t)) {
          // Don't silently drop a line we couldn't classify: when Zoho gives no
          // debit/credit flag AND an uncategorized type, isMoneyOut returns false
          // and the line is skipped — if that was a genuine debit it'd vanish. Log
          // it so a real spend missing from the Inbox can be traced and added.
          const dc = String(t.debit_or_credit ?? '').toLowerCase();
          const tt2 = String(t.transaction_type ?? '').toLowerCase();
          if (!dc && tt2 !== 'transfer_fund') {
            console.warn('[zoho-sync] skipped unclassified line (no debit/credit flag) — check in Zoho:',
              JSON.stringify({ id: t.transaction_id, amount: t.amount, type: t.transaction_type, date }));
          }
          continue;
        }
        const amt = Number(t.amount ?? 0);
        const amountFils = Math.round(Math.abs(amt) * 100);
        if (amountFils <= 0) continue;
        const merchant = (String(t.payee ?? '').trim() || String(t.description ?? '').trim() || acc.account_name || 'Bank transaction').slice(0, 120);
        const tt = String(t.transaction_type ?? '').toLowerCase();
        const kind: ParsedAlert['kind'] = tt.includes('transfer') ? 'transfer' : tt.includes('drawings') ? 'withdrawal' : 'purchase';
        const ref = String(t.reference_number ?? '').trim();
        const raw = [
          `Zoho bank feed — ${acc.account_name}`,
          String(t.description ?? '').trim(),
          ref ? `Ref ${ref}` : '',
          `(zoho txn ${t.transaction_id})`,
        ].filter(Boolean).join(' · ').slice(0, 4000);
        const res = await ingestExternalTxn({
          amountFils,
          direction: 'debit',
          kind,
          merchant,
          postedOn: date || dubaiToday(),
          raw,
          source: 'zoho',
          dedupeKey: `zoho-${t.transaction_id}`,
        }).catch(() => null);
        if (res && !res.duplicate) pended++;
      }
      if (hitFloor) break;
      if (!(j?.page_context?.has_more_page)) break;
    }
  }

  if (!zohoGetFailed) await noteFeedSuccess('zoho');
  await pool.query(`INSERT INTO app_kv (k, v) VALUES ('zoho_bank_sync_at', now()) ON CONFLICT (k) DO UPDATE SET v = now()`).catch(() => {});
  await pool.query(`INSERT INTO app_kv (k, v) VALUES ('zoho_bank_sync_since', $1) ON CONFLICT (k) DO UPDATE SET v = $1`, [dubaiToday()]).catch(() => {});

  if (pended > 0) {
    console.log(`[zoho-sync] queued ${pended} bank transaction(s) for approval in Bank Inbox`);
    const title = '🏦 New bank transactions — needs review';
    const bodyMsg = `${pended} transaction${pended === 1 ? '' : 's'} synced from your bank. Open Bank Inbox to review and approve.`;
    const targets = await pool.query<{ id: string }>(
      `SELECT id FROM team_members WHERE active AND (lower(name) = 'marsha' OR access_level = 'owner')`,
    ).catch(() => ({ rows: [] as { id: string }[] }));
    for (const t of (false as boolean) ? targets.rows : []) { // owner, 29 Nov: removed (Bank Inbox still shows them)
      await pushToOwner('staff', t.id, title, bodyMsg, {}).catch(() => {});
    }
  }

  // ── Feed-freshness watchdog ──────────────────────────────────────────────
  // Only meaningful when the fetch actually succeeded (we saw a newest date).
  if (newestTxnDate) {
    await pool.query(
      `INSERT INTO app_kv (k, v) VALUES ('zoho_feed_latest_txn_date', $1) ON CONFLICT (k) DO UPDATE SET v = $1`,
      [newestTxnDate],
    ).catch(() => {});
    const ageDays = Math.floor((Date.parse(dubaiToday()) - Date.parse(newestTxnDate)) / 86_400_000);
    if (ageDays >= STALE_FEED_DAYS) {
      // Feed looks stalled — warn owner + Marsha, but at most once a day.
      const la = await pool.query<{ v: string }>(`SELECT v FROM app_kv WHERE k = 'zoho_feed_alert_at'`).catch(() => ({ rows: [] as { v: string }[] }));
      const lastAlert = la.rows[0]?.v ? new Date(la.rows[0].v).getTime() : 0;
      if (Date.now() - lastAlert >= STALE_ALERT_THROTTLE_MS) {
        console.warn(`[zoho-sync] feed looks STALE — newest transaction is ${ageDays} day(s) old (${newestTxnDate}); alerting owner + Marsha.`);
        const title = '⚠️ Bank feed stopped updating';
        const bodyMsg = `No new bank transactions since ${newestTxnDate} (${ageDays} days). The bank→Zoho feed likely disconnected — open Zoho Books ▸ Banking, Reconnect the account and tap Refresh. Expenses aren't syncing until then.`;
        const targets = await pool.query<{ id: string }>(
          `SELECT id FROM team_members WHERE active AND (lower(name) = 'marsha' OR access_level = 'owner')`,
        ).catch(() => ({ rows: [] as { id: string }[] }));
        for (const t of targets.rows) {
          await pushToOwner('staff', t.id, title, bodyMsg, {}).catch(() => {});
        }
        await pool.query(`INSERT INTO app_kv (k, v) VALUES ('zoho_feed_alert_at', now()) ON CONFLICT (k) DO UPDATE SET v = now()`).catch(() => {});
      }
    } else {
      // Healthy again — clear the throttle so a FUTURE outage alerts immediately.
      await pool.query(`DELETE FROM app_kv WHERE k = 'zoho_feed_alert_at'`).catch(() => {});
    }
  }
}
