/**
 * Read-only team status for the owner's virtual office ("طابق إيفنتانا").
 *
 * GET /api/team/status   (header x-report-key — the same key as the marketing report)
 *
 * For each active internal team member: their parties in the next 7 days (date,
 * start time, emirate, leader flag), open prep tasks due today/tomorrow, and
 * approved days off overlapping the next 7 days. Staff first names only — no
 * customer names, phones, emails or addresses ever leave this route. SELECTs only.
 */
import { config } from '../config.js';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { pool } from '../db/pool.js';
import { safeEqual } from '../payments/provider.js';
import { staffWhatsApp } from '../integrations/push.js';

const REPORT_KEY_SHA256 = 'd7adf93428c04153d718ec5a4d1084a9c5b78e63be712d392de4edf49b112ed9';
// Office sync keys (only their SHA-256 live here). Rotate by adding the new hash first,
// then removing the old one once nothing uses it.
//  - 7aea65…: old main chat (session_01RpnLCvGnFFjpdTAksJQmm8), remove after the move
//  - 4fd254…: new main chat (28 Nov 2026)
const OFFICE_KEY_SHA256S: readonly string[] = [
  '7aea653830487eb7c8005bc03c32942b0ede599427388a205112a31d22972653',
  '4fd25487f73b44496dc95f2fb7d171e486c2a6f84386025c4713d7add61bf379',
];

// x-office-key (28 Nov): the same key in a header the network proxy never rewrites. The proxy
// swaps x-report-key for a saved secret that doesn't match, so the team sends x-office-key.
function keyOk(raw: string | undefined): boolean {
  // Tolerate a key saved with stray spaces/newlines, quotes or a scheme word in front
  // (e.g. "Bearer <key>") by the network proxy's secret form.
  const given = raw?.trim().replace(/^(bearer|token|key|apikey|api-key)\s+/i, '').replace(/^["']|["']$/g, '').trim();
  const envKey = process.env.MARKETING_REPORT_KEY;
  // A separate key only for the owner's virtual office sync (only its SHA-256 lives here).
  if (given) {
    const h = createHash('sha256').update(given).digest('hex');
    if (OFFICE_KEY_SHA256S.some((k) => safeEqual(h, k))) return true;
    for (const k of learnedKeyShas) if (safeEqual(h, k)) return true;
  }
  return (!!envKey && envKey.length >= 24 && safeEqual(given, envKey))
    || (!!given && safeEqual(createHash('sha256').update(given).digest('hex'), REPORT_KEY_SHA256));
}

/**
 * Keys "learned" from the cloud proxy (28 Nov). The owner saved the office key as a network
 * secret, but the proxy injects a value we can't see and that isn't the original key. A session
 * holding the real key calls POST /api/team/keys/learn with BOTH headers: x-office-key (real,
 * proves who it is) and x-report-key (rewritten by the proxy to the saved secret). Only the
 * SHA-256 of the proxy value is stored, so background sessions that send x-report-key work too.
 */
let learnedKeyShas = new Set<string>();
async function loadLearnedKeys(): Promise<void> {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_team_keys (sha text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())`);
    const r = await pool.query<{ sha: string }>(`SELECT sha FROM ai_team_keys`);
    learnedKeyShas = new Set(r.rows.map((x) => x.sha));
  } catch { /* table missing or DB down: only the built-in keys work */ }
}

export async function teamStatusRoutes(app: FastifyInstance): Promise<void> {
  await loadLearnedKeys();

  app.post('/api/team/keys/learn', async (request, reply) => {
    const office = request.headers['x-office-key'];
    const o = (Array.isArray(office) ? office[0] : office)?.trim();
    // Only a built-in office key may teach a new one (never a learned one).
    if (!o || !OFFICE_KEY_SHA256S.some((k) => safeEqual(createHash('sha256').update(o).digest('hex'), k))) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const rk = request.headers['x-report-key'];
    const v = (Array.isArray(rk) ? rk[0] : rk)?.trim().replace(/^(bearer|token|key|apikey|api-key)\s+/i, '').replace(/^["']|["']$/g, '').trim();
    if (!v || v.length < 24) return reply.code(400).send({ error: 'x-report-key missing or too short (min 24 chars)' });
    const sha = createHash('sha256').update(v).digest('hex');
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_team_keys (sha text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query(`INSERT INTO ai_team_keys (sha) VALUES ($1) ON CONFLICT DO NOTHING`, [sha]);
    learnedKeyShas.add(sha);
    return { ok: true, learned: learnedKeyShas.size };
  });
  /**
   * POST /api/team/notify  { to: "Marsha", headline, details }  (header x-report-key)
   * Lets the AI team send a short ENGLISH work message to ONE active internal team
   * member on WhatsApp, through the approved staff_notify template and the phone
   * already stored in Ops. Staff only — never a customer. Max 10 per day overall.
   */
  /** GET /api/team/replies — the last 30 WhatsApp messages Marsha sent back from the company phone. */
  app.get('/api/team/replies', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const r = await pool.query(
      `SELECT body, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at
         FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = '564500777'
        ORDER BY created_at DESC LIMIT 30`).catch(() => ({ rows: [] }));
    const sent = await pool.query(
      `SELECT to_name, headline, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at
         FROM ai_team_notify_log ORDER BY created_at DESC LIMIT 30`).catch(() => ({ rows: [] }));
    const open = await pool.query(
      `SELECT id, text, marsha_said, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at
         FROM ai_team_requests WHERE status = 'open' ORDER BY created_at DESC LIMIT 100`).catch(() => ({ rows: [] })); // audit 11 Dec: newest first (was the 30 oldest)
    return { fromMarsha: r.rows, sentByTeam: sent.rows, openRequests: open.rows };
  });

  /**
   * GET /api/team/requests?open=1 — read-only: Marsha's and the owner's requests to the team (open=1: still open),
   * each with has_task (a tracked owner task exists for it). Night review 9 Dec (GM-36): the daily checklist
   * reads «open Marsha requests» and «OWNER requests without a task» here; only POST …/close existed.
   * (The same open list is also in GET /api/team/replies → openRequests.)
   */
  app.get('/api/team/requests', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const open = ['1', 'true', 'yes'].includes(String((request.query as { open?: string })?.open ?? '').toLowerCase());
    await (await import('../domain/ownerTasks.js')).ensureTable().catch(() => {});
    const r = await pool.query(
      `SELECT r.id, r.source, r.text, r.marsha_said, r.status,
              to_char(r.created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at,
              EXISTS (SELECT 1 FROM ai_owner_tasks t WHERE t.request_id = r.id) AS has_task
         FROM ai_team_requests r
        WHERE ${open ? `r.status = 'open'` : `r.created_at > now() - interval '7 days'`}
        ORDER BY r.created_at LIMIT 100`).catch(() => ({ rows: [] as unknown[] }));
    return { open, count: r.rows.length, requests: r.rows };
  });

  /** POST /api/team/requests/close { id } — the team finished one of Marsha's requests. */
  app.post('/api/team/requests/close', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const id = Number((request.body as { id?: unknown } | undefined)?.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'id required' });
    const r = await pool.query(`UPDATE ai_team_requests SET status = 'done', done_at = now() WHERE id = $1 AND status = 'open'`, [id]);
    return { ok: (r.rowCount ?? 0) > 0 };
  });

  /** POST /api/team/stock { type: resolve_issue|missing_ordered|missing_received, item } — Sheikha's stock updates. */
  app.post('/api/team/stock', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { type?: unknown; item?: unknown };
    const { applyStockUpdate } = await import('../domain/sheikha.js');
    return { ok: await applyStockUpdate(String(b.type ?? ''), String(b.item ?? '')) };
  });

  /** GET /api/team/marsha-tasks — Marsha's open Ops tasks, for Sheikha's schedule. */
  app.get('/api/team/marsha-tasks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { marshaTasks } = await import('../domain/sheikha.js');
    return { tasks: await marshaTasks() };
  });

  /** POST /api/team/remind { at: "YYYY-MM-DD HH:MM" (Dubai), text } — a reminder Sheikha sends Marsha. */
  app.post('/api/team/remind', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { at?: unknown; text?: unknown; replace?: unknown; ownerSaysNow?: unknown };
    // replace: drop unsent reminders whose text contains this word first (to move a reminder).
    let removed = 0;
    const word = String(b.replace ?? '').trim();
    if (word.length >= 3) removed = (await pool.query(`DELETE FROM ai_reminders WHERE sent_at IS NULL AND text ILIKE $1`, [`%${word}%`])).rowCount ?? 0;
    const { addReminder } = await import('../domain/sheikha.js');
    // Review 12 Dec (finding 36): a reminder from the team follows Marsha's hours (10:00–23:00, not on her day off),
    // unless the owner said it must go at that exact time (ownerSaysNow).
    return { ok: await addReminder(String(b.at ?? ''), String(b.text ?? ''), { staffHours: b.ownerSaysNow !== true }), removed };
  });

  /**
   * Owner, 7 Dec: website leads → Sheikha on WhatsApp.
   * POST /api/team/d360/web-reply-template  submit the template for Meta review.
   * GET  /api/team/web-leads                the contacts and their status.
   * POST /api/team/web-leads/contact { phone, name, lang, line, ref }  one contact the owner ordered (old leads).
   * POST /api/team/web-leads/auto { on }    switch the automatic contact on or off.
   */
  /** POST /api/team/suppliers/brief { brief, phones?: string[], needLike?: string } — Marsha's full brief for Sheikha's supplier chats. */
  app.post('/api/team/suppliers/brief', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { brief?: string; phones?: string[]; needLike?: string };
    if (!String(b.brief ?? '').trim()) return reply.code(400).send({ error: 'brief required' });
    const { setBrief } = await import('../domain/supplierAgent.js');
    return { ok: true, updated: await setBrief(String(b.brief).slice(0, 6000), { phones: Array.isArray(b.phones) ? b.phones.map(String) : undefined, needLike: b.needLike ? String(b.needLike) : undefined }) };
  });
  /** POST /api/team/suppliers/reply-now { phone } — let Sheikha answer one supplier now (after a brief was added). */
  app.post('/api/team/suppliers/reply-now', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const phone = String(((request.body ?? {}) as { phone?: string }).phone ?? '');
    const { supplierName } = await import('../domain/suppliers.js');
    const name = await supplierName(phone);
    if (!name) return reply.code(404).send({ error: 'not a supplier' });
    void (await import('../domain/supplierAgent.js')).handleSupplierMessage(phone, name);
    return { ok: true, name };
  });
  /** GET /api/team/refund-check — refunds recorded in Ops vs what Stripe/Tabby/Tamara really refunded (read-only at the provider). */
  /** POST /api/team/invoice-reminder { number, on } — owner, 7 Dec: companies get no automatic payment reminders; Marsha follows them herself. */
  app.post('/api/team/invoice-reminder', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { number?: unknown; on?: unknown };
    const r = await pool.query<{ id: number }>(`SELECT id FROM finance_invoices WHERE number = $1 LIMIT 1`, [String(b.number ?? '')]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'invoice not found' });
    const { setInvoiceReminder } = await import('../domain/finance.js');
    const inv = await setInvoiceReminder(r.rows[0].id, Boolean(b.on));
    return { ok: true, number: String(b.number), remindDaily: Boolean(b.on), customer: (inv as any)?.customerName ?? null };
  });
  /** POST /api/team/invoice-delete { number } — owner, 7 Dec: delete one invoice she named. Returns the full row first, as a backup. */
  app.post('/api/team/invoice-delete', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const number = String(((request.body ?? {}) as { number?: unknown }).number ?? '').trim();
    const r = await pool.query(`SELECT * FROM finance_invoices WHERE number = $1 LIMIT 1`, [number]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'invoice_not_found' });
    const { deleteInvoice } = await import('../domain/finance.js');
    await deleteInvoice(r.rows[0].id);
    return { ok: true, deleted: number, backup: r.rows[0] };
  });
  /**
   * POST /api/team/tabby/webhook-check { fix?: boolean } — does the X-Eventana-Signature value
   * Tabby stores for our webhook equal our current TABBY_WEBHOOK_SECRET? Lists the sandbox and
   * live registrations; reports only true/false + an 8-char sha256 prefix (never a secret).
   * fix:true deletes our stale registration(s) for /api/webhooks/tabby and registers a fresh one
   * with the current secret (is_test by mode), then checks again.
   */
  app.post('/api/team/tabby/webhook-check', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const fix = ((request.body ?? {}) as { fix?: unknown }).fix === true;
    const { config } = await import('../config.js');
    const { getProvider } = await import('../payments/index.js');
    const { TabbyProvider } = await import('../payments/tabby.js');
    const { checkTabbyWebhooks } = await import('../payments/tabbyWebhookCheck.js');
    const cfg = config.providers.tabby;
    let provider: unknown = null;
    try { provider = getProvider('tabby'); } catch { provider = null; }
    if (!(provider instanceof TabbyProvider)) {
      return reply.code(409).send({ error: 'tabby_not_connected', mode: cfg.mode });
    }
    const ourUrl = `${String(config.publicApiUrl).replace(/\/$/, '')}/api/webhooks/tabby`;
    const result = await checkTabbyWebhooks(provider, { mode: cfg.mode, ourUrl, secret: cfg.webhookSecret, fix });
    request.log.info({ fix, okBefore: result.before.ok, okAfter: result.after?.ok ?? null }, '[tabby] webhook-check');
    return result;
  });
  app.get('/api/team/refund-check', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { checkProviderRefunds } = await import('../domain/dailyAudit.js');
    const rows = await checkProviderRefunds();
    return { rows, notSentBack: rows.filter((r) => (r.gapAed ?? 0) > 0) };
  });
  // Owner, 7 Dec: a credit we promised a customer (e.g. AED 500 off her next booking). It sits on her account
  // (customers.referral_credit_fils) and is taken off her next booking. Returns her balance.
  app.post('/api/team/customer-credit', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; aed?: unknown; reason?: unknown; ref?: unknown };
    const p9 = String(b.phone ?? '').replace(/\D/g, '').slice(-9);
    const aed = Number(b.aed);
    const ref = String(b.ref ?? '').trim();
    if (p9.length !== 9 || !(aed > 0 && aed <= 2000) || !ref) return reply.code(400).send({ error: 'phone, aed (1-2000) and ref required' });
    // Once per ref: a retried call never doubles the credit.
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_credits (ref TEXT PRIMARY KEY, phone9 TEXT NOT NULL, fils INT NOT NULL, reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const first = await pool.query(`INSERT INTO ai_customer_credits (ref, phone9, fils, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (ref) DO NOTHING`, [ref, p9, Math.round(aed * 100), String(b.reason ?? '').slice(0, 200)]);
    if (!first.rowCount) return { ok: true, alreadyAdded: true };
    const r = await pool.query<{ id: string; name: string; referral_credit_fils: number }>(
      `UPDATE customers SET referral_credit_fils = referral_credit_fils + $2
        WHERE id = (SELECT id FROM customers WHERE right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 ORDER BY registered_at DESC NULLS LAST LIMIT 1)
        RETURNING id, name, referral_credit_fils`, [p9, Math.round(aed * 100)]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'no customer with that number' });
    console.log(`[customer-credit] +AED ${aed} for customer ${r.rows[0].id} (${String(b.reason ?? '').slice(0, 120)})`);
    return { ok: true, customer: r.rows[0].name, balanceAed: Number(r.rows[0].referral_credit_fils) / 100 };
  });
  // Owner, 7 Dec: Sheikha's self-learning. POST runs a round now (uses the Sonnet model); GET shows the lessons and the week's numbers.
  app.post('/api/team/sheikha/learn', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { learnFromWeek } = await import('../domain/sheikhaLearning.js');
    return learnFromWeek();
  });
  app.get('/api/team/sheikha/learn', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/sheikhaLearning.js');
    const r = await pool.query(`SELECT value FROM settings WHERE key = 'sheikha_lessons'`).catch(() => ({ rows: [] as Array<{ value: unknown }> }));
    return { current: r.rows[0]?.value ?? null, statsNow: await m.weekStats(7), conversionByDay: await m.conversionByDay(14) };
  });
  // Owner, 7 Dec: the 3,499 offer to customers who went quiet. {on?: boolean} switches it; always returns who would get it now.
  app.post('/api/team/silent-offer', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/silentOffer.js');
    const on = (request.body as { on?: unknown })?.on;
    if (on === true) await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT (k) DO NOTHING`, [m.SILENT_OFFER_KEY]);
    if (on === false) await pool.query(`DELETE FROM app_kv WHERE k = $1`, [m.SILENT_OFFER_KEY]);
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_silent_offers (phone9 TEXT PRIMARY KEY, phone TEXT NOT NULL, lang TEXT, ok BOOLEAN, error TEXT, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const list = await m.silentOfferCandidates();
    const sent = await pool.query(`SELECT count(*)::int n FROM ai_silent_offers WHERE ok`);
    return { on: await m.silentOfferOn(), wouldGetItNow: list.map((c) => ({ name: c.name, end: c.p9.slice(-4), lang: c.lang })), sentSoFar: sent.rows[0]?.n ?? 0, sample: m.silentOfferText('ar', 'فاطمة') };
  });
  app.post('/api/team/d360/follow-up-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const d = await import('../integrations/d360.js');
    if ((request.body as { check?: boolean })?.check) return { templates: (await d.listTemplates360()).filter((t) => t.name === d.FOLLOW_UP_TEMPLATE).map((t) => `${t.language}:${t.status}`) };
    return { results: await d.createFollowUpTemplates() };
  });
  app.post('/api/team/d360/booking-q-short-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { createBookingQShortTemplates } = await import('../integrations/d360.js');
    return { results: await createBookingQShortTemplates() };
  });
  app.post('/api/team/d360/supplier-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { createSupplier0777Template, supplier0777Ready } = await import('../integrations/d360.js');
    return { result: await createSupplier0777Template(), approved: await supplier0777Ready() };
  });
  app.post('/api/team/d360/web-reply-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { createWebReplyTemplates } = await import('../integrations/d360.js');
    return { results: await createWebReplyTemplates() };
  });
  app.get('/api/team/web-leads', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const w = await import('../domain/webLeadAuto.js');
    await w.addWebLead('__probe__', '0', 'probe', '', 'ar', '').then(() => pool.query(`DELETE FROM ai_web_lead_contacts WHERE ref = '__probe__'`)).catch(() => {});
    const rows = await pool.query(`SELECT id, ref, right(phone, 4) AS phone_end, kind, name, lang, line, status, error, tries,
        to_char(created_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, to_char(sent_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS sent
        FROM ai_web_lead_contacts ORDER BY id DESC LIMIT 100`);
    return { auto: await w.autoOn(), approved: [...(await w.webReplyLangs())], contacts: rows.rows };
  });
  app.post('/api/team/web-leads/contact', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: string; name?: string; lang?: string; line?: string; ref?: string };
    const phone = String(b.phone ?? '').replace(/\D/g, '');
    if (phone.length < 9 || !String(b.line ?? '').trim() || !String(b.ref ?? '').trim()) return reply.code(400).send({ error: 'phone, line and ref are required' });
    const w = await import('../domain/webLeadAuto.js');
    const added = await w.addWebLead(`manual:${String(b.ref)}`, phone, 'manual', String(b.name ?? ''), b.lang === 'en' ? 'en' : 'ar', String(b.line));
    return { ok: true, added };
  });
  app.post('/api/team/web-leads/auto', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const on = Boolean(((request.body ?? {}) as { on?: unknown }).on);
    await pool.query(`INSERT INTO settings (key, value) VALUES ('web_lead_auto', to_jsonb($1::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [on ? 'on' : 'off']);
    return { ok: true, auto: on };
  });

  /**
   * POST /api/team/prep-task/:id/complete { by?: string }
   * Owner, 7 Dec («تسعه وعشره قفلهم»): close one Ops task by id when the owner says so.
   * Same effect as ticking it in the Ops app; the closer is recorded as the owner's order.
   */
  app.post('/api/team/prep-task/:id/complete', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const id = String((request.params as { id: string }).id ?? '');
    if (!/^\d+$/.test(id)) return reply.code(400).send({ error: 'bad_id' });
    const by = String(((request.body ?? {}) as { by?: unknown }).by ?? 'Closed on Sheem\'s order').slice(0, 120);
    const before = await pool.query<{ title: string; status: string }>(`SELECT title, status FROM prep_tasks WHERE id = $1`, [id]);
    if (!before.rows[0]) return reply.code(404).send({ error: 'not_found' });
    const { completePrepTask } = await import('../domain/prep.js');
    await completePrepTask(id, { completedBy: by, actor: 'owner via AI team' });
    return { ok: true, id: Number(id), title: before.rows[0].title, was: before.rows[0].status };
  });

  /**
   * POST /api/team/close-past-tasks { dryRun?: boolean }
   * Owner (27 Nov): «خله شيخه تسكر كل المهام». Marks every unfinished prep task of
   * a party that is already over (event date before today, Dubai) as completed,
   * stamped as Sheikha's cleanup. Future parties and tasks without a party are untouched.
   */
  app.post('/api/team/close-past-tasks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const dry = (request.body as { dryRun?: unknown } | undefined)?.dryRun !== false;
    const where = `pt.status <> 'completed' AND pt.event_id = e.id
                   AND e.event_date < (now() AT TIME ZONE 'Asia/Dubai')::date`;
    const n = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM prep_tasks pt, events e WHERE ${where}`);
    if (dry) return { dryRun: true, wouldClose: n.rows[0]?.n ?? 0 };
    const r = await pool.query(
      `UPDATE prep_tasks pt SET status = 'completed', completed_by = 'Sheikha (AI team): past party cleanup', completed_at = now()
         FROM events e WHERE ${where}`);
    return { dryRun: false, closed: r.rowCount ?? 0 };
  });

  /** POST /api/team/supplier-template — submit/check the Meta template for supplier inquiries. */
  app.post('/api/team/supplier-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { ensureSupplierTemplate } = await import('../domain/suppliers.js');
    return ensureSupplierTemplate();
  });

  /** POST /api/team/supplier-message { phone, name, need } — Sheikha opens a chat with a supplier (owner-approved, 10/day). */
  app.post('/api/team/supplier-message', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; name?: unknown; need?: unknown };
    const { messageSupplier } = await import('../domain/suppliers.js');
    return messageSupplier(String(b.phone ?? ''), String(b.name ?? ''), String(b.need ?? ''));
  });

  /** GET /api/team/meta-status — read-only: Meta business verification + number status (for coexistence). */
  app.get('/api/team/meta-status', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { config: cfg } = await import('../config.js');
    const tok = cfg.whatsapp.accessToken, waba = process.env.WHATSAPP_WABA_ID;
    if (!tok || !waba) return { error: 'not_configured' };
    const g = async (path: string) => {
      const r = await fetch(`https://graph.facebook.com/${cfg.meta.graphVersion}/${path}`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(15000) });
      const j: any = await r.json().catch(() => ({}));
      return r.ok ? j : { error: j?.error?.message ?? r.status };
    };
    return {
      waba: await g(`${waba}?fields=name,account_review_status,business_verification_status,ownership_type,owner_business_info`),
      numbers: await g(`${waba}/phone_numbers?fields=display_phone_number,verified_name,name_status,status,platform_type,code_verification_status,quality_rating,messaging_limit_tier`),
    };
  });

  // Finish a booking end to end (owner, 28 Nov): event + confirmation email/WhatsApp + crew.
  // Preview of tomorrow's brief to Marsha (sent automatically at 22:00 Dubai).
  // Read-only SQL for the AI team (same guard as Shamma/Sheikha's query_db: one SELECT,
  // READ ONLY transaction, 8 s, 200 rows, no secret columns). Owner, 29 Nov: full data access.
  app.post('/api/team/query', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { runReadOnlySql } = await import('../domain/dbTool.js');
    return reply.type('application/json').send(await runReadOnlySql(String(((request.body ?? {}) as { sql?: unknown }).sql ?? '')));
  });

  // Sheikha's customer replies (shadow drafts or sent), for review against what the team really sent.
  app.get('/api/team/sheikha-customer', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { customerMode } = await import('../domain/sheikhaCustomer.js');
    const { d360Ready } = await import('../integrations/d360.js');
    const rows = (await pool.query(`SELECT id, right(phone,4) AS phone_end, inbound, mode, reply, escalation, status, error,
        to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at FROM ai_customer_replies ORDER BY id DESC LIMIT 100`).catch(() => ({ rows: [] }))).rows;
    return { mode: await customerMode(), canSend: await d360Ready(), rows };
  });
  app.post('/api/team/sheikha-customer/mode', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { mode?: unknown; deliveryDiscountPct?: unknown };
    const mode = String(b.mode ?? '');
    // Owner, 7 Dec: 'away' = Sheikha answers and sells only while Marsha is away (day off, night, 30+ min waits).
    if (!['off', 'shadow', 'live', 'away'].includes(mode)) return reply.code(400).send({ error: 'mode must be off|shadow|live|away' });
    await pool.query(`INSERT INTO settings (key, value, updated_by) VALUES ('sheikha_customer_mode', to_jsonb($1::text), 'ai-team')
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'ai-team'`, [mode]);
    // Owner, 7 Dec: the delivery discount for paying in full on the link (100 = free delivery).
    if (b.deliveryDiscountPct != null) {
      const pct = Number(b.deliveryDiscountPct);
      if (!(pct >= 0 && pct <= 100)) return reply.code(400).send({ error: 'deliveryDiscountPct 0-100' });
      await pool.query(`INSERT INTO settings (key, value, updated_by) VALUES ('away_delivery_discount_pct', to_jsonb($1::text), 'ai-team')
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'ai-team'`, [String(pct)]);
    }
    return { ok: true, mode };
  });

  // Owner, 7 Dec («عدل الأسعار من السيستم وحطها مثل الكتالوج»): set service prices to the catalogue. Returns the old prices.
  app.post('/api/team/catalog-prices', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const items = Array.isArray((request.body as { items?: unknown })?.items) ? (request.body as { items: Array<{ id?: unknown; aed?: unknown }> }).items : [];
    const changed: Array<{ id: string; name: string; oldAed: number; newAed: number }> = [];
    for (const it of items.slice(0, 50)) {
      const id = String(it.id ?? ''), aed = Number(it.aed);
      if (!id || !(aed > 0 && aed < 100000)) continue;
      const r = await pool.query<{ name: string; old: number }>(`UPDATE services s SET price_fils = $2 FROM (SELECT id, price_fils AS old FROM services WHERE id = $1) o
          WHERE s.id = o.id RETURNING s.name, o.old`, [id, Math.round(aed * 100)]);
      if (r.rows[0]) changed.push({ id, name: r.rows[0].name, oldAed: Number(r.rows[0].old) / 100, newAed: aed });
    }
    const { loadConfig, savePricingRules } = await import('../domain/settings.js');
    // Owner, 7 Dec: the extra-hour price (kids birthday packages only).
    const hourAed = Number((request.body as { additionalHourAed?: unknown })?.additionalHourAed);
    if (hourAed > 0 && hourAed < 10000) {
      const before = (await loadConfig(pool, { fresh: true })).rules.additionalHourFils;
      await savePricingRules({ additionalHourFils: Math.round(hourAed * 100) }, 'ai-team');
      changed.push({ id: 'additionalHour', name: 'Additional hour', oldAed: before / 100, newAed: hourAed });
    }
    await loadConfig(pool, { fresh: true }).catch(() => {});
    return { ok: true, changed };
  });

  // Owner, 7 Dec («الكاتالوج صح»): package contents and service wording set to the catalogue. Returns what changed.
  app.post('/api/team/catalog-text', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { packageItems?: Array<{ packageId?: unknown; from?: unknown; name?: unknown; detail?: unknown }>; services?: Array<{ id?: unknown; shortDescription?: unknown; detail?: unknown; perPiece?: unknown; active?: unknown }>; packages?: Array<{ id?: unknown; capacity?: unknown }> };
    const changed: string[] = [];
    for (const it of (Array.isArray(b.packageItems) ? b.packageItems : []).slice(0, 40)) {
      const r = await pool.query(`UPDATE package_items SET name = $3, detail = COALESCE($4, detail) WHERE package_id = $1 AND name = $2`,
        [String(it.packageId ?? ''), String(it.from ?? ''), String(it.name ?? '').slice(0, 120), it.detail == null ? null : String(it.detail).slice(0, 400)]);
      if (r.rowCount) changed.push(`${it.packageId}: ${it.from} → ${it.name}`);
    }
    for (const it of (Array.isArray(b.services) ? b.services : []).slice(0, 40)) {
      const r = await pool.query(`UPDATE services SET short_description = COALESCE($2, short_description), detail = COALESCE($3, detail),
          pricing = CASE WHEN $4::int > 0 THEN jsonb_build_object('kind', 'per_piece', 'minQuantity', $4::int) ELSE pricing END,
          active = COALESCE($5::boolean, active) WHERE id = $1`,
        [String(it.id ?? ''), it.shortDescription == null ? null : String(it.shortDescription).slice(0, 160), it.detail == null ? null : String(it.detail).slice(0, 600),
          it.perPiece === true ? 1 : Math.max(0, Math.min(500, Math.round(Number(it.perPiece) || 0))), typeof it.active === 'boolean' ? it.active : null]);
      if (r.rowCount) changed.push(`${it.id}: ${it.shortDescription}`);
    }
    for (const it of (Array.isArray(b.packages) ? b.packages : []).slice(0, 20)) {
      const r = await pool.query(`UPDATE packages SET capacity = $2 WHERE id = $1`, [String(it.id ?? ''), String(it.capacity ?? '').slice(0, 60)]);
      if (r.rowCount) changed.push(`${it.id}: capacity ${it.capacity}`);
    }
    const { loadConfig } = await import('../domain/settings.js');
    await loadConfig(pool, { fresh: true }).catch(() => {});
    return { ok: true, changed };
  });

  // Owner, 7 Dec: answer a customer message again now (e.g. one Sheikha stayed out of), covering for Marsha.
  app.post('/api/team/sheikha-customer/retry', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    let id = String(((request.body ?? {}) as { inboundId?: unknown }).inboundId ?? '');
    let m = await pool.query<{ phone: string; body: string }>(`SELECT phone, body FROM whatsapp_messages WHERE wa_message_id = $1 AND direction = 'in'`, [id]);
    if (!m.rows[0]) return reply.code(404).send({ error: 'message not found' });
    // Review 12 Dec (finding 43): she wrote again since: her LATEST message is answered (it sees the whole chat), never
    // an older one alongside the live answer.
    const latest = await pool.query<{ id: string; phone: string; body: string }>(`SELECT n.wa_message_id id, n.phone, n.body FROM whatsapp_messages n, (SELECT created_at, phone FROM whatsapp_messages WHERE wa_message_id = $1) o
        WHERE right(regexp_replace(n.phone,'\\D','','g'),9) = right(regexp_replace(o.phone,'\\D','','g'),9) AND n.direction = 'in' AND n.created_at > o.created_at AND COALESCE(n.body,'') <> ''
        ORDER BY n.created_at DESC LIMIT 1`, [id]).catch(() => ({ rows: [] as { id: string; phone: string; body: string }[] }));
    if (latest.rows[0]) { id = latest.rows[0].id; m = { ...m, rows: [latest.rows[0]] } as typeof m; }
    await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id = $1`, [id]);
    const { sheikhaCustomerInbound } = await import('../domain/sheikhaCustomer.js');
    await sheikhaCustomerInbound({ phone: m.rows[0].phone, name: null, messageId: id, text: m.rows[0].body, timestamp: new Date() } as any, { late: true, force: true });
    const r = await pool.query(`SELECT status, reply, escalation, error FROM ai_customer_replies WHERE inbound_id = $1`, [id]);
    return { ok: true, result: r.rows[0] ?? null };
  });

  // Wake Sheikha on a pending customer task now (e.g. a follow-up the watch missed).
  app.post('/api/team/sheikha/followup', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; task?: unknown; customerText?: unknown };
    if (!b.phone || !b.task) return reply.code(400).send({ error: 'phone and task required' });
    const { runFollowUp } = await import('../domain/sheikhaWatch.js');
    void runFollowUp(String(b.phone), String(b.task), String(b.customerText ?? ''));
    return { ok: true, started: true };
  });

  // One-time setup links for secrets (no key ever goes through chat). The team asks for a link…
  app.post('/api/team/setup-link', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const name = String(((request.body ?? {}) as { name?: unknown }).name ?? '');
    if (!['d360_api_key', 'azure_speech_key', 'azure_speech_region', 'instagram_app_secret', 'instagram_app_id', 'tiktok_client_secret'].includes(name)) return reply.code(400).send({ error: 'unknown secret' });
    const { newSetupToken } = await import('../domain/appSecrets.js');
    return { url: `https://eventana-api.onrender.com/setup/secret?t=${await newSetupToken(name)}`, expiresInMinutes: 30 };
  });
  // …and a person (or Sultan in Chrome) pastes the value into this page once.
  app.get('/setup/secret', async (request, reply) => {
    const t = String((request.query as { t?: string }).t ?? '').replace(/[^A-Za-z0-9_-]/g, '');
    reply.type('text/html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Eventana setup</title>
<body style="font-family:system-ui;max-width:420px;margin:60px auto;padding:0 16px"><h2>Eventana: save a key</h2>
<form method="post" action="/setup/secret"><input type="hidden" name="t" value="${t}">
<input type="password" name="v" autocomplete="off" placeholder="Paste here" style="width:100%;padding:10px;font-size:16px" required>
<button style="margin-top:12px;padding:10px 18px;font-size:16px">Save</button></form></body>`);
  });
  app.post('/setup/secret', async (request, reply) => {
    const b = (request.body ?? {}) as Record<string, unknown>;
    let t = String(b.t ?? ''), v = String(b.v ?? '');
    if (typeof request.body === 'string') { const p = new URLSearchParams(request.body); t = p.get('t') ?? ''; v = p.get('v') ?? ''; }
    if (!t || v.trim().length < 4) return reply.code(400).type('text/html').send('<p>Missing value.</p>');
    const { useSetupToken } = await import('../domain/appSecrets.js');
    const name = await useSetupToken(t, v);
    // Owner, 11 Dec: the Instagram login code lives about an hour: exchange it the moment the app secret / id is saved.
    if (name === 'instagram_app_secret' || name === 'instagram_app_id') {
      void import('../domain/instagramAuth.js').then(async (m) => { const c = await m.latestUnusedCode(60); if (c) { const r = await m.exchangeInstagramCode(c); request.log.info({ ok: r.ok, error: r.error }, '[instagram] exchange after setup'); } })
        .catch((e) => request.log.error({ err: e }, '[instagram] exchange after setup failed'));
    }
    return reply.type('text/html').send(name ? '<p style="font-family:system-ui;margin:60px auto;max-width:420px">✅ Saved. You can close this page.</p>' : '<p>This link has expired or was already used.</p>');
  });

  // Instagram login: exchange the latest stored code for the long-lived token ({force:true} retries a code already tried).
  app.post('/api/team/instagram/exchange', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/instagramAuth.js');
    const code = await m.latestUnusedCode(undefined, ((request.body ?? {}) as { force?: unknown }).force === true);
    if (!code) return reply.code(404).send({ ok: false, error: 'no unused Instagram login code stored: log in again with the Instagram login link' });
    return m.exchangeInstagramCode(code);
  });
  app.get('/api/team/instagram/status', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return (await import('../domain/instagramAuth.js')).instagramStatus();
  });

  // Dry-run test of Sheikha's customer replies (no message sent, nothing saved): {phone, text}.
  app.post('/api/team/test/customer', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; text?: unknown; sell?: unknown };
    const { think } = await import('../domain/sheikhaCustomer.js');
    let text = String(b.text ?? '').trim();
    // Owner, 7 Dec: with no text, use the customer's latest message; sell:true = covering for Marsha (may make an offer link).
    if (!text) {
      const last = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'in' AND COALESCE(body,'') <> '' ORDER BY created_at DESC LIMIT 1`, [String(b.phone ?? '').replace(/\D/g, '')]);
      text = String(last.rows[0]?.body ?? '');
    }
    const t0 = Date.now();
    const r = await think(String(b.phone ?? ''), text, { sell: b.sell === true });
    return { text, ...r, ms: Date.now() - t0 };
  });

  // Build Sheikha's playbook from 6 months of chats (background) and read it / its progress.
  app.post('/api/team/playbook/build', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { buildPlaybook } = await import('../domain/playbook.js');
    void buildPlaybook();
    return { started: true };
  });
  // Audit 8 Dec: save a corrected playbook (old habits that contradicted the owner's rules removed).
  app.post('/api/team/playbook/save', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const text = String((request.body as { text?: unknown } | null)?.text ?? '').slice(0, 20000);
    if (text.trim().length < 500) return reply.code(400).send({ error: 'text required' });
    await pool.query(`INSERT INTO settings (key, value, updated_by) VALUES ('sheikha_playbook', $1::jsonb, 'ai-team')
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'ai-team'`, [JSON.stringify(text)]);
    return { ok: true, chars: text.length };
  });
  app.get('/api/team/playbook', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const r = await pool.query(`SELECT key, value FROM settings WHERE key IN ('sheikha_playbook','sheikha_playbook_status')`);
    return Object.fromEntries(r.rows.map((x: any) => [x.key, x.value]));
  });

  // Create a booking receipt exactly like Sheikha's create_receipt action (for the team to finish a missed booking).
  // Owner, 10 Dec: attach a saved WhatsApp photo (wa_media id) to a receipt, as Sheikha's attach_photo does.
  app.post('/api/team/receipt-attach', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { receipt?: unknown; mediaId?: unknown };
    const { attachPhotoAction } = await import('../integrations/waMedia.js');
    return attachPhotoAction({ receipt: b.receipt, photo: `P${String(b.mediaId ?? '').replace(/\D/g, '')}` }, '564500777');
  });

  // Owner, 10 Dec: hand a customer's chat to Sheikha ({phone, days}; days 0 hands it back to the team).
  app.post('/api/team/sheikha-owns', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; days?: unknown };
    const { setSheikhaOwns } = await import('../domain/sheikhaCustomer.js');
    return setSheikhaOwns(String(b.phone ?? ''), b.days === undefined ? 30 : Number(b.days));
  });

  // Owner, 10 Dec: the owner's instruction to Sheikha for one customer ({phone, note, waiveNewTheme}).
  app.post('/api/team/sheikha-note', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; note?: unknown; waiveNewTheme?: unknown };
    const { setOwnerNote } = await import('../domain/sheikhaCustomer.js');
    return setOwnerNote(String(b.phone ?? ''), String(b.note ?? ''), b.waiveNewTheme === true);
  });

  // Owner, 10 Dec («1200»): set one catalogue service price the owner approved ({service: id, priceAED}).
  // Owner, 11 Dec: optional "active": false takes a retired service off the website (true puts it back).
  app.post('/api/team/service-price', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { service?: unknown; priceAED?: unknown; active?: unknown };
    const aed = Number(b.priceAED);
    const active = typeof b.active === 'boolean' ? b.active : null;
    if (!String(b.service ?? '').trim() || !(aed > 0)) return reply.code(400).send({ error: 'service and priceAED required' });
    const r = await pool.query<{ id: string; old: number; old_active: boolean; active: boolean }>(`UPDATE services s SET price_fils = $2, active = COALESCE($3::boolean, s.active)
        FROM (SELECT id, price_fils AS old, active AS old_active FROM services WHERE id = $1) o
        WHERE s.id = o.id RETURNING s.id, o.old, o.old_active, s.active`, [String(b.service), Math.round(aed * 100), active]);
    if (r.rows[0]) { const { loadConfig } = await import('../domain/settings.js'); await loadConfig(pool, { fresh: true }).catch(() => {}); }
    return { ok: Boolean(r.rows[0]), service: r.rows[0]?.id, oldAED: r.rows[0] ? Number(r.rows[0].old) / 100 : null, newAED: aed,
      ...(r.rows[0] ? { oldActive: r.rows[0].old_active, active: r.rows[0].active } : {}) };
  });

  // Owner, 11 Dec: the Google reviews connect link (same as Ops «Reconnect Google»), so the owner can reconnect
  // without signing in to Ops, and we can see which Google Cloud project the OAuth client belongs to.
  app.get('/api/team/google/connect-url', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const gr = await import('../domain/googleReviews.js');
    if (!gr.googleConfigured()) return reply.code(409).send({ error: 'not_configured' });
    const url = gr.authorizeUrl(gr.makeState());
    const clientId = new URL(url).searchParams.get('client_id') ?? '';
    return { url, clientId, projectNumber: clientId.split('-')[0] ?? '' };
  });
  // Owner, 11 Dec: pick the Eventana Google listing on the connected account (reviews start flowing).
  app.post('/api/team/google/pick-location', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return (await import('../domain/googleReviews.js')).pickEventanaLocation();
  });

  app.post('/api/team/booking/create', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { createBookingReceipt } = await import('../domain/sheikha.js');
    return createBookingReceipt(request.body ?? {});
  });

  app.get('/api/team/tomorrow', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { tomorrowBrief, designsBrief } = await import('../domain/sheikha.js');
    return { tomorrow: await tomorrowBrief(), designs: await designsBrief() };
  });

  // The team fixes a booking's details (same as Sheikha's update_booking action).
  // Owner, 7 Dec (booking review): add to the team note, save the customer's second number, rename a receipt line.
  // Owner, 12 Dec: internal notes printed on a customer's receipt (email/PDF) move to the
  // event's team note, and the receipt's customer-facing message is cleared.
  app.post('/api/team/receipt/clean-message', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const num = String(((request.body ?? {}) as { number?: unknown }).number ?? '').replace(/\D/g, '');
    if (!num) return reply.code(400).send({ error: 'number required' });
    const r = await pool.query<{ id: number; message: string | null; event_id: string | null }>(`SELECT id, message, event_id FROM finance_receipts WHERE number = $1 ORDER BY id DESC LIMIT 1`, [num]);
    const row = r.rows[0];
    if (!row) return reply.code(404).send({ error: 'receipt not found' });
    const old = String(row.message ?? '').trim();
    if (!old) return { ok: true, number: num, cleared: false };
    let movedTo: string | null = null;
    if (row.event_id) {
      await (await import('../domain/teamNote.js')).mergeTeamNote(row.event_id, old.slice(0, 300));
      movedTo = row.event_id;
    }
    await pool.query(`UPDATE finance_receipts SET message = NULL WHERE id = $1`, [row.id]);
    return { ok: true, number: num, cleared: true, movedToEvent: movedTo, old };
  });
  app.post('/api/team/booking/fix', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { eventId?: unknown; teamNote?: unknown; replaceTeamNote?: unknown; backupPhone?: unknown; renameItem?: { from?: unknown; to?: unknown } };
    const eventId = String(b.eventId ?? '').trim();
    const ev = await pool.query<{ customer_id: string; team_note: string | null }>(`SELECT customer_id, team_note FROM events WHERE id = $1`, [eventId]);
    if (!ev.rows[0]) return reply.code(404).send({ error: 'event not found' });
    const done: string[] = [];
    // Owner, 11 Dec: replaceTeamNote sets the whole note (a clean rewrite), instead of merging.
    if (typeof b.replaceTeamNote === 'string' && b.replaceTeamNote.trim()) {
      await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1`, [eventId, b.replaceTeamNote.trim().slice(0, 400)]);
      done.push('team note replaced');
    }
    const note = String(b.teamNote ?? '').trim().slice(0, 300);
    if (note && !String(ev.rows[0].team_note ?? '').toLowerCase().includes(note.toLowerCase())) {
      await (await import('../domain/teamNote.js')).mergeTeamNote(eventId, note);
      done.push('team note');
    }
    const bp = String(b.backupPhone ?? '').replace(/[^\d+]/g, '');
    if (bp.replace(/\D/g, '').length >= 9) {
      await pool.query(`UPDATE customers SET backup_phone = $2 WHERE id = $1`, [ev.rows[0].customer_id, bp]);
      done.push('second number');
    }
    const from = String(b.renameItem?.from ?? '').trim(), to = String(b.renameItem?.to ?? '').trim().slice(0, 120);
    if (from && to) {
      const r = await pool.query(`UPDATE finance_receipts SET line_items = (SELECT jsonb_agg(CASE WHEN li->>'name' = $2 THEN jsonb_set(li, '{name}', to_jsonb($3::text)) ELSE li END) FROM jsonb_array_elements(line_items) li)
          WHERE event_id = $1 AND line_items @> jsonb_build_array(jsonb_build_object('name', $2::text))`, [eventId, from, to]);
      if (r.rowCount) done.push(`receipt item ${from} → ${to}`);
    }
    const after = await pool.query(`SELECT e.team_note, c.backup_phone FROM events e JOIN customers c ON c.id = e.customer_id WHERE e.id = $1`, [eventId]);
    return { ok: true, done, now: after.rows[0] };
  });

  // Owner, 9 Dec («لازم شيخة تروح تسويه في السيستم… ينقص من الريسيت، ويوصل لها إيميل، وتحط الريزن»): record a refund
  // the owner already paid by hand (Ziina / bank). Same path as Ops' Refund button: the refund row, the receipt's
  // «Refunded» line, the money report and the customer's email. Never touches the payment provider.
  app.post('/api/team/refund-record', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { orderId?: unknown; amountFils?: unknown; reasonCategory?: unknown; itemLabel?: unknown; reason?: unknown };
    const amountFils = Math.round(Number(b.amountFils));
    const cat = String(b.reasonCategory ?? 'other');
    if (!b.orderId || !(amountFils > 0) || !['customer_cancellation', 'quality_issue', 'missing_item', 'other'].includes(cat)) return reply.code(400).send({ error: 'orderId, amountFils > 0 and a valid reasonCategory required' });
    const label = ({ customer_cancellation: 'Customer requested cancellation', quality_issue: 'Quality issue', missing_item: 'Missing item or service', other: 'Other' } as Record<string, string>)[cat];
    const itemLabel = b.itemLabel ? String(b.itemLabel).slice(0, 200) : null;
    const reasonText = [itemLabel ? `${label} — ${itemLabel}` : label, b.reason ? String(b.reason).slice(0, 300) : ''].filter(Boolean).join(' — ');
    const { refundOrderMoney } = await import('../domain/refund.js');
    const r = await refundOrderMoney({ orderId: String(b.orderId), amountFils, reason: reasonText, reasonCategory: cat as any, cancelEvent: false, itemLabel,
      cancellationChargeFils: null, createdBy: 'Sheem (via the team API)', recordOnly: true } as any);
    return r;
  });

  // Owner, 9 Dec («بدفع للدرايفر عبد المجيد، كم التوتال مع التفاصيل»): the part-timer & driver pay report (read-only).
  app.get('/api/team/staff-pay', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { month, before } = (request.query ?? {}) as { month?: string; before?: string };
    const m = await import('../domain/staffPayReport.js');
    return {
      report: await m.buildStaffPayReport(month && /^\d{4}-\d{2}-\d{2}$/.test(month) ? month : undefined),
      outstanding: await m.buildOutstandingStaffPay(before && /^\d{4}-\d{2}$/.test(before) ? `${before}-01` : undefined),
    };
  });

  // Owner, 9 Dec («حولت له 4950»): record a part-timer / driver payment (no automatic WhatsApp unless notify).
  app.post('/api/team/staff-pay/mark', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { kind?: unknown; name?: unknown; amountAED?: unknown; month?: unknown; notify?: unknown };
    const kind = b.kind === 'part_timer' ? 'part_timer' : b.kind === 'driver' ? 'driver' : null;
    const amountFils = Math.round(Number(b.amountAED) * 100);
    if (!kind || !b.name || !(amountFils > 0)) return reply.code(400).send({ error: 'kind, name and amountAED required' });
    const { markStaffPaid } = await import('../domain/staffPayReport.js');
    return markStaffPaid({ kind, name: String(b.name), amountFils, month: b.month ? String(b.month) : undefined, actor: 'Sheem', notify: b.notify === true });
  });

  app.post('/api/team/booking/update', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { updateBooking } = await import('../domain/sheikha.js');
    return updateBooking(request.body ?? {});
  });

  /**
   * GET /api/team/site-funnel?days=30 — anonymous website analytics: visitors,
   * sessions, time on site, top/exit pages, booking-step funnel, devices,
   * referrers, and the prices visitors were quoted. No personal data. SELECTs only.
   */
  app.get('/api/team/site-funnel', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { siteFunnelReport } = await import('../domain/siteAnalytics.js');
    return siteFunnelReport((request.query as { days?: string })?.days ?? 30);
  });

  // Latest team rules (raw/RULES.md): the team pushes every change here so Sheikha and
  // Shamma never work from old information (owner, 28 Nov).
  app.get('/api/team/rules', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const r = await pool.query(`SELECT text, updated_at FROM ai_team_rules WHERE id = 1`);
    return r.rows[0] ?? { text: '', updated_at: null };
  });
  // The team registers a question for the owner; it shows under «❓ نحتاج منج» until she answers.
  app.post('/api/team/owner-asks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { question?: unknown; answerId?: unknown; answer?: unknown };
    const m = await import('../domain/ownerUpdate.js');
    if (b.answerId) return { ok: await m.answerOwnerAsk(Number(b.answerId), String(b.answer ?? '')) };
    if (!b.question) return reply.code(400).send({ error: 'question required' });
    await m.addOwnerAsk(String(b.question), 'team');
    return { ok: true, open: await m.openOwnerAsks() };
  });
  // GET /api/team/owner-asks?open=1 — read-only: the questions still waiting for the owner (open=1), or the
  // last 7 days with her answers. The team's scheduled sessions read them here (night review 9 Dec, GM-36).
  app.get('/api/team/owner-asks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const open = ['1', 'true', 'yes'].includes(String((request.query as { open?: string })?.open ?? '').toLowerCase());
    const { listOwnerAsks } = await import('../domain/ownerUpdate.js');
    const asks = await listOwnerAsks(open);
    return { open, count: asks.length, asks };
  });
  // Test mode (owner, 29 Nov: «تعبت من الغباء في الرد»): run Shamma or Sheikha on a message
  // exactly as if it came in, but send nothing, do nothing, save nothing. Returns the answer + actions.
  app.post('/api/team/test/assistant', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { who?: unknown; text?: unknown; history?: unknown; prompt?: unknown };
    const text = String(b.text ?? '').trim().slice(0, 3000);
    if (!text) return reply.code(400).send({ error: 'text required' });
    // Owner, 7 Dec: replay a real past chat (history) and try new instructions (prompt) before they go live.
    const history = Array.isArray(b.history) ? (b.history as any[]).slice(-30).map((m) => ({ who: String(m?.who ?? ''), text: String(m?.text ?? '').slice(0, 3000), at: m?.at ? String(m.at) : undefined })) : undefined;
    const dry = { reply: '', team: '', actions: [] as unknown[], history, prompt: typeof b.prompt === 'string' && b.prompt.length > 200 ? b.prompt : undefined };
    const t0 = Date.now();
    const msg = { phone: '', name: null, messageId: `test-${Date.now()}`, text, timestamp: new Date(), ctwaClid: null, sourceAdId: null, sourceHeadline: null, media: null };
    if (b.who === 'sheikha') {
      const { sheikhaReply, COMPANY } = await import('../domain/sheikha.js') as any;
      await sheikhaReply({ ...msg, phone: COMPANY }, null, dry);
    } else {
      const { ownerInbound, OWNER_PHONE } = await import('../domain/owner.js') as any;
      await ownerInbound({ ...msg, phone: OWNER_PHONE }, null, dry);
    }
    return { ...dry, ms: Date.now() - t0 };
  });
  // Voice check: is speech-to-text set up, and does it work on the latest real voice note?
  // Owner, 29 Nov: a WhatsApp-approved offer message on 0777. POST creates it; GET shows approval.
  // Owner-dictated salaries (30 Nov): recorded as expenses; existing months are kept.
  app.post('/api/team/salaries', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { lines?: unknown };
    if (!Array.isArray(b.lines)) return reply.code(400).send({ error: 'lines required' });
    const { recordSalaries } = await import('../domain/salaries.js');
    return recordSalaries(b.lines as any[], 'owner-dictated');
  });
  // Office files for fresh-session jobs (30 Nov): save (write or append) and read by path.
  app.post('/api/team/files', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { path?: unknown; content?: unknown; append?: unknown; by?: unknown };
    const path = String(b.path ?? '').trim().replace(/^\/+/, '');
    if (!/^[\w\-./ ]{3,200}$/.test(path) || path.includes('..')) return reply.code(400).send({ error: 'bad path' });
    const content = String(b.content ?? '').slice(0, 200_000), by = String(b.by ?? '').slice(0, 40) || null;
    const r = b.append === true
      ? await pool.query<{ n: number }>(`INSERT INTO ai_office_files (path, content, updated_by) VALUES ($1, $2, $3)
           ON CONFLICT (path) DO UPDATE SET content = ai_office_files.content || E'\n' || EXCLUDED.content, updated_by = EXCLUDED.updated_by, updated_at = now()
           RETURNING length(content)::int AS n`, [path, content, by])
      : await pool.query<{ n: number }>(`INSERT INTO ai_office_files (path, content, updated_by) VALUES ($1, $2, $3)
           ON CONFLICT (path) DO UPDATE SET content = EXCLUDED.content, updated_by = EXCLUDED.updated_by, updated_at = now()
           RETURNING length(content)::int AS n`, [path, content, by]);
    return { ok: true, path, chars: r.rows[0]?.n ?? 0 };
  });
  app.get('/api/team/files', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { path?: string; prefix?: string };
    if (q.path) {
      const r = await pool.query(`SELECT path, content, updated_by, updated_at FROM ai_office_files WHERE path = $1`, [q.path]);
      return r.rows[0] ?? reply.code(404).send({ error: 'not found' });
    }
    const r = await pool.query(`SELECT path, length(content)::int AS chars, updated_by, updated_at FROM ai_office_files
       WHERE path LIKE $1 || '%' ORDER BY updated_at DESC LIMIT 200`, [q.prefix ?? '']);
    return { files: r.rows };
  });
  // Recruitment («مريم», owner 30 Nov): dashboard, vacancies, candidates, contact log.
  const hrAuth = (request: any) => { const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']); return keyOk(Array.isArray(h) ? h[0] : h); };
  app.get('/api/team/hr', async (request, reply) => {
    if (!hrAuth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { candidate?: string };
    const m = await import('../domain/recruitment.js');
    if (q.candidate) return (await m.candidateFile(Number(q.candidate))) ?? reply.code(404).send({ error: 'not found' });
    return m.hrDashboard();
  });
  for (const [path, fn] of [['vacancy', 'saveVacancy'], ['candidate', 'saveCandidate'], ['event', 'addHrEvent']] as const) {
    app.post(`/api/team/hr/${path}`, async (request, reply) => {
      if (!hrAuth(request)) return reply.code(401).send({ error: 'unauthorized' });
      const m = await import('../domain/recruitment.js');
      try { return { ok: true, row: await (m as any)[fn]((request.body ?? {}) as Record<string, unknown>) }; }
      catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
    });
  }
  // Office TV board (owner, 30 Nov): a private link (token) the office screen opens once.
  app.post('/api/team/board-link', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const t = await (await import('../domain/officeBoard.js')).boardToken(true);
    return { path: `/board/${t}`, short: `/tv/${(await import('../domain/officeBoard.js')).boardShortCode(t ?? '')}` };
  });
  // Short link for typing with the TV remote: eventanauae.com/tv/<4 digits> lands here, then the real board.
  // Marsha's KPIs for the AI team (Rashid's reviews, Shamma's meeting). Office key only.
  app.get('/api/team/marsha-kpis', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    return (await import('../domain/marshaKpi.js')).marshaKpis();
  });
  // Where the team drives from (office TV drive times). Owner-given; office key only.
  // Owner, 2 Dec: label every 0777 contact (customer / part-timer / supplier / driver / other) after reading
  // the chats, so Marsha's numbers count customers only. Numbers stay in the database, not in the code.
  app.post('/api/team/contact-kinds', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const items = (((request.body ?? {}) as { items?: { phone9?: string; kind?: string }[] }).items ?? []).slice(0, 2000);
    // customer_no_kpi: a real customer the owner asked to leave out of Marsha's numbers (2 Dec).
    // customer_no_offer: a real customer who never gets an automatic offer (owner, 8 Dec: Rawdha and Sara, Emirates NBD).
    const KINDS = new Set(['customer', 'customer_no_kpi', 'customer_no_offer', 'part_timer', 'supplier', 'driver', 'staff', 'other']);
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    let n = 0;
    for (const it of items) {
      const p9 = String(it.phone9 ?? '').replace(/\D/g, '').slice(-9);
      const k = String(it.kind ?? '');
      if (p9.length !== 9 || !KINDS.has(k)) continue;
      await pool.query(`INSERT INTO ai_contact_kind (phone9, kind) VALUES ($1,$2) ON CONFLICT (phone9) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`, [p9, k]);
      n++;
    }
    const { clearKpiCache } = await import('../domain/marshaKpi.js');
    clearKpiCache();
    return { ok: true, saved: n };
  });
  // Rebuild (3 Dec): event readiness (green/amber/red from Ops data) and the assistants' action log (evidence).
  // Owner, 4 Dec: expense vendor rules (pattern → vendor + category), applied to old expenses at once.
  app.post('/api/team/vendor-rules', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { pattern?: string; vendor?: string; category?: string };
    if (!b.pattern || !b.vendor || !b.category) return reply.code(400).send({ error: 'pattern, vendor, category required' });
    return { ok: true, ...(await (await import('../domain/bankInbox.js')).addVendorRule(String(b.pattern), String(b.vendor), String(b.category))) };
  });
  // Owner, 5 Dec: the one-day kids-package offer (create template → check approval → send).
  app.post('/api/team/today-offer', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/todayOffer.js');
    const b = (request.body ?? {}) as { action?: string; limit?: number };
    if (b.action === 'create') return { created: await m.createTodayOfferTemplates() };
    if (b.action === 'past_audience') { const a = await m.pastCustomersAudience(); return { count: a.length, ar: a.filter((x) => x.lang === 'ar').length, en: a.filter((x) => x.lang === 'en').length }; }
    if (b.action === 'send_past') return await m.sendTodayOffer(Math.min(2000, Number(b.limit) || 1000), 'past');
    if (b.action === 'create_followup') return { created: await m.createTodayOfferTemplates(m.FOLLOWUP_OFFER_TEMPLATE, m.FOLLOWUP_OFFER_BODY) };
    if (b.action === 'followup_status') {
      const { listTemplates360 } = await import('../integrations/d360.js');
      return { templates: (await listTemplates360()).filter((t) => t.name === m.FOLLOWUP_OFFER_TEMPLATE).map((t) => `${t.language}:${t.status}`) };
    }
    if (b.action === 'audience') { const a = await m.todayOfferAudience(); return { count: a.length, ar: a.filter((x) => x.lang === 'ar').length, en: a.filter((x) => x.lang === 'en').length }; }
    if (b.action === 'send') {
      const st = await m.todayOfferApproved();
      if (!st.some((x) => /approved/i.test(x))) return reply.code(409).send({ error: 'not approved yet', templates: st });
      return await m.sendTodayOffer(Math.min(2000, Number(b.limit) || 1000));
    }
    return { templates: await m.todayOfferApproved(), stats: await m.todayOfferStats() };
  });
  app.get('/api/team/readiness', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const days = Math.min(60, Math.max(1, Number((request.query as { days?: string }).days ?? 14)));
    return { events: await (await import('../domain/readiness.js')).eventReadiness(days) };
  });
  app.get('/api/team/actions', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const r = await pool.query(`SELECT id, who, type, ok, left(result, 300) AS result, created_at FROM ai_action_log ORDER BY id DESC LIMIT 100`).catch(() => ({ rows: [] }));
    return { actions: r.rows };
  });
  app.post('/api/team/board-base', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const loc = String(((request.body ?? {}) as { location?: string }).location ?? '').trim();
    if (loc.length < 4) return reply.code(400).send({ error: 'location required' });
    const m = await import('../domain/boardEta.js');
    await m.setBoardBase(loc);
    return { ok: true, test: await m.driveEta('Dubai Mall, Dubai, UAE', false) };
  });
  app.get('/tv/:code', async (request, reply) => {
    const { code } = request.params as { code: string };
    const m = await import('../domain/officeBoard.js');
    const { clientIp } = await import('../util/clientIp.js');
    const ip = clientIp(request);
    if (!m.tvTryAllowed(ip)) return reply.code(429).header('retry-after', '600').send('Too many tries, wait 10 minutes');
    const t = await m.boardToken(false);
    if (!t || !/^\d{4}$/.test(code) || m.boardShortCode(t) !== code) { m.tvTryFailed(ip); return reply.code(404).send('Not found'); }
    return reply.header('cache-control', 'no-store').redirect(`/board/${t}`);
  });
  app.get('/board/:t', async (request, reply) => {
    const { t } = request.params as { t: string };
    if (!(await (await import('../domain/officeBoard.js')).boardTokenOk(t))) return reply.code(404).send('Not found');
    const { BOARD_HTML } = await import('../office/boardHtml.js');
    return reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex').type('text/html; charset=utf-8').send(BOARD_HTML);
  });
  app.get('/board/:t/data', async (request, reply) => {
    const { t } = request.params as { t: string };
    const m = await import('../domain/officeBoard.js');
    if (!(await m.boardTokenOk(t))) return reply.code(404).send({ error: 'not found' });
    const { BOARD_VERSION } = await import('../office/boardHtml.js');
    return reply.header('cache-control', 'no-store').send({ ...(await m.boardData()), v: BOARD_VERSION });
  });
  // Schedule a customer message / Marsha's photos from 0777 for a set time (what Marsha asked Sheikha).
  // Owner, 9 Dec: a queued customer message the owner doesn't want can be cancelled before it goes.
  app.post('/api/team/customer-queue/cancel', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const id = Number((request.body as { id?: unknown } | undefined)?.id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'id required' });
    const r = await pool.query(`UPDATE ai_customer_queue SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`, [id]);
    return { ok: (r.rowCount ?? 0) > 0 };
  });
  // Owner, 10 Dec: delete a receipt (and quietly cancel its own party), the same as Sheikha's delete_receipt.
  app.post('/api/team/receipt-delete', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { receipt?: unknown; reason?: unknown };
    const line = await (await import('../domain/receiptDelete.js')).deleteReceiptByNumber(b.receipt, String(b.reason ?? 'Deleted (team)'));
    return { ok: line.startsWith('🗑️'), result: line };
  });
  // Owner, 10 Dec: the same invoice actions Sheikha has (invoice_paid, invoice_unpaid, update_invoice, delete_invoice, create_invoice).
  app.post('/api/team/invoice-action', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const line = await (await import('../domain/sheikhaInvoices.js')).invoiceAction(request.body ?? {});
    return { ok: line.startsWith('✅') || line.startsWith('🗑️'), result: line };
  });
  // Owner, 10 Dec: a refund waiting for money in Ziina; Marsha is reminded when a customer pays through Ziina.
  app.post('/api/team/ziina-refund-pending', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { orderId?: string; receipt?: string; name?: string; amountAED?: number };
    if (!b.orderId || !b.name || !(Number(b.amountAED) > 0)) return reply.code(400).send({ error: 'orderId, name, amountAED required' });
    const list = await (await import('../domain/ziinaRefundReminder.js')).addPendingZiinaRefund({ orderId: String(b.orderId), receipt: String(b.receipt ?? ''), name: String(b.name), amountAED: Number(b.amountAED) });
    return { ok: true, pending: list };
  });
  // Owner, 9 Dec («رد عليها الحين»): send queued rows right now, even at night.
  app.post('/api/team/customer-queue/send-now', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const raw = (request.body as { ids?: unknown } | undefined)?.ids;
    const ids = (Array.isArray(raw) ? raw : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).map(String);
    if (!ids.length) return reply.code(400).send({ error: 'ids required' });
    await (await import('../domain/customerQueue.js')).sendQueueNow(ids);
    const r = await pool.query(`SELECT id, status, last_error FROM ai_customer_queue WHERE id = ANY($1::bigint[]) ORDER BY id`, [ids]);
    return { ok: true, rows: r.rows };
  });
  app.post('/api/team/customer-queue', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: string; name?: string; text?: string; photos?: unknown; at?: string; followUp?: { lang?: string; name?: string; message?: string } };
    const at = b.at ? new Date(b.at) : new Date();
    if (!b.phone || Number.isNaN(at.getTime())) return reply.code(400).send({ error: 'phone and a valid at required' });
    // Owner, 9 Dec (Imox, a supplier, got the package cards from the morning queue): never a supplier or a team number.
    const sup = await pool.query(`SELECT 1 FROM ai_suppliers WHERE right(phone,9) = right($1,9) LIMIT 1`, [String(b.phone).replace(/\D/g, '')]).catch(() => ({ rowCount: 0 }));
    const { isInternal } = await import('../domain/sheikhaCustomer.js');
    // A message for a driver / part-timer the owner asked for passes with staff:true (never a supplier).
    if (sup.rowCount || (!(b as { staff?: unknown }).staff && await isInternal(String(b.phone)).catch(() => false))) return reply.code(409).send({ error: 'not a customer (supplier or team number)' });
    const q = await import('../domain/customerQueue.js');
    // Owner, 7 Dec: a follow-up past the 24-hour window goes as the approved eventana_follow_up template.
    if (b.followUp?.message !== undefined) {
      const lang = b.followUp.lang === 'ar' ? 'ar' : 'en';
      const message = String(b.followUp.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 900);
      if (!message) return reply.code(400).send({ error: 'empty follow-up message' });
      // Review 12 Dec: the owner's own words go as she dictated them; only the age / kids-count question is taken out.
      const { customerSafeText } = await import('../domain/sheikhaCustomer.js');
      const safe = customerSafeText(message);
      if (!safe) return reply.code(409).send({ error: 'filtered_empty', detail: "the message was only a question about the child's age or the kids count (owner rule)" });
      try { await q.queueCustomer(String(b.phone), String(b.name ?? ''), JSON.stringify({ kind: 'follow_up', lang, name: String(b.followUp.name ?? '').slice(0, 60), message: safe }), at, true); }
      catch (e) { return reply.code(409).send({ error: (e as Error).message }); }
      return { ok: true, at: at.toISOString(), template: 'eventana_follow_up' };
    }
    const payload = Array.isArray(b.photos) ? JSON.stringify({ photos: b.photos.map(String).slice(0, 10), text: String(b.text ?? '') }) : String(b.text ?? '');
    if (!payload) return reply.code(400).send({ error: 'text or photos required' });
    // Owner, 8 Dec: a weekday that doesn't match her booking in the system never goes out.
    const wrongDay = await (await import('../domain/weekdayGuard.js')).weekdayMismatch(String(b.phone), String(b.text ?? ''));
    if (wrongDay && !(request.query as { confirmDay?: string })?.confirmDay) return reply.code(409).send({ error: 'weekday_mismatch', detail: wrongDay });
    // Review 12 Dec (findings 3, 11): queueCustomer refuses the owner's / 0777's own number and takes out an age or
    // kids-count question (the owner's dictated words are otherwise sent as they are).
    try { await q.queueCustomer(String(b.phone), String(b.name ?? ''), payload, at); }
    catch (e) { return reply.code(409).send({ error: (e as Error).message, detail: (e as Error).message === 'filtered_empty' ? "the message was only a question about the child's age or the kids count (owner rule)" : 'never the owner, 0777 or the system number' }); }
    return { ok: true, at: at.toISOString() };
  });
  app.post('/api/team/offer-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { createOfferTemplates, deleteTemplate360, OLD_OFFER_TEMPLATE, OFFER_TEMPLATE } = await import('../integrations/d360.js');
    // Re-submitting replaces the current wording (a pending template can't be edited).
    const current = (await (await import('../integrations/d360.js')).listTemplates360()).filter((t) => t.name === OFFER_TEMPLATE);
    if (current.length) return { already: current }; // Meta blocks re-using a deleted name for weeks: never delete it here
    const removedOld = [await deleteTemplate360(OLD_OFFER_TEMPLATE), await deleteTemplate360('eventana_followup_offer'), await deleteTemplate360('eventana_offer_3000')];
    return { removedOld, results: await createOfferTemplates() };
  });
  app.get('/api/team/offer-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { listTemplates360, OFFER_TEMPLATE } = await import('../integrations/d360.js');
    const { followupCandidates } = await import('../domain/followupOffer.js');
    const next = await followupCandidates().catch(() => []);
    return { templates: (await listTemplates360()).filter((t) => t.name === OFFER_TEMPLATE), nextFollowups: next.length };
  });
  // Owner, 29 Nov: the one-time offer to everyone who messaged and didn't book.
  app.post('/api/team/offer-blast/prepare', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/offerBlast.js');
    // Reading ~600 chats takes minutes: run it in the background, check GET for progress.
    void m.prepareOfferBlast().then((r) => console.log('[offer-blast] prepared', r)).catch((e) => console.error('[offer-blast] prepare failed', e));
    return { started: true, status: await m.offerBlastStatus() };
  });
  app.post('/api/team/offer-blast/pause', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/offerBlast.js');
    await m.setOfferPaused((request.body as { paused?: unknown } | null)?.paused !== false);
    return { paused: await m.offerPaused() };
  });
  app.get('/api/team/offer-blast', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/offerBlast.js');
    const sample = await pool.query(`SELECT right(phone,4) last4, lang, status, reason FROM ai_offer_blast ORDER BY random() LIMIT 30`);
    return { status: await m.offerBlastStatus(), sample: sample.rows };
  });
  // Preview of Shamma's 09:00 good-morning (sends nothing).
  app.get('/api/team/shamma-morning', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return { text: await (await import('../domain/shammaMorning.js')).shammaMorningText() };
  });
  // Owner, 7 Dec: Gulf voices (Microsoft) for the drama reels. Office key only; Arabic voices only.
  app.post('/api/team/tts', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const ssml = String((request.body as { ssml?: unknown } | null)?.ssml ?? '');
    if (!ssml || ssml.length > 8000) return reply.code(400).send({ error: 'ssml required (max 8000 chars)' });
    const voices = [...ssml.matchAll(/<voice[^>]*name=["']([^"']+)["']/g)].map((m) => m[1]!);
    if (!voices.length || voices.some((v) => !/^ar-[A-Z]{2}-[A-Za-z]+Neural$/.test(v))) return reply.code(400).send({ error: 'Arabic neural voices only' });
    const { synthesize } = await import('../integrations/stt.js');
    const audio = await synthesize(ssml);
    if (!audio) return reply.code(502).send({ error: 'speech service failed' });
    return reply.header('content-type', 'audio/mpeg').send(audio);
  });
  // Owner, 7 Dec: create the approved "booking question" message on 0777 (Meta reviews it).
  app.post('/api/team/d360/booking-question-template', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const d = await import('../integrations/d360.js');
    const status = (await d.listTemplates360()).filter((t) => t.name === d.BOOKING_Q_TEMPLATE);
    if (status.length) return { exists: true, status };
    return { created: await d.createBookingQuestionTemplates() };
  });
  // Owner, 7 Dec («مارشا اجازه»): record Marsha's approved leave for given dates, so Sheikha sends
  // customer questions to the owner digest instead of Marsha on those days. Office key only.
  app.post('/api/team/marsha-leave', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { start?: unknown; end?: unknown; reason?: unknown; cancel?: unknown };
    const start = String(b.start ?? ''), end = String(b.end ?? b.start ?? '');
    // Owner, 7 Dec: undo a leave day saved by mistake ({start, cancel:true}).
    if (b.cancel === true && /^\d{4}-\d{2}-\d{2}$/.test(start)) return { ok: true, ...(await (await import('../domain/staffDays.js')).cancelMarshaLeave(start)) };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return reply.code(400).send({ error: 'start/end YYYY-MM-DD' });
    const m = await pool.query<{ id: string }>(`SELECT id FROM team_members WHERE active AND lower(split_part(name,' ',1)) = 'marsha' LIMIT 1`);
    if (!m.rows[0]) return reply.code(404).send({ error: 'marsha not found' });
    const dup = await pool.query(`SELECT 1 FROM staff_days_off WHERE member_id = $1 AND status = 'approved' AND start_date = $2 AND end_date = $3`, [m.rows[0].id, start, end]);
    if (!dup.rowCount) await pool.query(`INSERT INTO staff_days_off (member_id, start_date, end_date, reason, status) VALUES ($1,$2,$3,$4,'approved')`,
      [m.rows[0].id, start, end, String(b.reason ?? 'Leave (owner)').slice(0, 200)]);
    const { marshaOff } = await import('../domain/staffDays.js');
    return { ok: true, offToday: (await marshaOff()).off };
  });
  // Owner, 7 Dec: submit the website-lead re-contact templates for Meta review (sends nothing to anyone).
  app.post('/api/team/d360/web-lead-templates', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const d = await import('../integrations/d360.js');
    return { created: await d.createWebLeadTemplates() };
  });
  app.get('/api/team/d360/templates', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return { templates: await (await import('../integrations/d360.js')).listTemplates360() };
  });
  app.post('/api/team/stt/test', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { sttReady, transcribe, sttStatus } = await import('../integrations/stt.js');
    if (!(await sttReady())) return { ready: false, ...(await sttStatus()) };
    const m = await pool.query<{ wa_message_id: string; media_id: string; line: string }>(
      `SELECT wa_message_id, media_id, line FROM wa_media WHERE kind = 'audio' ORDER BY created_at DESC LIMIT 1`).catch(() => ({ rows: [] as any[] }));
    if (!m.rows[0]) return { ready: true, note: 'no voice note saved yet' };
    const { fetchMedia } = await import('../integrations/waMedia.js');
    const a = await fetchMedia(m.rows[0].media_id, m.rows[0].line === '0777' ? '0777' : 'meta');
    if (!a) return { ready: true, ok: false, error: 'could not download the voice note' };
    const text = await transcribe(a.bytes, a.mime);
    if (text) await pool.query(`UPDATE wa_media SET transcript = $2 WHERE wa_message_id = $1`, [m.rows[0].wa_message_id, text]).catch(() => {});
    return { ready: true, ok: Boolean(text), chars: text?.length ?? 0, preview: text?.slice(0, 120) ?? null };
  });
  // Owner task 8: reserve equipment for upcoming parties that were booked by hand and have none.
  app.post('/api/team/reserve-backfill', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { backfillUpcomingReservations } = await import('../domain/manualReserve.js');
    return backfillUpcomingReservations();
  });
  // Preview Sheikha's 2-day party check (what Marsha would get at 12:00).
  app.get('/api/team/two-day-check', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { twoDayCheck } = await import('../domain/sheikha.js');
    return twoDayCheck();
  });
  // Transcribe recent voice notes that came in before speech-to-text was ready.
  app.post('/api/team/stt/backfill', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { sttReady, transcribe } = await import('../integrations/stt.js');
    if (!(await sttReady())) return { ready: false };
    const { fetchMedia } = await import('../integrations/waMedia.js');
    const rows = (await pool.query<{ wa_message_id: string; media_id: string; line: string }>(
      `SELECT wa_message_id, media_id, line FROM wa_media WHERE kind = 'audio' AND transcript IS NULL AND created_at > now() - interval '3 days' ORDER BY created_at`)).rows;
    let done = 0;
    for (const m of rows) {
      const a = await fetchMedia(m.media_id, m.line === '0777' ? '0777' : 'meta');
      const t = a ? await transcribe(a.bytes, a.mime) : null;
      if (!t) continue;
      await pool.query(`UPDATE wa_media SET transcript = $2 WHERE wa_message_id = $1`, [m.wa_message_id, t]);
      await pool.query(`UPDATE whatsapp_messages SET body = $2 WHERE wa_message_id = $1`, [m.wa_message_id, `🎤 Voice note: "${t}"`]);
      done++;
    }
    return { ready: true, found: rows.length, transcribed: done };
  });
  // Finish a request Marsha already gave Sheikha (runs Sheikha live on that request; she answers Marsha).
  app.post('/api/team/sheikha/finish', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const text = String(((request.body ?? {}) as { text?: unknown }).text ?? '').trim().slice(0, 1500);
    if (!text) return reply.code(400).send({ error: 'text required' });
    const { sheikhaReply, COMPANY } = await import('../domain/sheikha.js') as any;
    void sheikhaReply({ phone: COMPANY, name: null, messageId: `finish-${Date.now()}`, text: `(Your earlier request, now that you can do it yourself, please finish it and tell me it's done) ${text}`, timestamp: new Date(), ctwaClid: null, sourceAdId: null, sourceHeadline: null, media: null });
    return { ok: true, started: true };
  });
  // The ONE live instructions text for each assistant (owner, 29 Nov). GET → current text
  // (live copy, else the code's first version); POST {who, text} → replace it; effective at once.
  // Owner, 8 Dec («اسحب تابي بنفسك… واسحب تمارا… واسحب زينة»): read-only history of payments from the
  // providers we hold keys for, for the accountant's verified-sales report. No keys are returned.
  app.get('/api/team/provider-history', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { provider?: string; offset?: string; after?: string; from?: string };
    const prov = String(q.provider ?? '');
    const cfg = (config.providers as any)[prov];
    if (!cfg?.secretKey) return { provider: prov, error: 'no key for this provider', mode: cfg?.mode ?? null };
    const get = async (url: string, headers: Record<string, string>) => {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
      const text = await res.text();
      let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: res.status, json, text: json ? '' : text.slice(0, 300) };
    };
    if (prov === 'tabby') {
      const off = Number(q.offset ?? 0) || 0;
      const from = String(q.from ?? '2022-01-01T00:00:00Z');
      const r = await get(`${cfg.baseUrl}/v2/payments?limit=20&offset=${off}&created_at__gte=${encodeURIComponent(from)}`, { authorization: `Bearer ${cfg.secretKey}` });
      const list = (r.json?.payments ?? []).map((p: any) => ({ id: p.id, created_at: p.created_at, status: p.status, amount: p.amount, currency: p.currency,
        name: p.buyer?.name ?? null, phone: p.buyer?.phone ?? null, email: p.buyer?.email ?? null, reference: p.order?.reference_id ?? null,
        captured: (p.captures ?? []).reduce((t: number, c: any) => t + Number(c.amount ?? 0), 0), refunded: (p.refunds ?? []).reduce((t: number, c: any) => t + Number(c.amount ?? 0), 0) }));
      return { provider: prov, mode: cfg.mode, httpStatus: r.status, total: r.json?.pagination?.total_count ?? null, offset: off, count: list.length, payments: list, note: r.text || undefined };
    }
    if (prov === 'stripe') {
      const after = q.after ? `&starting_after=${encodeURIComponent(String(q.after))}` : '';
      const r = await get(`https://api.stripe.com/v1/charges?limit=100${after}`, { authorization: `Bearer ${cfg.secretKey}` });
      const list = (r.json?.data ?? []).map((c: any) => ({ id: c.id, created_at: new Date(Number(c.created) * 1000).toISOString(), status: c.status, paid: c.paid,
        amount: Number(c.amount ?? 0) / 100, currency: c.currency, name: c.billing_details?.name ?? null, email: c.billing_details?.email ?? c.receipt_email ?? null,
        refunded: Number(c.amount_refunded ?? 0) / 100, description: c.description ?? null }));
      return { provider: prov, mode: cfg.mode, httpStatus: r.status, hasMore: Boolean(r.json?.has_more), count: list.length, payments: list, note: r.text || undefined };
    }
    if (prov === 'tamara') {
      // Tamara has no list endpoint we know of; try the merchant orders search, report what came back.
      const r = await get(`${cfg.baseUrl}/merchants/orders?limit=50&offset=${Number(q.offset ?? 0) || 0}`, { authorization: `Bearer ${cfg.secretKey}` });
      return { provider: prov, mode: cfg.mode, httpStatus: r.status, sample: r.json ? JSON.stringify(r.json).slice(0, 4000) : r.text };
    }
    if (prov === 'ziina') {
      const r = await get(`${cfg.baseUrl}/payment_intent?limit=50`, { authorization: `Bearer ${cfg.secretKey}` });
      return { provider: prov, mode: cfg.mode, httpStatus: r.status, sample: r.json ? JSON.stringify(r.json).slice(0, 4000) : r.text };
    }
    return { error: 'provider must be tabby, stripe, tamara or ziina' };
  });

  app.get('/api/team/prompt', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const who = String((request.query as { who?: string }).who ?? '');
    if (who !== 'sheikha' && who !== 'shamma') return reply.code(400).send({ error: 'who = sheikha | shamma' });
    const sk = await import('../domain/sheikha.js');
    await sk.ensurePrompts();
    const r = await pool.query<{ text: string; updated_at: string; base_hash: string | null }>(`SELECT text, updated_at, base_hash FROM ai_prompts WHERE who = $1`, [who]);
    const base = who === 'sheikha' ? sk.SHEIKHA_BASE : (await import('../domain/owner.js')).SHAMMA_BASE;
    // Review 12 Dec: for Sheikha a live copy written on an older code version is not used (the code text is).
    const stale = who === 'sheikha' && Boolean(r.rows[0]) && r.rows[0]!.base_hash !== sk.promptHash(base);
    if (r.rows[0] && !stale) return { who, source: 'live', updatedAt: r.rows[0].updated_at, text: r.rows[0].text };
    return { who, source: 'code', text: base, ...(stale ? { staleLiveCopy: { updatedAt: r.rows[0]!.updated_at, note: 'older than the code prompt, not used' } } : {}) };
  });
  app.post('/api/team/prompt', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { who?: unknown; text?: unknown };
    const who = String(b.who ?? ''), text = String(b.text ?? '').trim();
    if ((who !== 'sheikha' && who !== 'shamma') || text.length < 200) return reply.code(400).send({ error: 'who + full text required' });
    const sk = await import('../domain/sheikha.js');
    await sk.ensurePrompts();
    // The live copy remembers which code version it was written on (Sheikha uses it only while that code is current).
    const base = who === 'sheikha' ? sk.SHEIKHA_BASE : (await import('../domain/owner.js')).SHAMMA_BASE;
    await pool.query(`INSERT INTO ai_prompts (who, text, base_hash) VALUES ($1,$2,$3) ON CONFLICT (who) DO UPDATE SET text = EXCLUDED.text, base_hash = EXCLUDED.base_hash, updated_at = now()`, [who, text.slice(0, 60000), sk.promptHash(base)]);
    return { ok: true, who, chars: text.length };
  });
  app.get('/api/team/waiting-customers', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return { waiting: await (await import('../domain/waitingCustomers.js')).waitingCustomers() };
  });
  // Owner task 10: link hand-made bookings of the last 90 days to their WhatsApp chat + ad (no Meta report).
  app.post('/api/team/attribution-backfill', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const ev = await pool.query<{ id: string }>(
      `SELECT e.id FROM events e JOIN orders o ON o.id = e.order_id WHERE o.source = 'converted' AND e.created_at > now() - interval '90 days'`);
    const { attributeManualBooking } = await import('../domain/manualAttribution.js');
    let linked = 0; const ads: string[] = [];
    for (const r of ev.rows) { const x = await attributeManualBooking(r.id, { reportToMeta: false }).catch(() => ({ linked: false, ad: null })); if (x.linked) linked++; if (x.ad) ads.push(r.id); }
    const booked = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM whatsapp_leads WHERE order_id IS NOT NULL`);
    return { events: ev.rows.length, linked, fromAds: ads.length, leadsBooked: booked.rows[0]?.n ?? 0 };
  });
  // Owner, 8 Dec: send the last 7 days' WhatsApp-ad bookings to Meta (each once).
  // Owner, 8 Dec: a report page for Sheem goes into Shamma's daily WhatsApp copy.
  // Owner, 8 Dec: every finished video goes to her WhatsApp for «موافقة». Upload straight to
  // Cloudinary with these signed params (the API body limit is 1 MB), then POST the url below.
  app.get('/api/team/video-upload-sign', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const { signUpload } = await import('../integrations/cloudinary.js');
    const s = signUpload('eventana/ad-videos');
    return s ? { ...s, uploadUrl: s.uploadUrl.replace('/auto/upload', '/video/upload') } : reply.code(503).send({ error: 'uploads not configured' });
  });
  app.post('/api/team/video-approval', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { title?: string; url?: string; caption?: string; by?: string };
    if (!b.title || !/^https:\/\//.test(String(b.url ?? ''))) return reply.code(400).send({ error: 'title and https url required' });
    const { submitVideo } = await import('../domain/videoApproval.js');
    return { ok: true, ...(await submitVideo({ title: String(b.title), url: String(b.url), caption: b.caption, by: b.by })) };
  });
  // Owner's answer given outside WhatsApp (e.g. in the office chat): record it so the video isn't sent again.
  app.post('/api/team/video-approval/:id/decide', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const id = Number((request.params as { id: string }).id);
    const b = (request.body ?? {}) as { approve?: boolean; notes?: string };
    if (!(id > 0) || typeof b.approve !== 'boolean') return reply.code(400).send({ error: 'id and approve (boolean) required' });
    const { decideVideo } = await import('../domain/videoApproval.js');
    const v = await decideVideo(id, b.approve, String(b.notes ?? ''));
    return v ? { ok: true, video: v } : reply.code(404).send({ error: 'no pending video with that id' });
  });
  app.get('/api/team/video-approvals', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const q = request.query as { status?: string };
    const { listVideos } = await import('../domain/videoApproval.js');
    return { videos: await listVideos(q.status && /^(pending|approved|changes)$/.test(q.status) ? q.status : undefined) };
  });
  // Owner, 9 Dec: payment-provider fees must be recorded every period, never forgotten (Khalifa).
  app.get('/api/team/payment-fees', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const { paymentFeeStatus } = await import('../domain/paymentFees.js');
    return { providers: await paymentFeeStatus() };
  });
  app.post('/api/team/payment-fees', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { provider?: string; period?: string; amountAed?: number; vatAed?: number; ref?: string; note?: string; spentOn?: string };
    const { recordPaymentFee } = await import('../domain/paymentFees.js');
    const r = await recordPaymentFee({ provider: String(b.provider ?? ''), period: String(b.period ?? ''), amountAed: Number(b.amountAed), vatAed: b.vatAed, ref: b.ref, note: b.note, spentOn: b.spentOn });
    return r.ok ? r : reply.code(400).send(r);
  });
  app.post('/api/team/report-link', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { title?: string; url?: string };
    if (!b.title || !/^https:\/\//.test(String(b.url ?? ''))) return reply.code(400).send({ error: 'title and https url required' });
    const { addReportLink } = await import('../domain/ownerTasks.js');
    await addReportLink(String(b.title), String(b.url));
    return { ok: true };
  });
  app.get('/api/team/report-links', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const { listReportLinks } = await import('../domain/ownerTasks.js');
    return { links: await listReportLinks(Number((request.query as { hours?: string }).hours ?? 24)) };
  });
  // Owner, 8 Dec: the daily report page is filled; Shamma's 6 PM WhatsApp sends its link.
  app.post('/api/team/daily-report-ready', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { date?: string; url?: string; asks?: number };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? '')) || !/^https:\/\//.test(String(b.url ?? ''))) return reply.code(400).send({ error: 'date YYYY-MM-DD and https url required' });
    await pool.query(`INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, 'daily-report') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [`daily_report_${b.date}`, JSON.stringify({ url: b.url, asks: Number(b.asks ?? 0) })]);
    return { ok: true };
  });
  app.post('/api/team/meta-purchase-backfill', async (request, reply) => {
    const h = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(h) ? h[0] : h)) return reply.code(401).send({ error: 'unauthorized' });
    const days = Number((request.body as { days?: number } | null)?.days ?? 7);
    const { backfillRecentPurchases } = await import('../domain/whatsappPurchase.js');
    return { results: await backfillRecentPurchases(days) };
  });
  app.get('/api/team/ads-weekly', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = await import('../domain/adsWeekly.js');
    return { ...(await m.adsWeekly(7)), text: await m.adsWeeklyText() };
  });
  app.get('/api/team/assistant-scorecard', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    return { text: await (await import('../domain/ownerUpdate.js')).assistantScorecard() };
  });
  // Sends the owner the credit-out WhatsApp marked «(تجربة)», and says how it went out.
  app.post('/api/team/test/credit-alert', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { noteApiFailure } = await import('../integrations/anthropic.js');
    return { result: await noteApiFailure(0, '', { test: true }) };
  });
  // Preview Shamma's update for the owner (same text she sends).
  app.get('/api/team/owner-update', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { ownerUpdate } = await import('../domain/ownerUpdate.js');
    return { text: await ownerUpdate() };
  });
  app.post('/api/team/rules', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const text = String((request.body as { text?: unknown } | null)?.text ?? '').slice(0, 60000);
    if (!text.trim()) return reply.code(400).send({ error: 'text required' });
    await pool.query(`INSERT INTO ai_team_rules (id, text, updated_at) VALUES (1, $1, now())
        ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, updated_at = now()`, [text]);
    return { ok: true, chars: text.length };
  });

  /**
   * Owner task protocol (owner, 28 Nov): every owner request is a tracked task with ONE
   * responsible employee; results and delays reach the owner from Shamma automatically.
   * GET  /api/team/tasks?open=1&assignee=…   POST /api/team/tasks {title, detail?, assignee?, dueHours?, source?}
   * POST /api/team/tasks/:id {status: in_progress|done|blocked|failed|cancelled, outcome?, issue?, assignee?, dueHours?}
   */
  app.get('/api/team/tasks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { open?: string; assignee?: string };
    const { listTasks } = await import('../domain/ownerTasks.js');
    return { tasks: await listTasks({ open: q.open === '1' || q.open === 'true', assignee: q.assignee || undefined }) };
  });
  app.post('/api/team/tasks', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { title?: unknown; detail?: unknown; assignee?: unknown; department?: unknown; dueHours?: unknown; source?: unknown };
    const title = String(b.title ?? '').trim();
    if (!title) return reply.code(400).send({ error: 'title required' });
    const { createTask } = await import('../domain/ownerTasks.js');
    try {
      const task = await createTask({ title, detail: b.detail == null ? null : String(b.detail), source: String(b.source ?? 'chat'),
        assignee: b.assignee == null ? undefined : String(b.assignee), department: b.department == null ? undefined : String(b.department),
        dueHours: b.dueHours == null ? undefined : Number(b.dueHours) });
      return { task };
    } catch (err) {
      // Audit 11 Dec: an assignee outside the roster is refused, not stored where nobody reads it.
      if (/unknown assignee/.test((err as Error).message)) return reply.code(400).send({ error: (err as Error).message });
      throw err;
    }
  });
  app.post('/api/team/tasks/:id', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const id = Number((request.params as { id?: string }).id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'bad id' });
    const b = (request.body ?? {}) as { status?: string; outcome?: string; issue?: string; assignee?: string; dueHours?: number };
    const { updateTask } = await import('../domain/ownerTasks.js');
    try {
      const r = await updateTask(id, { status: b.status as never, outcome: b.outcome, issue: b.issue, assignee: b.assignee,
        dueHours: b.dueHours == null ? undefined : Number(b.dueHours) });
      if (!r.task) return reply.code(404).send({ error: 'not found' });
      return r;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  /**
   * Execution records (recovery plan Phase 0): every scheduled AI-team job reports its runs.
   * POST /api/team/runs {job, scheduledFor?} → run;  POST /api/team/runs/:id {status, deliverables, evidence, error, blockers, qa, costUsd, model, inputTokens, outputTokens}
   * GET /api/team/runs?hours=48&job=…   GET /api/team/runs/health?days=7   POST /api/team/jobs/:key {enabled?, escalate?}
   */
  const auth = (request: import('fastify').FastifyRequest) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    return keyOk(Array.isArray(hdr) ? hdr[0] : hdr);
  };
  app.post('/api/team/runs', async (request, reply) => {
    if (!auth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { job?: string; scheduledFor?: string; source?: unknown };
    if (!b.job) return reply.code(400).send({ error: 'job required' });
    const { startRun, runSource } = await import('../domain/aiRuns.js');
    // Audit 30 Nov: the 17:22 office runner sends source "runner", but it was dropped, so its runs
    // looked like old-chat runs and the two could not be told apart in the run health.
    try { return { run: await startRun(String(b.job), b.scheduledFor ?? null, runSource(b.source)) }; }
    catch (err) { return reply.code(400).send({ error: (err as Error).message }); }
  });
  app.post('/api/team/runs/:id', async (request, reply) => {
    if (!auth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const id = Number((request.params as { id?: string }).id);
    if (!Number.isInteger(id) || id <= 0) return reply.code(400).send({ error: 'bad id' });
    const b = (request.body ?? {}) as Record<string, unknown>;
    const { finishRun } = await import('../domain/aiRuns.js');
    try {
      const run = await finishRun(id, { status: String(b.status ?? ''), deliverables: b.deliverables, evidence: b.evidence,
        error: b.error == null ? undefined : String(b.error), blockers: b.blockers == null ? undefined : String(b.blockers),
        qa: b.qa == null ? undefined : String(b.qa), costUsd: b.costUsd == null ? undefined : Number(b.costUsd),
        model: b.model == null ? undefined : String(b.model), inputTokens: b.inputTokens == null ? undefined : Number(b.inputTokens),
        outputTokens: b.outputTokens == null ? undefined : Number(b.outputTokens) });
      if (!run) return reply.code(404).send({ error: 'not found' });
      return { run };
    } catch (err) { return reply.code(400).send({ error: (err as Error).message }); }
  });
  app.get('/api/team/runs', async (request, reply) => {
    if (!auth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { hours?: string; job?: string };
    const { listRuns } = await import('../domain/aiRuns.js');
    return { runs: await listRuns({ hours: q.hours ? Number(q.hours) : undefined, job: q.job || undefined }) };
  });
  app.get('/api/team/runs/health', async (request, reply) => {
    if (!auth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const q = (request.query ?? {}) as { days?: string };
    const { jobHealth } = await import('../domain/aiRuns.js');
    return { jobs: await jobHealth(q.days ? Math.min(Math.max(Number(q.days), 1), 31) : 7) };
  });
  app.post('/api/team/jobs/:key', async (request, reply) => {
    if (!auth(request)) return reply.code(401).send({ error: 'unauthorized' });
    const key = String((request.params as { key?: string }).key ?? '');
    const b = (request.body ?? {}) as { enabled?: boolean; escalate?: boolean };
    const { ensureTables } = await import('../domain/aiRuns.js');
    await ensureTables();
    const r = await pool.query(`UPDATE ai_jobs SET enabled = COALESCE($2, enabled), escalate = COALESCE($3, escalate), updated_at = now()
        WHERE key = $1 RETURNING key, enabled, escalate`, [key, typeof b.enabled === 'boolean' ? b.enabled : null, typeof b.escalate === 'boolean' ? b.escalate : null]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'not found' });
    return { job: r.rows[0] };
  });

  // The owner's meeting digest (owner rule 29 Nov: meeting only, no WhatsApp).
  app.get('/api/team/owner-digest', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { ownerDigest } = await import('../domain/ownerTasks.js');
    return ownerDigest();
  });
  app.post('/api/team/owner-digest/presented', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { newsIds?: unknown; taskIds?: unknown };
    const ids = (x: unknown) => (Array.isArray(x) ? x.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
    const { markDigestPresented } = await import('../domain/ownerTasks.js');
    await markDigestPresented(ids(b.newsIds), ids(b.taskIds));
    return { ok: true };
  });

  // Shamma's daily meeting, built here; a scheduled cloud session copies it to the office floor.
  app.get('/api/team/meeting-today', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const { buildMeeting } = await import('../domain/meeting.js');
    return buildMeeting();
  });
  app.post('/api/team/meeting-replies', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const items = ((request.body ?? {}) as { items?: unknown }).items;
    const { takeMeetingReplies } = await import('../domain/meeting.js');
    return { created: await takeMeetingReplies(Array.isArray(items) ? items as any : []) };
  });

  app.post('/api/team/receipt/finish', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { number?: unknown; phone?: unknown; email?: unknown };
    const r = await pool.query<{ id: number }>(`SELECT id FROM finance_receipts WHERE number::text = $1 LIMIT 1`, [String(b.number ?? '')]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'receipt not found' });
    const { finishBooking } = await import('../domain/sheikha.js');
    return finishBooking(r.rows[0].id, { phone: String(b.phone ?? ''), email: String(b.email ?? '') });
  });

  // Owner, 10 Dec: send a catalogue PDF (e.g. the food kiosks) to a customer on 0777, inside her 24-hour window.
  app.post('/api/team/customer-doc', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { phone?: unknown; link?: unknown; filename?: unknown; caption?: unknown };
    const phone = String(b.phone ?? '').replace(/\D/g, ''), link = String(b.link ?? '');
    if (!phone || !/^https:\/\//.test(link)) return reply.code(400).send({ error: 'phone and https link required' });
    const d = await import('../integrations/d360.js');
    if (!(await d.inWindow24h(phone))) return reply.code(409).send({ error: 'no message from her in 24 hours' });
    const r = await d.sendDocument0777(phone, link, String(b.filename ?? 'Eventana.pdf'), String(b.caption ?? ''));
    if (r.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [phone, r.messageId ?? `doc-${Date.now()}`, `[document] ${String(b.filename ?? '')}`]).catch(() => {});
    return { ok: r.ok, error: r.ok ? undefined : r.error };
  });
  // Owner, 10 Dec («الصورة تتطرش دايركت، مب لينك»): a help picture (with its caption) straight to Marsha's WhatsApp.
  app.post('/api/team/marsha-image', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { link?: unknown; caption?: unknown };
    const link = String(b.link ?? ''), caption = String(b.caption ?? '').slice(0, 1000);
    if (!/^https:\/\//.test(link)) return reply.code(400).send({ error: 'https link required' });
    const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
    if (h < 10 || h >= 23) return reply.code(409).send({ error: 'staff messages only 10:00-23:00 Dubai' });
    const open24 = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = '564500777'
        AND created_at > now() - interval '23 hours' LIMIT 1`).catch(() => ({ rows: [] as unknown[] }));
    if (!open24.rows.length) return reply.code(409).send({ error: 'Marsha has not written in 24 hours: WhatsApp only allows the template, no picture' });
    const { sendWhatsAppImage } = await import('../integrations/whatsapp.js');
    const { COMPANY } = await import('../domain/sheikha.js');
    const r = await sendWhatsAppImage({ to: COMPANY, link, caption, fromStaff: true, allowCompanyPhone: true });
    if (r.ok) await pool.query(`INSERT INTO ai_team_notify_log (to_name, headline) VALUES ('Marsha', $1)`, [caption.split('\n')[0]!.slice(0, 60) || 'picture']).catch(() => {});
    return { ok: r.ok, error: r.ok ? undefined : r.error };
  });
  app.post('/api/team/notify', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const b = (request.body ?? {}) as { to?: unknown; headline?: unknown; details?: unknown; direct?: unknown };
    const to = String(b.to ?? '').trim(), headline = String(b.headline ?? '').trim().slice(0, 60);
    // A direct message the owner asked for may be a little longer (her list of decisions).
    const details = String(b.details ?? '').trim().slice(0, b.direct === true ? 1500 : 600);
    if (!to || !headline || !details) return reply.code(400).send({ error: 'to, headline and details are required' });
    // Shamma -> the owner «شيم» on her own WhatsApp (owner, 28 Nov).
    if (['sheem', 'owner', 'شيم'].includes(to.toLowerCase()) && b.direct !== true) {
      // Owner rule (29 Nov): no WhatsApp to the owner — everything waits for the 5:30 meeting
      // on the office floor (Shamma reads GET /api/team/owner-digest).
      const { queueOwnerDigest } = await import('../domain/ownerTasks.js');
      await queueOwnerDigest(headline, details);
      return { ok: true, to: 'Sheem', via: 'meeting', queued: true };
    }
    // Owner, 30 Nov: «قول لشما تطرش لي شو تحتاجون وعقب انا ارد». Only when she asked for it
    // (direct: true): Shamma sends it on WhatsApp now (09:00-23:00, max 10 a day).
    if (['sheem', 'owner', 'شيم'].includes(to.toLowerCase()) && b.direct === true) {
      const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
      if (h < 9 || h >= 23) return reply.code(409).send({ error: 'owner messages only 09:00-23:00 Dubai' });
      const sentO = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_team_notify_log WHERE to_name = 'Sheem' AND created_at > now() - interval '1 day'`);
      if ((sentO.rows[0]?.n ?? 0) >= 10) return reply.code(429).send({ error: 'daily limit reached' });
      await pool.query(`INSERT INTO ai_team_notify_log (to_name, headline) VALUES ($1, $2)`, ['Sheem', headline]);
      const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
      const { OWNER_PHONE } = await import('../domain/owner.js');
      const one = (x: string) => x.replace(/\s*\n+\s*/g, ' • ').trim();
      const { mainLineWindowOpen } = await import('../domain/ownerWindow.js');
      const open = await mainLineWindowOpen(OWNER_PHONE);
      const r = open
        ? await sendWhatsAppText({ to: OWNER_PHONE, body: `${headline}\n\n${details}`, fromStaff: true })
        : await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', one(headline), one(details)], fromStaff: true });
      if (r.ok) {
        const { recordOutboundMessage } = await import('../domain/whatsappLeads.js');
        await recordOutboundMessage({ phone: OWNER_PHONE, body: `${headline}\n\n${details}`, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
      }
      return { ok: r.ok, to: 'Sheem', via: open ? 'text' : 'template', error: r.error };
    }
    // Marsha reads the company phone (+971 56 450 0777), owner 27 Nov: send hers there.
    if (to.toLowerCase() === 'marsha') {
      // Owner rule: nobody disturbs Marsha on her day off unless urgent. Review 3 Dec: her real day off
      // (it changes by week), not a fixed Tuesday.
      const offNow = (await (await import('../domain/staffDays.js')).marshaOff()).off;
      if (offNow && (request.body as { urgent?: unknown; ownerSaysNow?: unknown } | undefined)?.urgent !== true && (request.body as { ownerSaysNow?: unknown } | undefined)?.ownerSaysNow !== true) {
        return reply.code(409).send({ error: 'Marsha is off today: send it tomorrow, or pass urgent:true only if it truly cannot wait' });
      }
      const h = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
      // Owner, 2 Dec: «طرش الحين» — only when the owner herself asked for it now (ownerSaysNow).
      const ownerNow = (request.body as { ownerSaysNow?: unknown } | undefined)?.ownerSaysNow === true;
      if (!ownerNow && (h < 10 || h >= 23)) return reply.code(409).send({ error: 'staff messages only 10:00-23:00 Dubai' });
      const sentM = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_team_notify_log WHERE created_at > now() - interval '1 day'`);
      if ((sentM.rows[0]?.n ?? 0) >= 40) return reply.code(429).send({ error: "daily limit reached" });
      await pool.query(`INSERT INTO ai_team_notify_log (to_name, headline) VALUES ($1, $2)`, ['Marsha', headline]);
      const { sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
      const one = (x: string) => x.replace(/\s*\n+\s*/g, ' • ').trim();
      // Inside WhatsApp's 24h window (Marsha wrote to us in the last 24h) a normal
      // text goes through and keeps line breaks; outside it only the template can.
      const open24 = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = '564500777'
          AND created_at > now() - interval '23 hours' LIMIT 1`).catch(() => ({ rows: [] }));
      const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
      const r = open24.rows.length
        ? await sendWhatsAppText({ to: '971564500777', body: `${headline}\n\n${details}`, fromStaff: true, allowCompanyPhone: true })
        : await sendWhatsAppTemplate({ to: '971564500777', name: 'staff_notify', language: 'en', params: ['Marsha', one(headline), one(details)], fromStaff: true, allowCompanyPhone: true });
      if (r.ok) {
        const { recordOutboundMessage } = await import('../domain/whatsappLeads.js');
        await recordOutboundMessage({ phone: '971564500777', body: `${headline}\n\n${details}`, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
      }
      return { ok: r.ok, to: 'Marsha', via: open24.rows.length ? 'text' : 'template', error: r.error };
    }
    const m = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM team_members WHERE active AND access_level <> 'owner' AND phone IS NOT NULL AND phone <> ''
         AND lower(split_part(name,' ',1)) = lower($1)`, [to]);
    if (m.rows.length !== 1) return reply.code(404).send({ error: 'no single active team member with that first name' });
    const sent = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ai_team_notify_log WHERE created_at > now() - interval '1 day'`);
    if ((sent.rows[0]?.n ?? 0) >= 40) return reply.code(429).send({ error: "daily limit reached" });
    await pool.query(`INSERT INTO ai_team_notify_log (to_name, headline) VALUES ($1, $2)`, [m.rows[0].name.split(' ')[0], headline]);
    const via = await (await import('../domain/staffRelay.js')).teamOn0777(m.rows[0].id, headline, `${headline}\n\n${details}`);
    return { ok: true, to: m.rows[0].name.split(' ')[0], via };
  });

  /**
   * GET /api/team/business-summary?months=12 — read-only aggregate business numbers
   * for management (revenue, bookings, expenses, staff pay, ad spend, leads, repeat
   * customers) per Dubai month + totals, with definitions and data-quality caveats.
   * SELECT-only; aggregates only — no customer names, phones, emails or addresses.
   */
  app.get('/api/team/business-summary', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const m = Number((request.query as { months?: string } | undefined)?.months ?? 12);
    const { buildBusinessSummary } = await import('../domain/businessSummary.js');
    return buildBusinessSummary(Number.isFinite(m) ? m : 12);
  });

  /**
   * GET /api/team/staff-notifications?days=7 — owner, 28 Nov: the AI team reviews every
   * WhatsApp that reaches the crew. Per active member: whether a phone is on file (never
   * the number itself), plus each logged send (kind, text, sent/failed) in the window.
   */
  app.get('/api/team/staff-notifications', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });
    const d = Math.min(Math.max(Number((request.query as { days?: string } | undefined)?.days ?? 7) || 7, 1), 60);
    const members = (await pool.query(
      `SELECT split_part(name,' ',1) AS name, COALESCE(access_level,'') AS role,
              (phone IS NOT NULL AND length(regexp_replace(phone,'\\D','','g')) >= 9) AS has_phone, weekly_day_off
         FROM team_members WHERE active AND COALESCE(access_level,'') <> 'owner' ORDER BY name`)).rows;
    const log = (await pool.query(
      `SELECT member, kind, body, ok, error, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at
         FROM staff_wa_log WHERE created_at > now() - make_interval(days => $1) ORDER BY created_at DESC LIMIT 500`, [d])
      .catch(() => ({ rows: [] as any[] }))).rows;
    return { days: d, members, sent: log.filter((r: any) => r.ok).length, failed: log.filter((r: any) => !r.ok).length, log };
  });

  app.get('/api/team/status', async (request, reply) => {
    const hdr = (request.headers['x-office-key'] ?? request.headers['x-report-key']);
    if (!keyOk(Array.isArray(hdr) ? hdr[0] : hdr)) return reply.code(401).send({ error: 'unauthorized' });

    const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10); // Dubai, no DST
    const { rows } = await pool.query(
      `SELECT tm.id, tm.name,
          COALESCE((SELECT json_agg(json_build_object(
                     'date', to_char(e.event_date,'YYYY-MM-DD'), 'time', e.start_time,
                     'emirate', e.emirate, 'leader', es.is_leader) ORDER BY e.event_date, e.start_time)
             FROM event_staff es JOIN events e ON e.id = es.event_id
            WHERE es.assignee_id = tm.id AND e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
              AND e.event_date BETWEEN $1::date AND $1::date + 6), '[]') AS events,
          (SELECT count(*) FROM prep_task_staff s JOIN prep_tasks pt ON pt.id = s.task_id
            WHERE s.member_id = tm.id AND pt.status <> 'completed'
              AND pt.due_date BETWEEN $1::date AND $1::date + 1)::int AS prep_open,
          COALESCE((SELECT json_agg(json_build_object('from', to_char(o.start_date,'YYYY-MM-DD'), 'to', to_char(o.end_date,'YYYY-MM-DD')))
             FROM staff_days_off o
            WHERE o.member_id = tm.id AND o.status = 'approved'
              AND o.end_date >= $1::date AND o.start_date <= $1::date + 6), '[]') AS days_off
         FROM team_members tm
        WHERE tm.active AND tm.access_level <> 'owner'
        ORDER BY tm.name`,
      [today],
    );
    // Upcoming parties (next 14 days) for the office board: no customer details.
    const up = await pool.query(
      `SELECT to_char(e.event_date,'YYYY-MM-DD') AS date, e.start_time AS time, e.emirate, e.celebration_type AS occasion,
              pk.name AS package, th.name AS theme, COALESCE(e.custom_theme,false) AS custom_theme,
              COALESCE((SELECT json_agg(DISTINCT split_part(tm.name,' ',1)) FROM event_staff es JOIN team_members tm ON tm.id = es.assignee_id
                         WHERE es.event_id = e.id), '[]') AS crew,
              (SELECT count(*) FROM prep_tasks pt WHERE pt.event_id = e.id)::int AS prep_total,
              (SELECT count(*) FROM prep_tasks pt WHERE pt.event_id = e.id AND pt.status = 'completed')::int AS prep_done,
              (SELECT count(*) FROM prep_tasks pt WHERE pt.event_id = e.id AND pt.category = 'design' AND pt.status <> 'completed')::int AS design_open,
              (SELECT count(*) FROM event_staff es2 WHERE es2.event_id = e.id AND es2.assignee_id IS NULL AND COALESCE(es2.part_time_name,'') = '')::int AS crew_open
         FROM events e
         LEFT JOIN packages pk ON pk.id = e.package_id
         LEFT JOIN themes th ON th.id = e.theme_id
        WHERE e.phase <> 'Cancelled' AND NOT COALESCE(e.date_tbd, false)
          AND e.event_date BETWEEN $1::date AND $1::date + 13
        ORDER BY e.event_date, e.start_time
        LIMIT 60`,
      [today],
    );
    // Office overview: money, leads, alerts, leave requests, ratings. Totals and staff first names only.
    const one = async (sql: string) => (await pool.query(sql, sql.includes('$1') ? [today] : [])).rows[0] ?? {};
    const money = await one(`SELECT
        COALESCE(SUM(total_fils) FILTER (WHERE COALESCE(booked_on, date) = $1::date),0)::bigint AS today_fils,
        COUNT(*) FILTER (WHERE COALESCE(booked_on, date) = $1::date)::int AS today_n,
        COALESCE(SUM(total_fils) FILTER (WHERE COALESCE(booked_on, date) >= date_trunc('month',$1::date)),0)::bigint AS month_fils,
        COUNT(*) FILTER (WHERE COALESCE(booked_on, date) >= date_trunc('month',$1::date))::int AS month_n
       FROM finance_receipts WHERE total_fils > 0 AND source <> 'quickbooks'`).catch(() => ({}));
    // Bookings MADE this month/today (by when they booked, whatever the party date).
    const booked = await one(`SELECT
        COUNT(*) FILTER (WHERE (e.created_at AT TIME ZONE 'Asia/Dubai')::date = $1::date)::int AS today_n,
        COUNT(*) FILTER (WHERE (e.created_at AT TIME ZONE 'Asia/Dubai')::date >= date_trunc('month',$1::date))::int AS month_n
       FROM events e WHERE e.phase <> 'Cancelled'`).catch(() => ({}));
    const leads = await one(`SELECT
        COUNT(*) FILTER (WHERE (first_message_at AT TIME ZONE 'Asia/Dubai')::date = $1::date)::int AS new_today,
        COUNT(*) FILTER (WHERE status = 'new')::int AS new_open,
        COUNT(*) FILTER (WHERE status IN ('quoted','confirmed'))::int AS quoted_open,
        COUNT(*) FILTER (WHERE status = 'booked' AND updated_at > now() - interval '7 days')::int AS booked_week
       FROM whatsapp_leads WHERE right(phone, 9) NOT IN ('564500777','566069616')`).catch(() => ({}));
    const carts = await one(`SELECT COUNT(*)::int AS n FROM orders WHERE kind = 'booking' AND status = 'awaiting_payment' AND created_at > now() - interval '7 days'`).catch(() => ({}));
    const alerts = await one(`SELECT
        (SELECT COUNT(*) FROM prep_tasks pt JOIN events e ON e.id = pt.event_id WHERE pt.status = 'issue' AND e.event_date >= $1::date AND e.phase <> 'Cancelled')::int AS prep_issues,
        (SELECT COUNT(DISTINCT pt.event_id) FROM prep_tasks pt JOIN events e ON e.id = pt.event_id WHERE pt.status <> 'completed' AND e.phase <> 'Cancelled' AND e.event_date BETWEEN $1::date AND $1::date + 3)::int AS at_risk,
        (SELECT COUNT(*) FROM event_staff es JOIN events e ON e.id = es.event_id WHERE es.assignee_id IS NULL AND COALESCE(es.part_time_name,'') = '' AND e.phase <> 'Cancelled' AND e.event_date BETWEEN $1::date AND $1::date + 3)::int AS crew_open`).catch(() => ({}));
    const ratings = await one(`SELECT ROUND(AVG(stars)::numeric,1)::float AS avg, COUNT(*)::int AS n FROM event_ratings WHERE created_at > now() - interval '30 days'`).catch(() => ({}));
    const leaveReq = (await pool.query(`SELECT split_part(tm.name,' ',1) AS name, to_char(o.start_date,'YYYY-MM-DD') AS "from", to_char(o.end_date,'YYYY-MM-DD') AS "to"
         FROM staff_days_off o JOIN team_members tm ON tm.id = o.member_id WHERE o.status = 'requested' AND o.end_date >= $1::date ORDER BY o.start_date LIMIT 20`, [today]).catch(() => ({ rows: [] }))).rows;
    const tasks = (await pool.query(`SELECT split_part(tm.name,' ',1) AS name, COUNT(*)::int AS n
         FROM prep_tasks pt JOIN prep_task_staff s ON s.task_id = pt.id JOIN team_members tm ON tm.id = s.member_id
        WHERE pt.category = 'manual' AND pt.status <> 'completed' GROUP BY tm.name`).catch(() => ({ rows: [] }))).rows;
    const learn = await one(`SELECT
        to_char(MIN(created_at) AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD') AS listening_since,
        to_char(MIN(created_at) FILTER (WHERE direction = 'out' AND sent_by = 'staff') AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD') AS since,
        COUNT(*) FILTER (WHERE direction = 'out' AND sent_by = 'staff')::int AS team_replies,
        COUNT(*) FILTER (WHERE direction = 'out' AND sent_by = 'staff' AND created_at > now() - interval '7 days')::int AS team_week,
        COUNT(*) FILTER (WHERE direction = 'out' AND sent_by = 'agent')::int AS bot_replies,
        COUNT(*) FILTER (WHERE direction = 'in')::int AS customer_msgs,
        COUNT(DISTINCT phone)::int AS chats
       FROM whatsapp_messages`).catch(() => ({}));
    const mode = await one(`SELECT value FROM settings WHERE key = 'whatsapp_agent_mode'`).catch(() => ({}));
    // Inventory for «بو مخزون»: item names and counts only.
    const invIssues = (await pool.query(`SELECT COALESCE(asset_name, asset_code) AS item, kind, status
         FROM asset_issues WHERE status <> 'resolved' ORDER BY created_at DESC LIMIT 30`).catch(() => ({ rows: [] }))).rows;
    const invLow = (await pool.query(`SELECT name, unit, on_hand, reorder_level FROM consumables
         WHERE active AND on_hand <= reorder_level ORDER BY name LIMIT 40`).catch(() => ({ rows: [] }))).rows;
    const invMissing = (await pool.query(`SELECT m.item, m.quantity, m.status, to_char(e.event_date,'YYYY-MM-DD') AS party_date
         FROM missing_items m LEFT JOIN events e ON e.id = m.event_id
        WHERE m.status IN ('requested','ordered') ORDER BY e.event_date NULLS LAST, m.created_at LIMIT 40`).catch(() => ({ rows: [] }))).rows;
    const invOut = (await pool.query(`SELECT name, status FROM inventory_assets WHERE status <> 'available' ORDER BY name LIMIT 40`).catch(() => ({ rows: [] }))).rows;
    const aed = (f: unknown) => Math.round(Number(f ?? 0)) / 100;
    const office = {
      money: { todayAed: aed(money.today_fils), todayBookings: Number(money.today_n ?? 0), monthAed: aed(money.month_fils), monthBookings: Number(money.month_n ?? 0), bookedToday: Number(booked.today_n ?? 0), bookedMonth: Number(booked.month_n ?? 0) },
      leads: { newToday: Number(leads.new_today ?? 0), newOpen: Number(leads.new_open ?? 0), quotedOpen: Number(leads.quoted_open ?? 0), bookedWeek: Number(leads.booked_week ?? 0) },
      unpaidCheckouts7d: Number(carts.n ?? 0),
      alerts: { prepIssues: Number(alerts.prep_issues ?? 0), partiesAtRisk: Number(alerts.at_risk ?? 0), crewOpen3d: Number(alerts.crew_open ?? 0) },
      ratings30d: { avg: ratings.avg ?? null, count: Number(ratings.n ?? 0) },
      leaveRequests: leaveReq,
      manualTasks: tasks,
      inventory: { openIssues: invIssues, lowStock: invLow, missing: invMissing, outOfService: invOut },
      whatsappLearning: {
        mode: typeof mode.value === 'string' ? mode.value : (process.env.WHATSAPP_AGENT_MODE ?? 'off'),
        listeningSince: learn.listening_since ?? null,
        since: learn.since ?? null,
        teamReplies: Number(learn.team_replies ?? 0),
        teamRepliesWeek: Number(learn.team_week ?? 0),
        botReplies: Number(learn.bot_replies ?? 0),
        customerMessages: Number(learn.customer_msgs ?? 0),
        chats: Number(learn.chats ?? 0),
      },
    };
    return {
      today,
      office,
      team: rows.map((r) => ({ name: String(r.name).split(' ')[0], events: r.events, prepOpen: Number(r.prep_open), daysOff: r.days_off })),
      upcoming: up.rows.map((r) => ({ date: r.date, time: r.time, emirate: r.emirate, occasion: r.occasion, package: r.package, theme: r.theme, customTheme: r.custom_theme, crew: r.crew, prepTotal: Number(r.prep_total), prepDone: Number(r.prep_done), designOpen: Number(r.design_open), crewOpen: Number(r.crew_open) })),
    };
  });
}
