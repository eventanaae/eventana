/**
 * Sheikha ↔ suppliers on WhatsApp (owner approved 27 Nov).
 *
 * Opening a chat with a supplier needs Meta's approved template `supplier_inquiry`.
 * After that, supplier replies come in through the webhook. They are NOT answered
 * by the customer bot; they are forwarded to Marsha right away and logged, so
 * Sheikha and the team can follow up.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { sendWhatsAppImage, sendWhatsAppTemplate, sendWhatsAppText, type InboundMessage } from '../integrations/whatsapp.js';
import { nextMorning, nextSlot } from './customerQueue.js';

/** Owner, 8 Dec: suppliers are messaged from 10 AM to 11 PM Dubai at most. */
export function quietHours(now = new Date()): boolean {
  const h = new Date(now.getTime() + 4 * 3600 * 1000).getUTCHours();
  return h < 10 || h >= 23;
}
import { recordOutboundMessage } from './whatsappLeads.js';

export const SUPPLIER_TEMPLATE = 'supplier_inquiry';
const BODY = 'Hello, this is Eventana Events, a kids party company in the UAE. We are looking for {{1}}. Could you please share your price and how long it would take? Thank you!';
const EXAMPLE = 'finishing (smoothing, coating and painting) for some Styrofoam pieces we already made';

const digits = (p: string) => String(p ?? '').replace(/\D/g, '');
function e164(p: string): string | null {
  let d = digits(p);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length === 10) d = '971' + d.slice(1);
  else if (d.startsWith('5') && d.length === 9) d = '971' + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

async function graph(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/${config.meta.graphVersion}/${path}`, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${config.whatsapp.accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${j?.error?.error_user_msg ?? j?.error?.message ?? ''}`.trim());
  return j;
}

/** Submit the template to Meta (idempotent: reports the status if it already exists). */
export async function ensureSupplierTemplate(): Promise<{ status: string; detail?: string }> {
  const waba = process.env.WHATSAPP_WABA_ID;
  if (!waba || !config.whatsapp.accessToken) return { status: 'not_configured' };
  const cur = await graph(`${waba}/message_templates?name=${SUPPLIER_TEMPLATE}&fields=name,status,category,rejected_reason`).catch(() => ({ data: [] }));
  const t = (cur.data ?? []).find((x: any) => x.name === SUPPLIER_TEMPLATE);
  if (t) return { status: String(t.status), detail: t.rejected_reason && t.rejected_reason !== 'NONE' ? String(t.rejected_reason) : undefined };
  try {
    const r = await graph(`${waba}/message_templates`, 'POST', {
      name: SUPPLIER_TEMPLATE, language: 'en', category: 'UTILITY',
      components: [{ type: 'BODY', text: BODY, example: { body_text: [[EXAMPLE]] } }],
    });
    return { status: String(r.status ?? 'PENDING') };
  } catch (e) {
    return { status: 'error', detail: (e as Error).message.slice(0, 300) };
  }
}

/**
 * Owner rule (27 Nov): at most 10 new supplier chats a day (a Dubai calendar day), so Meta never
 * flags the template as spam. Owner, 7 Dec: a bigger batch is no longer refused; the overflow
 * waits in ai_supplier_queue for the next morning and Marsha is told when it goes.
 */
export const SUPPLIER_DAILY_LIMIT = 10;

let tablesReady = false;
async function ensureSupplierTables(): Promise<void> {
  if (tablesReady) return;
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS pending_photos JSONB NOT NULL DEFAULT '[]'`);
  // Owner, 8 Dec: one copy of each waiting photo.
  await pool.query(`UPDATE ai_suppliers SET pending_photos = (SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb) FROM jsonb_array_elements(pending_photos) x)
    WHERE jsonb_array_length(pending_photos) > 1`).catch(() => {});
  await pool.query(`ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS line TEXT`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_supplier_queue (
    id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, name TEXT, need TEXT NOT NULL,
    photos JSONB NOT NULL DEFAULT '[]', due_at TIMESTAMPTZ NOT NULL, tries INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending', last_error TEXT, sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ai_supplier_queue_due ON ai_supplier_queue (status, due_at)`);
  tablesReady = true;
}

/** The Dubai calendar day of a moment, "YYYY-MM-DD". */
export const dubaiDay = (d: Date): string => new Date(d.getTime() + 4 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * When a supplier message can go (pure, so it can be tested): the time asked (or now), moved to
 * 10:00 if that is inside the quiet hours customers have too, then to the next morning while
 * that day already has `limit` supplier messages. `immediate` = send it right now.
 */
export function supplierSlot(want: Date | null, now: Date, used: Record<string, number>, limit = SUPPLIER_DAILY_LIMIT):
    { at: Date; immediate: boolean; overflow: boolean } {
  let t = want && want.getTime() > now.getTime() ? want : now;
  if (quietHours(t)) t = nextMorning(t);
  let overflow = false;
  for (let i = 0; i < 60 && (used[dubaiDay(t)] ?? 0) >= limit; i++) { overflow = true; t = nextMorning(t); }
  return { at: t, immediate: t.getTime() === now.getTime(), overflow };
}

/** Supplier messages sent or waiting, per Dubai day. */
async function usedByDay(): Promise<Record<string, number>> {
  const r = await pool.query<{ d: string; n: number }>(`
    SELECT d, sum(n)::int AS n FROM (
      SELECT to_char(last_sent_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS d, count(*) AS n FROM ai_suppliers
       WHERE last_sent_at > now() - interval '2 days' GROUP BY 1
      UNION ALL
      SELECT to_char(due_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD'), count(*) FROM ai_supplier_queue WHERE status = 'pending' GROUP BY 1
    ) x GROUP BY d`);
  return Object.fromEntries(r.rows.map((x) => [x.d, Number(x.n)]));
}

/** Send the template now; the photos wait (pending_photos) until the supplier replies. */
async function sendSupplierNow(to: string, name: string, need: string, photos: string[], ignoreLimit = false): Promise<{ ok: boolean; error?: string }> {
  await ensureSupplierTables();
  const today = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ai_suppliers WHERE (last_sent_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date`);
  if (!ignoreLimit && (today.rows[0]?.n ?? 0) >= SUPPLIER_DAILY_LIMIT) return { ok: false, error: 'daily_limit' };
  // Owner, 7 Dec: from 0777 once its supplier template is approved, so the chat shows on the company phone.
  const d = await import('../integrations/d360.js');
  const on0777 = await d.supplier0777Ready().catch(() => false);
  // Owner, 7 Dec: never from the notification number. Until the 0777 template is approved the message waits.
  if (!on0777) return { ok: false, error: 'waiting_0777_template' };
  const r = await d.sendSupplier0777(to, need);
  if (!r.ok) return { ok: false, error: r.error };
  await pool.query(
    `INSERT INTO ai_suppliers (phone, name, need, last_sent_at, pending_photos, line) VALUES ($1,$2,$3,now(),$4::jsonb,$5)
     ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, need = EXCLUDED.need, last_sent_at = now(), line = EXCLUDED.line,
       pending_photos = CASE WHEN jsonb_array_length(EXCLUDED.pending_photos) > 0 THEN EXCLUDED.pending_photos ELSE ai_suppliers.pending_photos END`,
    [to, String(name ?? '').slice(0, 120), need, JSON.stringify([...new Set(photos)].slice(0, 10)), on0777 ? '0777' : 'meta']);
  if (on0777) {
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [to, r.messageId ?? `supplier-${to}-${Date.now()}`, r.text]).catch(() => {});
  } else {
    await recordOutboundMessage({ phone: to, body: r.text, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
  }
  return { ok: true };
}

const cleanNeed = (need: string) => String(need ?? '').replace(/\s*\n+\s*/g, ' ').trim().slice(0, 300);

/** Open a chat with a supplier right now (still within the daily limit). */
export async function messageSupplier(phone: string, name: string, need: string, photos: string[] = [], ignoreLimit = false): Promise<{ ok: boolean; error?: string }> {
  const to = e164(phone);
  if (!to) return { ok: false, error: 'bad_phone' };
  const n = cleanNeed(need);
  if (!n) return { ok: false, error: 'need_required' };
  return sendSupplierNow(to, name, n, photos, ignoreLimit);
}

export type SupplierResult = {
  ok: boolean; name: string; phone: string; photos: number;
  status?: 'sent' | 'queued'; at?: Date; overflow?: boolean; error?: string;
};

/**
 * Owner, 7 Dec: contact a supplier now, or at Marsha's time (`at`), or at the next allowed time
 * (quiet hours / daily limit). `photos` are hosted URLs that go once the supplier replies.
 */
export async function contactSupplier(a: { phone: string; name: string; need: string; photos?: string[]; at?: Date | null }, now = new Date()): Promise<SupplierResult> {
  const name = String(a.name ?? '').trim().slice(0, 120);
  const photos = (a.photos ?? []).filter((u) => /^https:\/\//.test(u)).slice(0, 10);
  const base = { name, phone: String(a.phone ?? ''), photos: photos.length };
  const to = e164(a.phone);
  if (!to) return { ...base, ok: false, error: 'bad_phone' };
  const need = cleanNeed(a.need);
  if (!need) return { ...base, ok: false, error: 'need_required' };
  await ensureSupplierTables();
  // The same ask already waiting for this supplier: never queue it twice.
  const dup = await pool.query<{ due_at: Date }>(`SELECT due_at FROM ai_supplier_queue WHERE status = 'pending' AND phone = $1 AND need = $2 LIMIT 1`, [to, need]);
  if (dup.rows[0]) return { ...base, phone: to, ok: true, status: 'queued', at: new Date(dup.rows[0].due_at) };
  const slot = supplierSlot(a.at ?? null, now, await usedByDay());
  let at = slot.at, overflow = slot.overflow;
  if (slot.immediate) {
    const r = await sendSupplierNow(to, name, need, photos);
    if (r.ok) return { ...base, phone: to, ok: true, status: 'sent' };
    // Limit reached meanwhile → next morning; WhatsApp refused for a moment → try again shortly.
    if (r.error === 'daily_limit') { at = nextMorning(now); overflow = true; } else at = nextSlot(now);
  }
  await pool.query(`INSERT INTO ai_supplier_queue (phone, name, need, photos, due_at) VALUES ($1,$2,$3,$4::jsonb,$5)`,
    [to, name, need, JSON.stringify(photos), at]);
  return { ...base, phone: to, ok: true, status: 'queued', at, overflow };
}

/** "YYYY-MM-DD HH:MM" or "HH:MM" (today), Dubai time → Date; anything else → null (= now). */
export function dubaiTime(v: unknown, now = new Date()): Date | null {
  const t = String(v ?? '').trim();
  const full = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/.exec(t);
  const short = /^(\d{1,2}):(\d{2})$/.exec(t);
  const day = full ? full[1] : short ? dubaiDay(now) : null;
  const [hh, mm] = full ? [full[2], full[3]] : short ? [short[1], short[2]] : [];
  if (!day || Number(hh) > 23 || Number(mm) > 59) return null;
  const d = new Date(`${day}T${String(hh).padStart(2, '0')}:${mm}:00+04:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "today at 10:00 AM", "tomorrow at 9:30 AM", "on Wed 10 Dec at 10:00 AM" (Dubai). */
export function whenLabel(at: Date, now = new Date()): string {
  const d = new Date(at.getTime() + 4 * 3600 * 1000);
  const hh = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, '0');
  const time = `${hh % 12 || 12}:${mm} ${hh < 12 ? 'AM' : 'PM'}`;
  const day = dubaiDay(at), today = dubaiDay(now), tomorrow = dubaiDay(new Date(now.getTime() + 24 * 3600 * 1000));
  if (day === today) return `today at ${time}`;
  if (day === tomorrow) return `tomorrow at ${time}`;
  return `on ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} at ${time}`;
}

/**
 * Owner, 7 Dec: Sheikha's confirmation after contacting suppliers: short, warm, and only what WILL
 * happen, e.g. "Done ✅ The message goes to 14 suppliers today at 10:00 AM. Each one gets the
 * 3 photos the moment they reply." Built from the real results, never from the AI's guess.
 */
export function supplierSummary(results: SupplierResult[], now = new Date()): string {
  const ok = results.filter((r) => r.ok), bad = results.filter((r) => !r.ok);
  const lines: string[] = [];
  if (ok.length) {
    const groups: Array<{ key: number; label: string; n: number }> = [];
    for (const r of ok) {
      const soon = r.status === 'sent' || !r.at || r.at.getTime() - now.getTime() < 2 * 60 * 1000;
      const key = soon ? 0 : r.at!.getTime();
      const g = groups.find((x) => x.key === key);
      if (g) g.n++; else groups.push({ key, label: soon ? 'now' : whenLabel(r.at!, now), n: 1 });
    }
    groups.sort((a, b) => a.key - b.key);
    const who = ok.length === 1 ? (ok[0]!.name || 'the supplier') : null;
    const parts = groups.map((g, i) => `${who ?? (i === 0 ? `${g.n} supplier${g.n > 1 ? 's' : ''}` : `${g.n}`)} ${g.label}`);
    const allNow = groups.length === 1 && groups[0]!.key === 0;
    let line = allNow ? `Done ✅ The message went to ${parts[0]}.` : `Done ✅ The message goes to ${parts.join(' and ')}.`;
    if (ok.some((r) => r.overflow)) line = line.slice(0, -1) + ` (WhatsApp allows ${SUPPLIER_DAILY_LIMIT} new suppliers a day).`;
    const n = Math.max(...ok.map((r) => r.photos));
    if (n > 0) {
      const photos = `the ${n > 1 ? `${n} photos` : 'photo'}`;
      line += ok.length === 1 ? ` They get ${photos} the moment they reply.` : ` Each one gets ${photos} the moment they reply.`;
    }
    lines.push(line);
  }
  if (bad.length) {
    const names = bad.map((r) => r.name || r.phone).join(', ');
    const why = bad.every((r) => r.error === 'bad_phone') ? ' (the number doesn\'t look right)' : bad.every((r) => r.error === 'need_required') ? ' (I need to know what to ask for)' : '';
    lines.push(`I couldn't reach ${names}${why}. Can you check and send it again? 🙏`);
  }
  return lines.join('\n');
}

/** Every few minutes (same tick as the customer queue): send the supplier messages that are due. */
let queueBusy = false;
export async function sweepSupplierQueue(): Promise<void> {
  if (quietHours() || queueBusy) return;
  queueBusy = true;
  try { await sweepSupplierQueueOnce(); } finally { queueBusy = false; }
}

async function sweepSupplierQueueOnce(): Promise<void> {
  await ensureSupplierTables();
  // Claim the rows first (push them 10 minutes ahead) so an overlapping sweep never sends twice.
  const due = await pool.query<{ id: string; phone: string; name: string | null; need: string; photos: string[]; tries: number }>(
    `UPDATE ai_supplier_queue SET due_at = now() + interval '10 minutes' WHERE id IN (
       SELECT id FROM ai_supplier_queue WHERE status = 'pending' AND due_at <= now() ORDER BY due_at, id LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING id, phone, name, need, photos, tries`);
  if (!due.rowCount) return;
  const { tapNumber, COMPANY } = await import('./sheikha.js');
  let sent = 0, withPhotos = 0, moved = 0;
  const failed: string[] = [];
  for (const m of due.rows) {
    const photos = Array.isArray(m.photos) ? m.photos : [];
    const r = await sendSupplierNow(m.phone, m.name ?? '', m.need, photos).catch((e) => ({ ok: false, error: (e as Error).message || 'send error' }));
    if (r.ok) {
      sent++; if (photos.length) withPhotos++;
      await pool.query(`UPDATE ai_supplier_queue SET status = 'sent', sent_at = now(), tries = tries + 1 WHERE id = $1`, [m.id]);
    } else if (r.error === 'waiting_0777_template') {
      // Owner, 7 Dec: suppliers only from 0777. Wait (no try counted) until Meta approves the 0777 template.
      await pool.query(`UPDATE ai_supplier_queue SET due_at = now() + interval '30 minutes', last_error = $2 WHERE id = $1`, [m.id, r.error]);
    } else if (r.error === 'daily_limit') {
      moved++;
      await pool.query(`UPDATE ai_supplier_queue SET due_at = $2 WHERE id = $1`, [m.id, nextMorning()]);
    } else if (m.tries + 1 >= 4) {
      failed.push(`• ${m.name ? m.name + ' ' : ''}${tapNumber(m.phone)}`);
      await pool.query(`UPDATE ai_supplier_queue SET status = 'failed', tries = tries + 1, last_error = $2 WHERE id = $1`, [m.id, r.error ?? '']);
    } else {
      await pool.query(`UPDATE ai_supplier_queue SET tries = tries + 1, last_error = $2, due_at = $3 WHERE id = $1`, [m.id, r.error ?? '', nextSlot()]);
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  if (!sent && !failed.length) return;
  const body = [
    sent ? `Done ✅ Your message just went to ${sent} supplier${sent > 1 ? 's' : ''}${withPhotos ? `, and ${sent > 1 ? 'each one gets' : 'they get'} your photos the moment they reply` : ''}. I'll pass you their answers.` : '',
    moved ? `${moved} more go tomorrow at 10:00 AM (WhatsApp allows ${SUPPLIER_DAILY_LIMIT} new suppliers a day).` : '',
    failed.length ? `I couldn't reach these, could you check the number? 🙏\n${failed.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const s = await sendWhatsAppText({ to: COMPANY, body, fromStaff: true, allowCompanyPhone: true }).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
  if (s.ok) await recordOutboundMessage({ phone: COMPANY, body, messageId: s.messageId ?? null, sentBy: 'agent' }).catch(() => {});
}

/** The supplier replied (24-hour window open): send the photos waiting for them. Never throws. */
export async function sendPendingPhotos(phone: string, name: string): Promise<void> {
  try {
    await ensureSupplierTables();
    // Claim (clear) first so two quick replies never send the photos twice.
    const r = await pool.query<{ phone: string; photos: string[]; line: string | null }>(
      `WITH old AS (SELECT phone, pending_photos FROM ai_suppliers
                     WHERE right(phone, 9) = right($1, 9) AND jsonb_array_length(pending_photos) > 0 LIMIT 1 FOR UPDATE)
       UPDATE ai_suppliers s SET pending_photos = '[]'::jsonb FROM old WHERE s.phone = old.phone
       RETURNING s.phone, old.pending_photos AS photos, s.line`, [digits(phone)]);
    const row = r.rows[0];
    // Owner, 8 Dec («كل واحد 9 صور نفس الصورة، خطأ»): the same photo goes once.
    const photos = [...new Set(Array.isArray(row?.photos) ? row!.photos : [])];
    if (!row || !photos.length) return;
    const left: string[] = [];
    for (const link of photos) {
      const s = row.line === '0777'
        ? await (await import('../integrations/d360.js')).sendImage0777(digits(phone), link).catch(() => ({ ok: false }))
        : await sendWhatsAppImage({ to: digits(phone), link, fromStaff: true }).catch(() => ({ ok: false }));
      if (!s.ok) left.push(link);
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    // Anything WhatsApp refused waits for their next message.
    if (left.length) await pool.query(`UPDATE ai_suppliers SET pending_photos = pending_photos || $2::jsonb WHERE phone = $1`, [row.phone, JSON.stringify(left)]).catch(() => {});
    const done = photos.length - left.length;
    const body = left.length
      ? `📸 ${done ? `Sent ${done} of your ${photos.length} photos to ${name}` : `The photos didn't go through to ${name} yet`}; I'll send ${done ? 'the rest' : 'them'} when they write again.`
      : `📸 Sent your ${photos.length} photo${photos.length > 1 ? 's' : ''} to ${name}.`;
    // Owner, 9 Dec («وقفها كلياً مثل سنت وأبديت السبلاير»): Marsha is told only when photos did NOT go.
    if (left.length) {
      const s = await sendWhatsAppText({ to: '971564500777', body, fromStaff: true, allowCompanyPhone: true });
      if (s.ok) await recordOutboundMessage({ phone: '971564500777', body, messageId: s.messageId ?? null, sentBy: 'agent' }).catch(() => {});
    }
  } catch (err) {
    console.error('[suppliers] pending photos failed:', (err as Error).message);
  }
}

/** True when this number is a supplier we contacted. */
export async function supplierName(phone: string): Promise<string | null> {
  const r = await pool.query<{ name: string }>(`SELECT name FROM ai_suppliers WHERE right(phone, 9) = right($1, 9) LIMIT 1`, [digits(phone)]).catch(() => ({ rows: [] as { name: string }[] }));
  return r.rows[0] ? (r.rows[0].name || 'A supplier') : null;
}

/** A supplier wrote back: forward it to Marsha straight away. Never throws. */
export async function forwardSupplierReply(msg: InboundMessage, name: string): Promise<void> {
  try {
    if (!msg.text.trim()) { await sendPendingPhotos(msg.phone, name); return; }
    // Owner, 9 Dec («أبديت السبلاير ما له داعي»): a supplier's reply is not forwarded to Marsha any more; the supplier
    // agent answers it and sends prices / questions to Jane (or Sheem for her own requests).
    const { supplierAutoOn } = await import('./supplierAgent.js');
    if (await supplierAutoOn().catch(() => true)) { void (await import('./supplierAgent.js')).handleSupplierMessage(msg.phone, name); return; }
    const body = `📩 ${name} (${(await import('./sheikha.js')).tapNumber(digits(msg.phone))}) replied:\n${msg.text.slice(0, 1200)}`;
    let r = await sendWhatsAppText({ to: '971564500777', body, fromStaff: true, allowCompanyPhone: true });
    if (!r.ok) r = await sendWhatsAppTemplate({ to: '971564500777', name: 'staff_notify', language: 'en', allowCompanyPhone: true, fromStaff: true,
      params: ['Marsha', `📩 ${name} replied`, msg.text.replace(/\s*\n+\s*/g, ' • ').slice(0, 900)] });
    if (r.ok) await recordOutboundMessage({ phone: '971564500777', body, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
  } catch (err) {
    console.error('[suppliers] forward failed:', (err as Error).message);
  }
  // Owner, 7 Dec: their reply opened the 24-hour window, so Marsha's photos can go now.
  await sendPendingPhotos(msg.phone, name);
  // Owner, 7 Dec: Sheikha answers the supplier herself from Marsha's brief (not awaited: it waits for a burst).
  void (await import('./supplierAgent.js')).handleSupplierMessage(msg.phone, name);
}
