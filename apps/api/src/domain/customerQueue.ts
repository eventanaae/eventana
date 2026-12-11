import { pool } from '../db/pool.js';

/**
 * Owner, 29 Nov: Sheikha must say plainly whether a customer message really went out. If it
 * can't go now (late at night, or WhatsApp refused it), she says when it will go, and it is
 * scheduled here and sent by itself. Marsha gets the real result once it goes.
 */
const dubai = (d = new Date()) => new Date(d.getTime() + 4 * 3600 * 1000);

/** Too late or too early to message customers (Dubai 22:00–09:30; audit 11 Dec: the owner's window starts at 9:30 AM, sends went at 09:02). */
export function quietHours(now = new Date()): boolean {
  const d = dubai(now);
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m < 9 * 60 + 30 || m >= 22 * 60;
}

/** Next 10:00 Dubai time. */
export function nextMorning(now = new Date()): Date {
  const d = dubai(now);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 10 - 4, 0, 0);
  return new Date(d.getUTCHours() < 10 ? t : t + 24 * 3600 * 1000);
}

/** When a failed or held message should go: in 15 minutes, or the next morning if that's late. */
export function nextSlot(now = new Date()): Date {
  const soon = new Date(now.getTime() + 15 * 60 * 1000);
  return quietHours(soon) ? nextMorning(now) : soon;
}

export function whenText(at: Date, now = new Date()): string {
  const d = dubai(at), n = dubai(now);
  const hh = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, '0');
  const time = `${hh % 12 || 12}:${mm} ${hh < 12 ? 'AM' : 'PM'}`;
  return d.getUTCDate() === n.getUTCDate() ? `today ${time}` : `tomorrow ${time}`;
}

/**
 * Review 12 Dec: every queued message passes the same checks before it waits here.
 * - never the owner (her 0777 chat with Marsha), 0777 itself or the system number (finding 11): throws 'blocked_recipient';
 * - the owner's wording rules (never the child's age or the kids count, finding 3/46); a text that was only that
 *   question throws 'filtered_empty';
 * - never the same text twice: already waiting, sent through the queue, or already sent directly on 0777 in the
 *   last 24 hours (findings 32, 48).
 */
export async function queueCustomer(phone: string, name: string, text: string, due: Date, template = false): Promise<void> {
  const p = phone.replace(/\D/g, '');
  const { blocked0777 } = await import('../integrations/d360.js');
  if (blocked0777(p)) throw new Error('blocked_recipient');
  let body = text.slice(0, 1500);
  if (!template) {
    const { customerSafeText } = await import('./sheikhaCustomer.js');
    if (body.startsWith('{"photos"')) {
      try { const j = JSON.parse(body) as { photos: string[]; text: string }; body = JSON.stringify({ ...j, text: customerSafeText(String(j.text ?? '')) }); } catch { /* kept as it is */ }
    } else {
      body = customerSafeText(body);
      if (!body.trim()) throw new Error('filtered_empty');
    }
  }
  // Never queue the same message to the same customer twice (1 Dec: Soumya got the same photos twice) —
  // skip if it is already waiting, or was sent in the last 24 hours.
  await pool.query(`ALTER TABLE ai_customer_queue ADD COLUMN IF NOT EXISTS orig_text TEXT`).catch(() => {});
  const dup = await pool.query(
    `SELECT 1 FROM ai_customer_queue WHERE right(phone, 9) = right($1, 9) AND (text = $2 OR orig_text = $2)
        AND (status = 'pending' OR (status = 'sent' AND sent_at > now() - interval '24 hours')) LIMIT 1`, [p, body]);
  if (dup.rowCount) return;
  if (!template && !body.startsWith('{')) {
    const direct = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'out' AND right(regexp_replace(phone,'\\D','','g'), 9) = right($1, 9)
        AND created_at > now() - interval '24 hours' AND regexp_replace(btrim(COALESCE(body,'')), '\\s+', ' ', 'g') = regexp_replace(btrim($2), '\\s+', ' ', 'g') LIMIT 1`, [p, body])
      .catch(() => ({ rowCount: 0 }));
    if (direct.rowCount) return;
  }
  await pool.query(`INSERT INTO ai_customer_queue (phone, name, text, due_at, template, orig_text) VALUES ($1,$2,$3,$4,$5,$3)`,
    [p, name || null, body, due, template]);
}

/**
 * The words of a follow-up template (night review 9 Dec): written by the team chat, by Sheem's answers or
 * resent after WhatsApp's 24 hours, they never went through Sheikha's reply checks. 8 Dec 11:47 four customers
 * got «متى تاريخ الحفلة وكم طفل تقريباً؟». The owner's rule (8 Dec): never the kids count, age or boy/girl.
 */
export async function followUpWords(message: string, lang: 'en' | 'ar' = 'ar'): Promise<string> {
  const { noKidsCount } = await import('./sheikhaCustomer.js');
  const { cleanFollowUpMessage } = await import('../integrations/d360.js');
  // Audit 11 Dec: when the whole message was the kids-count question, a short safe line goes instead
  // (the template needs a non-empty text).
  return noKidsCount(cleanFollowUpMessage(message)) || (lang === 'en' ? 'Let me know if you need anything 💕' : 'خبريني إذا تحتاجين أي شي 💕');
}

/** Every few minutes: send what is due, then tell Marsha the real result in one short message. */
let queueBusy = false;
export async function sweepCustomerQueue(): Promise<void> {
  if (quietHours() || queueBusy) return;
  queueBusy = true;
  try { await sweepCustomerQueueOnce(); } finally { queueBusy = false; }
}

/** Owner, 9 Dec («رد عليها الحين»): send these queued rows now, even in quiet hours. Only these rows. */
export async function sendQueueNow(ids: string[]): Promise<void> {
  if (!ids.length) return;
  while (queueBusy) await new Promise((ok) => setTimeout(ok, 500));
  queueBusy = true;
  try {
    await pool.query(`UPDATE ai_customer_queue SET due_at = now() WHERE id = ANY($1::bigint[]) AND status = 'pending'`, [ids]);
    await sweepCustomerQueueOnce(ids);
  } finally { queueBusy = false; }
}

async function sweepCustomerQueueOnce(onlyIds?: string[]): Promise<void> {
  // Review 3 Dec: claim the rows first (push them 10 minutes ahead) so an overlapping sweep or a
  // second server can never send the same customer message twice.
  const due = await pool.query<{ id: string; phone: string; name: string | null; text: string; tries: number; template: boolean }>(
    `UPDATE ai_customer_queue SET due_at = now() + interval '10 minutes' WHERE id IN (
       SELECT id FROM ai_customer_queue WHERE status = 'pending' AND due_at <= now() AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY due_at LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING id, phone, name, text, tries, template`, [onlyIds ?? null]);
  if (!due.rowCount) return;
  const { sendFrom0777, sendOffer0777 } = await import('../integrations/d360.js');
  const sent: string[] = [], failed: string[] = [];
  const { blocked0777 } = await import('../integrations/d360.js');
  for (const m of due.rows) {
    let r: { ok: boolean; messageId?: string; error?: string }, body = m.text;
    // Review 12 Dec (finding 11): checked again right before the send, for rows queued before these checks existed:
    // never the owner's chat with Marsha, 0777 itself or the system number, and never a supplier.
    const sup = await pool.query(`SELECT 1 FROM ai_suppliers WHERE right(phone,9) = right($1,9) LIMIT 1`, [m.phone]).catch(() => ({ rowCount: 0 }));
    if (blocked0777(m.phone) || sup.rowCount) {
      console.warn('[customer-queue] blocked recipient, row', m.id);
      await pool.query(`UPDATE ai_customer_queue SET status = 'cancelled', last_error = 'blocked_recipient' WHERE id = $1`, [m.id]).catch(() => {});
      continue;
    }
    // Audit 30 Nov: a bad row (unreadable offer data) or a thrown send error used to stop the
    // whole batch and never count a try, so the same row blocked the queue every sweep, forever.
    // Now it counts as a failed try like any other WhatsApp refusal.
    // Owner, 2 Dec: outside the 24-hour window WhatsApp drops normal messages/photos. Don't pretend — fail now, say why.
    // Owner, 8 Dec («لازم يطرش بالتمبلت»): a plain text past the 24 hours goes as the approved follow-up template instead.
    if (!m.template && !m.text.startsWith('{"photos"') && m.text.trim() && !(await (await import('../integrations/d360.js')).inWindow24h(m.phone))) {
      const lang = /[\u0621-\u064A]/.test(m.text) ? 'ar' : 'en';
      m.text = JSON.stringify({ kind: 'follow_up', lang, name: (await import('../util/customerName.js')).customerFirstName(m.name), message: m.text.replace(/\s+/g, ' ').trim().slice(0, 900) });
      m.template = true;
      await pool.query(`UPDATE ai_customer_queue SET orig_text = COALESCE(orig_text, text), text = $2, template = true WHERE id = $1`, [m.id, m.text]).catch(() => {});
    }
    if (!m.template && !(await (await import('../integrations/d360.js')).inWindow24h(m.phone))) {
      failed.push(`• ${m.name ? m.name + ' ' : ''}${(await import('./sheikha.js')).tapNumber(m.phone)} (no message from them in 24h, so WhatsApp blocks it)`);
      await pool.query(`UPDATE ai_customer_queue SET status = 'failed', tries = tries + 1, last_error = 'no_24h_window' WHERE id = $1`, [m.id]);
      continue;
    }
    try {
      const photos = !m.template && m.text.startsWith('{"photos"') ? (JSON.parse(m.text) as { photos: string[]; text: string }) : null;
      if (photos) {
        // Owner, 8 Dec («يوم تطرش أول شي الصور وبعدين تقول»): the photos first, then the message
        // once WhatsApp has them. A retry after the photos went sends only the message.
        const { sendImage0777 } = await import('../integrations/d360.js');
        r = { ok: true };
        const shot: Array<string | undefined> = [];
        for (const u of photos.photos) {
          if (shot.length) await new Promise((ok) => setTimeout(ok, 1500));
          r = await sendImage0777(m.phone, u);
          if (!r.ok) break;
          shot.push(r.messageId);
          await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out','[photo]','agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
            [m.phone, r.messageId ?? `queue-${m.id}-${shot.length}`]).catch(() => {});
        }
        if (r.ok && photos.photos.length) {
          await pool.query(`UPDATE ai_customer_queue SET text = $2 WHERE id = $1`, [m.id, JSON.stringify({ photos: [], text: photos.text })]).catch(() => {});
          await (await import('./sheikhaCustomer.js')).waitPhotos(shot);
        }
        if (r.ok && photos.text) r = await sendFrom0777(m.phone, photos.text);
        body = `${photos.text}\n[${photos.photos.length} photo(s)]`;
      } else if (m.template) {
        const t = JSON.parse(m.text) as { kind?: string; lang: 'en' | 'ar'; name: string; offer: string; date?: string; question?: string; message?: string };
        if (t.kind === 'follow_up') {
          const { sendFollowUp0777 } = await import('../integrations/d360.js');
          const o = await sendFollowUp0777(m.phone, t.lang, t.name, await followUpWords(String(t.message ?? ''), t.lang)); r = o; body = o.text;
        } else if (t.kind === 'booking_q') {
          const { sendBookingQuestion0777 } = await import('../integrations/d360.js');
          const o = await sendBookingQuestion0777(m.phone, t.lang, t.name, String(t.date ?? ''), String(t.question ?? '')); r = o; body = o.text;
        } else { const o = await sendOffer0777(m.phone, t.lang, t.name, t.offer); r = o; body = o.text; }
      } else r = await sendFrom0777(m.phone, m.text);
    } catch (err) {
      r = { ok: false, error: (err as Error).message || 'send error' };
    }
    const who = `• ${m.name ? m.name + ' ' : ''}${(await import('./sheikha.js')).tapNumber(m.phone)}`;
    if (r.ok) {
      sent.push(who);
      await pool.query(`UPDATE ai_customer_queue SET status = 'sent', sent_at = now(), tries = tries + 1 WHERE id = $1`, [m.id]);
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [m.phone, r.messageId ?? `queue-${m.id}`, body]).catch(() => {});
    } else if (m.tries + 1 >= 4) {
      failed.push(who);
      await pool.query(`UPDATE ai_customer_queue SET status = 'failed', tries = tries + 1, last_error = $2 WHERE id = $1`, [m.id, r.error ?? '']);
    } else {
      await pool.query(`UPDATE ai_customer_queue SET tries = tries + 1, last_error = $2, due_at = $3 WHERE id = $1`, [m.id, r.error ?? '', nextSlot()]);
    }
    await new Promise((ok) => setTimeout(ok, 2500));
  }
  // Owner, 8 Dec («لا تطرش هالابديتات… ياخذ مساحة وايد»): no «Sent» lists; the team sees the chats.
  // Only what still needs a person is reported.
  if (!failed.length) return;
  const body = [
    failed.length ? `❌ Still couldn't send (${failed.length}), please message them yourself:\n${failed.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
  const { COMPANY } = await import('./sheikha.js');
  await sendWhatsAppText({ to: COMPANY, body, fromStaff: true, allowCompanyPhone: true }).catch(() => {});
}
