/**
 * Owner, 10 Dec (+971 50 800 5330 said «اليوم بكمل الدفع وباكد لك», got the link, then nothing, and nobody followed up):
 * when a customer PROMISES something (to pay, send her details, confirm), Sheikha follows up once, at the right time:
 * the time she named (the evening, the afternoon, tomorrow morning…), or 30 minutes later when she named none.
 * Skipped when she has paid since, sent a payment proof, or the team already wrote to her after the due time.
 */
import { pool } from '../db/pool.js';

export const PROMISE_RE = /(بكمل|بدفع|بادفع|أدفع|ادفع الحين|بحول|بحوّل|بسدد|بطرش|برسل|بأرسل|بارسل|باكد|بأكد|أأكد|اأكد|بأكدلك|باكدلك|بخبرج|بخبرك|برد عليج|برد عليك|بشوف وارد|بكلمكم|بفكر وارد|will (pay|send|transfer|confirm|book|let you know|get back)|i'?ll (pay|send|transfer|confirm|book|let you know|get back)|going to (pay|send|book))/i;

function dubai(d: Date) { return new Date(d.getTime() + 4 * 3600 * 1000); }
function fromDubai(y: number, m: number, day: number, h: number, min = 0) { return new Date(Date.UTC(y, m, day, h - 4, min)); }

/** When to follow up a promise said at `at`. */
export function promiseDue(text: string, at: Date): Date {
  const t = String(text ?? '');
  const d = dubai(at), y = d.getUTCFullYear(), mo = d.getUTCMonth(), da = d.getUTCDate();
  const later = (min: number) => new Date(at.getTime() + min * 60000);
  const at0 = (h: number, plusDays = 0) => fromDubai(y, mo, da + plusDays, h);
  let due: Date;
  const mins = /بعد\s*(\d+)\s*(دقيق|دقايق|min)/i.exec(t);
  const hrs = /بعد\s*(\d+)\s*(ساع|hour)/i.exec(t);
  if (mins) due = later(Number(mins[1]) + 10);
  else if (/بعد\s*ساعتين|in (2|two) hours/i.test(t)) due = later(130);
  else if (hrs) due = later(Number(hrs[1]) * 60 + 10);
  else if (/بعد\s*(ساعة|ساعه)|in an hour/i.test(t)) due = later(70);
  else if (/باجر|بكرة|بكره|tomorrow/i.test(t)) due = at0(/الصبح|الصباح|morning/i.test(t) ? 10 : /العصر|afternoon/i.test(t) ? 16 : /المسا|المساء|الليل|evening|night/i.test(t) ? 19 : 11, 1);
  else if (/المسا|المساء|بالليل|الليل|tonight|evening/i.test(t)) due = at0(19);
  else if (/العصر|afternoon/i.test(t)) due = at0(16);
  else if (/الظهر|noon/i.test(t)) due = at0(13);
  else if (/الصبح|الصباح|morning/i.test(t)) due = d.getUTCHours() < 9 ? at0(10) : at0(10, 1);
  else due = later(30);
  if (due.getTime() < at.getTime() + 20 * 60000) due = later(30);
  // Never at night: 22:00–09:30 moves to 10:00.
  const dd = dubai(due);
  if (dd.getUTCHours() >= 22) due = fromDubai(dd.getUTCFullYear(), dd.getUTCMonth(), dd.getUTCDate() + 1, 10);
  else if (dd.getUTCHours() < 9 || (dd.getUTCHours() === 9 && dd.getUTCMinutes() < 30)) due = fromDubai(dd.getUTCFullYear(), dd.getUTCMonth(), dd.getUTCDate(), 10);
  return due;
}

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= pool.query(`CREATE TABLE IF NOT EXISTS ai_promise_followups (
    msg_id TEXT PRIMARY KEY, phone TEXT NOT NULL, promise TEXT NOT NULL, said_at TIMESTAMPTZ NOT NULL, due_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', done_at TIMESTAMPTZ, note TEXT)`));

export async function sweepPromiseFollowups(): Promise<number> {
  await ensure();
  // 1) New promises from customers in the last day (never suppliers or the team).
  const fresh = await pool.query<{ id: string; phone: string; body: string; at: Date }>(`
    SELECT w.wa_message_id id, w.phone, w.body, w.created_at at FROM whatsapp_messages w
     WHERE w.direction = 'in' AND w.created_at > now() - interval '24 hours' AND COALESCE(w.line,'0777') = '0777' AND w.wa_message_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM ai_promise_followups p WHERE p.msg_id = w.wa_message_id)
       AND NOT EXISTS (SELECT 1 FROM ai_suppliers s WHERE right(s.phone,9) = right(w.phone,9))
       AND NOT EXISTS (SELECT 1 FROM team_members t WHERE right(regexp_replace(t.phone,'\\D','','g'),9) = right(w.phone,9))`).catch(() => ({ rows: [] as { id: string; phone: string; body: string; at: Date }[] }));
  for (const m of fresh.rows) {
    if (!PROMISE_RE.test(m.body ?? '')) continue;
    // One open promise per customer: a newer promise replaces the older one.
    await pool.query(`UPDATE ai_promise_followups SET status = 'replaced', done_at = now() WHERE right(phone,9) = right($1,9) AND status = 'pending'`, [m.phone]).catch(() => {});
    await pool.query(`INSERT INTO ai_promise_followups (msg_id, phone, promise, said_at, due_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [m.id, m.phone, String(m.body).slice(0, 300), m.at, promiseDue(m.body, new Date(m.at))]).catch(() => {});
  }
  // 2) Due ones.
  const due = await pool.query<{ msg_id: string; phone: string; promise: string; said_at: Date; due_at: Date }>(
    `SELECT msg_id, phone, promise, said_at, due_at FROM ai_promise_followups WHERE status = 'pending' AND due_at <= now() ORDER BY due_at LIMIT 5`).catch(() => ({ rows: [] as any[] }));
  let n = 0;
  for (const p of due.rows) {
    const close = (status: string, note = '') => pool.query(`UPDATE ai_promise_followups SET status = $2, done_at = now(), note = $3 WHERE msg_id = $1`, [p.msg_id, status, note]).catch(() => {});
    const h = dubai(new Date()).getUTCHours();
    if (h < 9 || h >= 22) continue;
    if (new Date(p.due_at).getTime() < Date.now() - 6 * 3600 * 1000) { await close('expired'); continue; }
    // Paid since the promise?
    const paid = await pool.query(`SELECT 1 FROM customers c JOIN orders o ON o.customer_id = c.id
        WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = right($1,9) AND o.status IN ('paid','partially_refunded') AND o.updated_at > $2
      UNION ALL SELECT 1 FROM customers c JOIN events e ON e.customer_id = c.id JOIN finance_receipts f ON f.event_id = e.id
        WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = right($1,9) AND f.created_at > $2 LIMIT 1`, [p.phone, p.said_at]).catch(() => ({ rowCount: 0 }));
    if (paid.rowCount) { await close('done', 'paid'); continue; }
    // A proof (photo / document) after the promise: the team checks it, no reminder.
    const proof = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'in' AND created_at > $2
        AND (body ~* '^\\[(photo|image|document|file)' OR body ~* 'receipt|حولت|دفعت|paid|transferred') LIMIT 1`, [p.phone, p.said_at]).catch(() => ({ rowCount: 0 }));
    if (proof.rowCount) { await close('done', 'proof sent'); continue; }
    // The team wrote to her after the due time: they are on it.
    const team = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'out' AND sent_by = 'staff' AND created_at > $2 LIMIT 1`, [p.phone, p.due_at]).catch(() => ({ rowCount: 0 }));
    if (team.rowCount) { await close('done', 'team wrote'); continue; }
    const { inWindow24h } = await import('../integrations/d360.js');
    if (!(await inWindow24h(p.phone))) { await close('skipped', 'outside 24h'); continue; }
    const { replyOnRequest } = await import('./sheikhaCustomer.js');
    const r = await replyOnRequest(p.phone, `FOLLOW-UP (owner, 10 Dec): earlier she said «${p.promise}» and has not done it yet. Write ONE short, warm reminder in her language: what is still missing (her booking details and/or the payment), and if we sent her a payment link, paste that same link again. No pressure and no urgency, EXCEPT (owner, 10 Dec): if her party date (from the chat) is in 3 days or less, add one short line with the real number of days left, e.g. «باقي على الحفلة يومين بس 🌸 نحتاج التأكيد اليوم عشان نقدر نجهز لج الحفلة» / "Only 2 days left until the party 🌸 we need the confirmation today so we can prepare it for you". No questions about the party.`).catch((e) => ({ ok: false, error: (e as Error).message }));
    await close(r.ok ? 'sent' : 'failed', r.ok ? '' : String((r as { error?: string }).error ?? ''));
    if (r.ok) n++;
  }
  return n;
}
