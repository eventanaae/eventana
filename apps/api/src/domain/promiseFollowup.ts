/**
 * Owner, 10 Dec (+971 50 800 5330 said «اليوم بكمل الدفع وباكد لك», got the link, then nothing, and nobody followed up):
 * when a customer PROMISES something (to pay, send her details, confirm), Sheikha follows up once, at the right time:
 * the time she named (the evening, the afternoon, tomorrow morning…), or 30 minutes later when she named none.
 * Skipped when she has paid since, sent a payment proof, or the team already wrote to her after the due time.
 */
import { pool } from '../db/pool.js';

// Audit 11 Dec: the Arabic verbs must be whole words (an object ending like «لج/ه» is fine, an optional «و/ف» before),
// so «الباكدج» no longer matches «باكد», «بشوفكم» no longer matches «بشوف», «بفكرة» no longer matches «بفكر».
const PROMISE_AR = 'بكمل|بدفع|بادفع|أدفع|ادفع الحين|بحول|بحوّل|بسدد|بطرش|برسل|بأرسل|بارسل|باكد|بأكد|أأكد|اأكد|بأكدلك|باكدلك|بخبرج|بخبرك|برد عليج|برد عليك|ارد عليج|ارد عليك|أرد عليج|أرد عليك|برجع لج|برجع لك|ارجع لج|ارجع لك|بعبي|بعبيها|الاسبوع الياي|الأسبوع الياي|الاسبوع الجاي|الأسبوع الجاي|بشوف وارد|بكلمكم|بفكر وارد|بشوف|بجوف|بفكر|بنفكر|بنشوف|بنتواصل|بتواصل|بحجز|بنحجز|بنأكد|بنكمل|بخبركم';
const PROMISE_EN = "let you know|get back|will (pay|send|transfer|confirm|book|review|check)|i'?ll (pay|send|transfer|confirm|book|review|check|think)|going to (pay|send|book)|will think|think about it|discuss (it )?with";
export const PROMISE_RE = new RegExp(`(?<!\\p{L})[وف]?(?:${PROMISE_AR})(?:ه|ها|هم|ج|ك|لج|لك|له|لها)?(?!\\p{L})|(?:${PROMISE_EN})`, 'iu');
/** Audit 11 Dec: a message that is one question («بحجز التاريخ؟») is not a promise. */
export function isPromise(text: string): boolean {
  const t = String(text ?? '').trim();
  if (/[?؟]$/.test(t) && !/[.!\n،]/.test(t.slice(0, -1))) return false;
  return PROMISE_RE.test(t);
}

/** Owner, 10 Dec: we sent her the info sheet or the link and she answered «حاضر / تمام / اوكي»: that means she will fill it. */
export const ACK_RE = /^\s*(حاضر|حاضرين|تمام|تمام قلبي|تمام حبيبتي|اوكي|أوكي|اوك|ok|okay|okey|sure|ان شاء الله|إن شاء الله|انشالله|ابشري|ابشر|زين|اوكيه|ok dear|okay dear|sure dear|yes|ايه|اي|هيه)\s*[.!🤍❤️💕🌸👍🏻]*\s*$/i;
// Audit 11 Dec (…4844: her «تمام» after OUR «3,399 درهم… خليني أشوف وبرد عليج» became HER promise): only the info sheet
// and payment links count, never any price or package word.
export const SHEET_OR_LINK_RE = /عشان نثبت لج الحجز|ممكن تعبين|We will need the below|need the below informations|Your Name:|الاسم الثنائي|pay\.ziina\.com|\?offer=|eventanauae\.com|checkout/i;
/** Our own promise in our last message («خليني أشوف وبرد عليج»): her «تمام» answers that, it is not hers. */
export const OUR_PROMISE_RE = /خليني\s*(أشوف|اشوف|أتأكد|اتأكد|أشيك|اشيك)|بشوف وبرد|برد عليج|بنرد عليج|let me (check|see|confirm)|i'?ll get back|we'?ll get back/i;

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
  const days = /بعد\s*(\d+)\s*(يوم|ايام|أيام|days?)/i.exec(t);
  // Owner, 10 Dec: «الأسبوع الياي / بعد أسبوع» → a week later; «بعد كم يوم» → 3 days; «بعد يومين» → 2 days.
  if (/(الاسبوع|الأسبوع|الإسبوع)\s*(الياي|الجاي|القادم|اللي بعده)|بعد\s*(اسبوع|أسبوع)|next week|in a week/i.test(t)) due = later(7 * 24 * 60);
  else if (days) due = later(Number(days[1]) * 24 * 60);
  else if (/بعد\s*يومين|in (2|two) days/i.test(t)) due = later(2 * 24 * 60);
  else if (/بعد\s*(كم|كذا)\s*(من\s*)?(يوم|ايام|أيام)|in a few days|few days/i.test(t)) due = later(3 * 24 * 60);
  else if (mins) due = later(Number(mins[1]) + 10);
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
export const ensurePromiseTable = () => ensure();
const ensure = (): Promise<unknown> => (ready ??= pool.query(`CREATE TABLE IF NOT EXISTS ai_promise_followups (
    msg_id TEXT PRIMARY KEY, phone TEXT NOT NULL, promise TEXT NOT NULL, said_at TIMESTAMPTZ NOT NULL, due_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', done_at TIMESTAMPTZ, note TEXT)`));

export async function sweepPromiseFollowups(): Promise<number> {
  await ensure();
  // 1) New promises from customers in the last day (never suppliers or the team).
  const fresh = await pool.query<{ id: string; phone: string; body: string; at: Date }>(`
    SELECT w.wa_message_id id, w.phone, w.body, w.created_at at FROM whatsapp_messages w
     WHERE w.direction = 'in' AND w.created_at > now() - interval '24 hours' AND COALESCE(w.line,'0777') = '0777' AND w.wa_message_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM ai_promise_followups p WHERE p.msg_id = w.wa_message_id)
       -- Night check 10 Dec: the owner's and the system numbers got promise rows.
       AND right(w.phone,9) NOT IN ('564500777','566069616','564534077')
       AND NOT EXISTS (SELECT 1 FROM ai_suppliers s WHERE right(s.phone,9) = right(w.phone,9))
       AND NOT EXISTS (SELECT 1 FROM team_members t WHERE right(regexp_replace(t.phone,'\\D','','g'),9) = right(w.phone,9))`).catch(() => ({ rows: [] as { id: string; phone: string; body: string; at: Date }[] }));
  for (const m of fresh.rows) {
    let promise = isPromise(m.body ?? '');
    let dueAt = promise ? promiseDue(m.body, new Date(m.at)) : null;
    if (!promise && ACK_RE.test(m.body ?? '')) {
      // «حاضر» right after our info sheet / link (within 3 hours): she will fill it → reminder 2 hours later.
      const prev = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'out'
          AND created_at < $2 AND created_at > $2::timestamptz - interval '3 hours' AND COALESCE(body,'') NOT IN ('', '[photo]') ORDER BY created_at DESC LIMIT 1`, [m.phone, m.at]).catch(() => ({ rows: [] as { body: string }[] }));
      if (prev.rows[0] && SHEET_OR_LINK_RE.test(prev.rows[0].body) && !OUR_PROMISE_RE.test(prev.rows[0].body)) {
        promise = true;
        dueAt = promiseDue('بعد ساعتين', new Date(m.at));
      }
    }
    if (!promise || !dueAt) continue;
    // One open promise per customer: a newer promise replaces the older one.
    await pool.query(`UPDATE ai_promise_followups SET status = 'replaced', done_at = now() WHERE right(phone,9) = right($1,9) AND status = 'pending'`, [m.phone]).catch(() => {});
    await pool.query(`INSERT INTO ai_promise_followups (msg_id, phone, promise, said_at, due_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [m.id, m.phone, String(m.body).slice(0, 300), m.at, dueAt]).catch(() => {});
  }
  // The promise she said LAST is the one that counts (owner, 10 Dec: Khawla's earlier «تمام» replaced her later
  // «الأسبوع الياي»). Revive the latest one if an older one replaced it, and close every older pending one.
  await pool.query(`UPDATE ai_promise_followups p SET status = 'pending', done_at = NULL WHERE status = 'replaced' AND said_at > now() - interval '2 days'
      AND NOT EXISTS (SELECT 1 FROM ai_promise_followups q WHERE right(q.phone,9) = right(p.phone,9) AND q.said_at > p.said_at)`).catch(() => {});
  await pool.query(`UPDATE ai_promise_followups p SET status = 'replaced', done_at = now() WHERE status = 'pending'
      AND EXISTS (SELECT 1 FROM ai_promise_followups q WHERE right(q.phone,9) = right(p.phone,9) AND q.said_at > p.said_at)`).catch(() => {});
  // 2) Due ones.
  const due = await pool.query<{ msg_id: string; phone: string; promise: string; said_at: Date; due_at: Date }>(
    `SELECT msg_id, phone, promise, said_at, due_at FROM ai_promise_followups WHERE status = 'pending' AND due_at <= now() ORDER BY due_at LIMIT 20`).catch(() => ({ rows: [] as any[] }));
  let n = 0;
  for (const p of due.rows) {
    const close = (status: string, note = '') => pool.query(`UPDATE ai_promise_followups SET status = $2, done_at = now(), note = $3 WHERE msg_id = $1`, [p.msg_id, status, note]).catch(() => {});
    const hd = dubai(new Date()), hm = hd.getUTCHours() * 60 + hd.getUTCMinutes();
    if (hm < 9 * 60 + 30 || hm >= 22 * 60) continue;
    // Audit 11 Dec (…9977 closed as expired at 3.5 h+ late, nobody told): a late follow-up still goes (the checks below
    // stop it when she paid, wrote again or the team answered); only one more than 2 days late is closed, with a note.
    if (new Date(p.due_at).getTime() < Date.now() - 48 * 3600 * 1000) { await close('expired', 'more than 2 days late'); continue; }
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
    // She wrote again since (sent her details, asked something…): the chat moved on, no reminder.
    const again = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'in' AND created_at > $2::timestamptz + interval '1 minute' LIMIT 1`, [p.phone, p.said_at]).catch(() => ({ rowCount: 0 }));
    if (again.rowCount) { await close('done', 'she wrote again'); continue; }
    // The team wrote to her since the promise: they are on it.
    const team = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND direction = 'out' AND sent_by = 'staff' AND created_at > $2::timestamptz + interval '10 minutes' LIMIT 1`, [p.phone, p.said_at]).catch(() => ({ rowCount: 0 }));
    if (team.rowCount) { await close('done', 'team wrote'); continue; }
    // Review 10 Dec: at most one promise reminder per customer per Dubai day.
    const today = await pool.query(`SELECT 1 FROM ai_promise_followups WHERE right(phone,9) = right($1,9) AND status = 'sent' AND msg_id <> $2
        AND (done_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date LIMIT 1`, [p.phone, p.msg_id]).catch(() => ({ rowCount: 0 }));
    if (today.rowCount) { await close('done', 'already reminded today'); continue; }
    const { inWindow24h } = await import('../integrations/d360.js');
    if (!(await inWindow24h(p.phone))) {
      // A reminder days later (next week…) is past WhatsApp's 24 hours: send it as the approved follow-up template.
      const { sendFollowUp0777 } = await import('../integrations/d360.js');
      const ar = /[\u0600-\u06FF]/.test(p.promise);
      const nm = await pool.query<{ name: string }>(`SELECT name FROM customers WHERE right(regexp_replace(phone,'\\D','','g'),9) = right($1,9) AND name IS NOT NULL LIMIT 1`, [p.phone]).catch(() => ({ rows: [] as { name: string }[] }));
      const o = await sendFollowUp0777(p.phone, ar ? 'ar' : 'en', String(nm.rows[0]?.name ?? '').split(' ')[0] ?? '',
        ar ? 'حابين نذكرج بحجز حفلتج 🌸 إذا جاهزة طرشي لنا وبنثبت لج الموعد 💕' : 'Just a gentle reminder about your party booking 🌸 Whenever you are ready, message us and we will confirm your date 💕');
      if (o.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
        [p.phone, o.messageId ?? `promise-${p.msg_id}`, o.text]).catch(() => {});
      await close(o.ok ? 'sent' : 'failed', o.ok ? 'template' : String(o.error ?? ''));
      if (o.ok) n++;
      continue;
    }
    const { replyOnRequest } = await import('./sheikhaCustomer.js');
    const r = await replyOnRequest(p.phone, `FOLLOW-UP (owner, 10 Dec): earlier she said «${p.promise}» and has not done it yet. Write ONE short, warm reminder in her language: what is still missing (her booking details and/or the payment), and if we sent her a payment link, paste that same link again. No pressure and no urgency, EXCEPT (owner, 10 Dec): if her party date (from the chat) is in 3 days or less, add one short line with the real number of days left, e.g. «باقي على الحفلة يومين بس 🌸 نحتاج التأكيد اليوم عشان نقدر نجهز لج الحفلة» / "Only 2 days left until the party 🌸 we need the confirmation today so we can prepare it for you". No questions about the party.`, { since: p.due_at }).catch((e) => ({ ok: false, error: (e as Error).message }));
    await close(r.ok ? 'sent' : 'failed', r.ok ? '' : String((r as { error?: string }).error ?? ''));
    if (r.ok) n++;
  }
  return n;
}

/**
 * Owner, 10 Dec (+971 50 988 2011 got her prices at 9:49 AM and nobody followed up): a customer who got prices
 * from us and went quiet gets ONE short, warm line 3 hours later (no long message, no list): «عجبتج الأغراض ولا
 * تبين شي ثاني؟». Only inside 9:30 AM–10 PM, never after she paid, never for the team, suppliers or our numbers.
 */
export const QUIET_QUOTE_AR = 'هلا حبيبتي 💕 عجبتج الأغراض ولا تبين شي ثاني؟';
export const QUIET_QUOTE_EN = 'Hi dear 💕 Did you like the options, or would you like anything else?';
export async function sweepQuietQuotes(): Promise<number> {
  const h = dubai(new Date());
  const mins = h.getUTCHours() * 60 + h.getUTCMinutes();
  if (mins < 9 * 60 + 30 || mins >= 22 * 60) return 0;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_quiet_quote (msg_id TEXT PRIMARY KEY, phone TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_silent_offers (phone9 TEXT PRIMARY KEY, phone TEXT NOT NULL, lang TEXT, ok BOOLEAN, error TEXT, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  const rows = await pool.query<{ id: string; phone: string; at: Date }>(`
    SELECT DISTINCT ON (right(w.phone,9)) w.wa_message_id id, w.phone, w.created_at at FROM whatsapp_messages w
     WHERE COALESCE(w.line,'0777') = '0777' AND w.direction = 'out' AND w.wa_message_id IS NOT NULL
       AND w.created_at BETWEEN now() - interval '20 hours' AND now() - interval '3 hours'
       AND w.body ~* '([0-9][0-9,]{2,}\\s*(درهم|aed))|(aed\\s*[0-9][0-9,]{2,})'
       AND right(w.phone,9) NOT IN ('564500777','566069616','564534077')
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages n WHERE right(n.phone,9) = right(w.phone,9) AND n.created_at > w.created_at AND COALESCE(n.body,'') <> '')
       AND EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(i.phone,9) = right(w.phone,9) AND i.direction = 'in' AND i.created_at > now() - interval '3 days')
       AND NOT EXISTS (SELECT 1 FROM ai_quiet_quote q WHERE right(q.phone,9) = right(w.phone,9) AND q.created_at > now() - interval '3 days')
       AND NOT EXISTS (SELECT 1 FROM ai_promise_followups p WHERE right(p.phone,9) = right(w.phone,9) AND p.status = 'pending')
       AND NOT EXISTS (SELECT 1 FROM ai_suppliers s WHERE right(s.phone,9) = right(w.phone,9))
       AND NOT EXISTS (SELECT 1 FROM team_members t WHERE right(regexp_replace(t.phone,'\\D','','g'),9) = right(w.phone,9))
       AND NOT EXISTS (SELECT 1 FROM customers c JOIN orders o ON o.customer_id = c.id
             WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = right(w.phone,9) AND o.status IN ('paid','partially_refunded') AND o.updated_at > now() - interval '7 days')
       -- Review 12 Dec (finding 31): only a price we sent IN REPLY to her (she wrote in the 30 minutes before it), never
       -- our own silent / package offer; never on top of an offer she got after her last message; and only while her
       -- 24 hours are open, so it is never turned into a template.
       AND EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(i.phone,9) = right(w.phone,9) AND i.direction = 'in'
             AND i.created_at BETWEEN w.created_at - interval '30 minutes' AND w.created_at)
       AND EXISTS (SELECT 1 FROM whatsapp_messages i WHERE right(i.phone,9) = right(w.phone,9) AND i.direction = 'in' AND i.line = '0777' AND i.created_at > now() - interval '23 hours')
       AND COALESCE(w.body,'') !~* '(3,?499|عرض|offer|valid for 24|لمدة 24)'
       AND NOT EXISTS (SELECT 1 FROM ai_silent_offers so WHERE so.phone9 = right(w.phone,9)
             AND so.sent_at > COALESCE((SELECT max(i.created_at) FROM whatsapp_messages i WHERE right(i.phone,9) = right(w.phone,9) AND i.direction = 'in'), '-infinity'::timestamptz))
     ORDER BY right(w.phone,9), w.created_at DESC LIMIT 5`).catch(() => ({ rows: [] as { id: string; phone: string; at: Date }[] }));
  const { isInternal } = await import('./sheikhaCustomer.js');
  const { queueCustomer } = await import('./customerQueue.js');
  let n = 0;
  for (const r of rows.rows) {
    if (await isInternal(r.phone).catch(() => true)) continue;
    const claim = await pool.query(`INSERT INTO ai_quiet_quote (msg_id, phone) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING msg_id`, [r.id, r.phone]).catch(() => ({ rowCount: 0 }));
    if (!claim.rowCount) continue;
    // Review 12 Dec (finding 30): her language from all her recent words (placeholders like «[photo]» or a voice-note
    // line say nothing) and, failing that, the language we already talk to her in.
    const ins = await pool.query<{ body: string; dir: string }>(`SELECT body, direction dir FROM whatsapp_messages WHERE right(phone,9) = right($1,9) AND COALESCE(body,'') <> ''
        AND created_at > now() - interval '3 days' ORDER BY created_at DESC LIMIT 40`, [r.phone]).catch(() => ({ rows: [] as { body: string; dir: string }[] }));
    const herBodies = ins.rows.filter((x) => x.dir === 'in').map((x) => x.body);
    const wroteArabic = herBodies.some((b) => /[\u0621-\u064A]/.test(String(b).replace(/\[[^\]]*\]|🎤\s*Voice note:/gi, ' ')));
    const ourLast = ins.rows.find((x) => x.dir === 'out' && x.body !== '[photo]');
    const { offerLang } = await import('./silentOffer.js');
    const ar = offerLang(wroteArabic, herBodies, '', ourLast ? /[\u0621-\u064A]/.test(ourLast.body) : null) === 'ar';
    await queueCustomer(r.phone, '', ar ? QUIET_QUOTE_AR : QUIET_QUOTE_EN, new Date()).catch(() => {});
    n++;
  }
  return n;
}
