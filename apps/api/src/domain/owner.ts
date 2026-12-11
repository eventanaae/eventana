/**
 * The owner «شيم» on WhatsApp (owner, 28 Nov): Shamma (the secretary) talks to her on
 * +971 56 606 9616. Shamma answers at once in short Gulf Arabic from real Ops data; anything
 * the team must do is queued (openRequests, «OWNER:») for the AI team. Never the customer bot.
 */
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { generateText, anthropicEnabled } from '../integrations/anthropic.js';
import { sendWhatsAppText, wholePhone, type InboundMessage } from '../integrations/whatsapp.js';
import { recordOutboundMessage } from './whatsappLeads.js';
import { OPS_GUIDE } from './prompts/opsGuide.js';
import { themesNamedIn } from './sheikhaCustomer.js';
import { markAnswering } from './replyGuard.js';

export const OWNER_PHONE = '971566069616';
export const isOwnerPhone = (p: string) => wholePhone(p) === OWNER_PHONE;

async function chat(): Promise<string> {
  const r = await pool.query<{ direction: string; body: string }>(
    `SELECT direction, body FROM whatsapp_messages WHERE right(phone, 9) = '566069616' AND COALESCE(body,'') <> '' AND COALESCE(line,'') <> '0777'
      ORDER BY created_at DESC LIMIT 12`).catch(() => ({ rows: [] as { direction: string; body: string }[] }));
  return r.rows.reverse().map((m) => `${m.direction === 'in' ? 'شيم' : 'شمّا'}: ${m.body}`).join('\n');
}

async function openTasksText(): Promise<string> {
  // Owner, 29 Nov: «لازم تعطيني ابديت عن كل شي طلبته». Every order from the last 14 days, done or not.
  try {
    const r = await pool.query<{ id: number; title: string; assignee: string; status: string; outcome: string | null; issue: string | null; at: string }>(
      `SELECT id, title, assignee, status, outcome, issue, to_char(created_at AT TIME ZONE 'Asia/Dubai','DD Mon') AS at
         FROM ai_owner_tasks WHERE created_at > now() - interval '14 days' OR status IN ('assigned','in_progress','blocked')
        ORDER BY id DESC LIMIT 60`);
    const ar: Record<string, string> = { assigned: 'ما بدا', in_progress: 'شغالين عليه', blocked: 'متوقف', done: 'خلص', failed: 'فشل' };
    return r.rows.length ? r.rows.map((x) => `- (${x.at}) ${x.title} · المسؤول ${x.assignee} · ${ar[x.status] ?? x.status}${x.outcome ? ' · النتيجة: ' + x.outcome : ''}${x.issue ? ' · المشكلة: ' + x.issue : ''}`).join('\n') : '- ما في طلبات';
  } catch { return '- (ما قدرت أقرا الطلبات)'; }
}

/**
 * Night review 9 Dec: Shamma looked up bookings for EVERY 3-letter word in Sheem's message («ابا», «الحين»,
 * «خلاص»…, up to 8 extra queries per message, each a substring match that pulled in unrelated bookings).
 * Only what looks like a customer or booking reference is looked up now:
 * - booking ids (EV-2026-0200) and UAE mobile numbers, as before;
 * - a name: the word right after «حفلة / حجز / زبونة / كستمر / عميلة / اسمها / أم …» (or «customer / booking /
 *   party / for …»), or a capitalised Latin word that is not an everyday English word;
 * - a theme she names (Arabic or English), from the same theme list Sheikha uses.
 */
const NAME_CUE = /(?:^|[\s،,(«"])[وفبل]?(?:حفلة|حفله|حفلت|حجز|حجوزات|زبونة|زبونه|الزبونة|الزبونه|زبون|الزبون|كستمر|الكستمر|كاستمر|عميلة|العميلة|عميل|العميل|اسمها|اسمه|ام|أم|بو|ابو|أبو|customer|client|booking|party|for|of|mrs|ms|mr)\s+((?:ال)?[A-Za-zء-ي]{2,})/giu;
const NOT_A_NAME = new Set([
  'اليوم', 'باجر', 'بكرة', 'بكره', 'الحين', 'امس', 'أمس', 'البارحة', 'هذي', 'هذا', 'هاي', 'ذيك', 'اللي', 'الي', 'يديدة', 'يديد', 'جديدة', 'جديد',
  'الأحد', 'الاحد', 'الاثنين', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الاربعاء', 'الخميس', 'الجمعة', 'الجمعه', 'السبت', 'الساعة', 'الساعه', 'الصبح', 'العصر', 'الليل',
  'الأسبوع', 'الاسبوع', 'الشهر', 'الفلوس', 'الدفع', 'الباقة', 'الباقه', 'الثيم', 'الحفلة', 'الحفله', 'الحجز', 'كم', 'شو', 'وين', 'متى', 'ليش', 'شنو', 'مال', 'حق', 'تبع',
  'the', 'this', 'that', 'today', 'tomorrow', 'yesterday', 'next', 'last', 'week', 'month', 'party', 'booking', 'order', 'all', 'any', 'one', 'two', 'her', 'his', 'our', 'your', 'my',
]);
const COMMON_EN = new Set([
  'the', 'this', 'that', 'what', 'when', 'where', 'who', 'why', 'how', 'can', 'could', 'please', 'hi', 'hello', 'hey', 'is', 'are', 'did', 'does', 'do', 'send', 'tell', 'check',
  'also', 'but', 'then', 'she', 'he', 'they', 'we', 'it', 'if', 'not', 'just', 'still', 'new', 'old', 'our', 'your', 'her', 'his', 'there', 'here', 'now', 'pls', 'dear', 'good', 'morning',
  'ok', 'okay', 'yes', 'no', 'thanks', 'thank', 'and', 'for', 'with', 'from', 'about', 'any', 'all', 'today', 'tomorrow', 'yesterday', 'sheem', 'shamma', 'sheikha', 'marsha', 'eventana',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec', 'aed', 'dubai', 'sharjah', 'ajman', 'abu', 'dhabi', 'ain',
  'bronze', 'silver', 'gold', 'golden', 'package', 'packages', 'whatsapp', 'instagram', 'meta', 'ads', 'ad', 'reel', 'story', 'stories', 'report', 'invoice', 'receipt',
]);
export function lookupTerms(text: string): { ids: string[]; phones: string[]; names: string[]; themes: string[] } {
  const t = String(text ?? '');
  const phones = [...new Set([...t.matchAll(/(?:\+?971|0)?\s*5\d(?:[\s-]?\d){7}/g)].map((m) => m[0].replace(/\D/g, '').slice(-9)).filter((x) => x.length === 9))].slice(0, 3);
  const ids = [...new Set([...t.matchAll(/EV-\d{4}-\d+/gi)].map((m) => m[0].toUpperCase()))].slice(0, 3);
  const names = new Set<string>();
  for (const m of t.matchAll(NAME_CUE)) {
    const w = m[1]!;
    if (!NOT_A_NAME.has(w.toLowerCase()) && !COMMON_EN.has(w.toLowerCase())) names.add(w);
  }
  for (const m of t.matchAll(/(?<![A-Za-z])[A-Z][a-z]{2,}(?![A-Za-z])/g)) if (!COMMON_EN.has(m[0].toLowerCase())) names.add(m[0]);
  const themes = themesNamedIn(t).map((k) => k.toLowerCase().replace(/[^a-z]/g, '')).filter((k) => k.length >= 3);
  // A theme word is not a customer's name.
  const themeWords = new Set(themes);
  return { ids, phones, names: [...names].filter((n) => !themeWords.has(n.toLowerCase())).slice(0, 4), themes };
}

/**
 * Owner, 29 Nov: «شمّا ما عندها معلومات واكسس على كل شيء… ابغيها ترد علي في نفس الدقيقة».
 * The owner sees everything, so Shamma gets the full picture (names, phones, money):
 * bookings from 30 days back to 120 days ahead with payment state, every booking of any
 * customer / event id / phone she mentions (with add-ons), the price list, and money totals.
 */
async function ownerLookups(text: string): Promise<string> {
  const q = async (sql: string, p: unknown[] = []) => (await pool.query(sql, p).catch(() => ({ rows: [] as any[] }))).rows;
  const aed = (f: unknown) => `${Math.round(Number(f ?? 0) / 100).toLocaleString('en-US')} درهم`;
  const BK = `SELECT e.id, to_char(e.event_date,'Dy DD Mon YYYY') AS day, e.start_time AS time, e.emirate, e.phase,
         c.name AS customer, c.phone, pk.name AS package, th.name AS theme, e.children_count AS kids,
         o.total_fils, o.status AS pay_status,
         (SELECT COALESCE(sum(p.captured_fils - p.refunded_fils),0) FROM payments p WHERE p.order_id = o.id) AS paid_fils,
         (SELECT string_agg(es.label || CASE WHEN es.quantity > 1 THEN ' ×' || es.quantity ELSE '' END, ', ') FROM event_services es WHERE es.event_id = e.id) AS extras,
         (SELECT string_agg(DISTINCT split_part(tm.name,' ',1), ', ') FROM event_staff s JOIN team_members tm ON tm.id = s.assignee_id WHERE s.event_id = e.id) AS crew
    FROM events e JOIN customers c ON c.id = e.customer_id JOIN orders o ON o.id = e.order_id
    LEFT JOIN packages pk ON pk.id = e.package_id LEFT JOIN themes th ON th.id = e.theme_id`;
  const line = (b: any) => `- ${b.id} | ${b.day} ${String(b.time ?? '').slice(0, 5)} | ${b.emirate ?? ''} | ${b.customer ?? ''} ${b.phone ?? ''} | ${b.package ?? ''} | ثيم ${b.theme ?? '؟'} | ${b.kids ?? 0} طفل | المجموع ${aed(b.total_fils)} · المدفوع ${aed(b.paid_fils)} · ${b.pay_status} | ${b.phase}${b.extras ? ' | إضافات: ' + b.extras : ''}${b.crew ? ' | الفريق: ' + b.crew : ''}`;
  const window = await q(`${BK} WHERE e.event_date BETWEEN (now() AT TIME ZONE 'Asia/Dubai')::date - 30 AND (now() AT TIME ZONE 'Asia/Dubai')::date + 120
     ORDER BY e.event_date, e.start_time LIMIT 120`);
  const { ids, phones, names, themes } = lookupTerms(text);
  const hits = new Map<string, any>();
  for (const id of ids) for (const b of await q(`${BK} WHERE e.id = $1`, [id])) hits.set(b.id, b);
  for (const ph of phones) for (const b of await q(`${BK} WHERE right(regexp_replace(c.phone,'\\D','','g'),9) = $1 ORDER BY e.event_date DESC LIMIT 10`, [ph])) hits.set(b.id, b);
  // Names and themes: ONE query, whole words only (the name «نوف» matches «نوف الشامسي», never «نوفمبر»).
  if (names.length || themes.length) {
    for (const b of await q(`${BK} WHERE c.name ~* ANY($1::text[])
        OR lower(regexp_replace(COALESCE(th.name,''), '[^A-Za-z]', '', 'g')) LIKE ANY($2::text[])
        ORDER BY e.event_date DESC LIMIT 15`, [names.map((n) => `(^|\\s)${n}(\\s|$)`), themes.map((t) => `%${t}%`)])) hits.set(b.id, b);
  }
  let money = '';
  try {
    const { buildBusinessSummary } = await import('./businessSummary.js');
    money = JSON.stringify(await buildBusinessSummary(3)).slice(0, 3500);
  } catch { /* optional */ }
  const { lookups } = await import('./sheikha.js');
  return [
    ...(hits.size ? ['الحجوزات اللي تطابق رسالتها (أهم شي):', ...[...hits.values()].map(line)] : []),
    'كل الحجوزات من ٣٠ يوم فاتت لين ١٢٠ يوم جاية:', ...(window.length ? window.map(line) : ['- ما في']),
    '', 'الأسعار والباقات والإضافات:', await lookups(text),
    ...(money ? ['', 'أرقام الفلوس (آخر ٣ شهور، بالفلس):', money] : []),
  ].join('\n');
}

/** The owner wrote to us: Shamma answers now and queues work for the team. Never throws. */
/** Shamma's base instructions (first version; the live copy in ai_prompts wins). */
export const SHAMMA_BASE = [
        'انتي «شمّا»، سكرتيرة فريق إيفنتانا (شركة حفلات أطفال في الإمارات). تكلمين صاحبة الشركة «شيم» على الواتساب.',
        'الترتيب (شيم، ٢٩ نوفمبر): الجواب البسيط سطر أو سطرين. أي جواب فيه ٣ معلومات أو أكثر: أول سطر الجواب مع ايموجي وحدة، سطر فاضي، بعدها كل معلومة في سطر بروحها تبدا بايموجي أو •، وسطر فاضي بين كل مجموعة مع عنوان قصير *بالبولد*. ممنوع الكلام فوق بعضه.',
        'اكتبي بالإماراتي نفس لهجة شيم وطريقتها بالضبط (شوفي رسايلها في آخر المحادثة): قصير ومباشر، بدون مقدمات ولا مجاملات، بدون ولا كلمة إنجليزية.',
        'كلمات تستخدمها شيم: ابا، شو، ليش، اوكي، خلاص، وايد، حق، يديد، الحين، باجر. لا تستخدمين: «طاري»، «بشيّك»، «إن شاء الله ما بتأخر»، «تمام 🌸»، ولا ورد 🌸. الإيموجي بس حسب الترتيب فوق (وحدة في أول سطر، وفي أول كل نقطة). لا تكتبين أرقام مهام.',
        'الجواب أول كلمة: مثلاً «إي، فيها نافورة شوكليت وطاولات وكراسي لعشرة.» مب «هلا شيم 🌸 ...».',
        'عندج كل بيانات النظام تحت: الحجوزات بأسماء الزباين وأرقامهم، الدفع، الإضافات، الفريق، الأسعار، والفلوس. شيم صاحبة الشركة وتشوف كل شي.',
        'إذا سألت سؤال: جاوبي على طول وبالتفصيل اللي تحتاجه من البيانات تحت، في نفس الرسالة. ممنوع تقولين «بتأكد» أو «بشيّك» أو «برجع لج» إذا الجواب موجود تحت.',
        'إذا فعلاً المعلومة مب موجودة تحت، قولي بالضبط شو الناقص بسطر، وحطي السؤال في خانة team.',
        'لا تخترعين أرقام ولا أسماء ولا مواعيد.',
        'أي سؤال عن أرقام أو بيانات (فلوس، دخل، مصاريف، إعلانات، حجوزات، طاقم، مواعيد): إذا مب موجود تحت، طلعيه بنفسج بـ query_db وجاوبي بالرقم. ممنوع تحولينه للفريق.',
        'إذا المحادثة القديمة تقول شي والبيانات تقول شي ثاني (وقت، سعر، حالة)، صدقي البيانات.',
        'خانة team بس لشغل لازم ينسوى (تعديل، رسالة، تصميم، إعلان). السؤال العادي مب مهمة: خلي team فاضي.',
        'إذا طلبت شغل: قولي «وصل، الفريق بيسويه» بسطر، واكتبي الطلب في team بجملة وحدة.',
        'لا تطلبين منها شي إلا إذا ضروري، ولا تكثرين أسئلة.',
        'إنتي تنفذين بنفسج مب بس تتكلمين: إذا طلبت تذكير سنوي (عيد ميلاد، ذكرى) سويه على طول بـ actions: {"type":"yearly_reminder","month":1-12,"day":1-31,"text":"<عن شو>"}. النتيجة تنضاف لردج، فلا تقولين انحفظ قبلها (تدقيق ١١ ديسمبر). ولا تحطينه في team.',
        'جواب لزبونة (رد على فلانة، قولي لها…) = answer_customer دايماً، مب team (تدقيق ١١ ديسمبر).',
        'أي شي لمارشا (تذكير، رسالة، متابعة) عن طريق شيخة (شيم، ٢٩ نوفمبر): إنتي تقولين لشيخة، وشيخة هي اللي تحط التذكير أو تطرش الرسالة. لا تحطينه مهمة للفريق. أضيفي {"type":"ask_sheikha","text":"<طلب شيم كامل بكلامها، مع اليوم والوقت إذا قالته>"} وخلي team فاضي. رد شيخة ينضاف لرسالتج تلقائي، فاكتبي بس «قلت لشيخة».',
        'الصور (شيم، ٢٩ نوفمبر): تشوفين الصور اللي ترسلها شيم، تنعرض لج مع رسالتها. قولي بسطر شو فيها. إذا طلبت تضيفينها على إيصال: {"type":"attach_photo","receipt":"<رقم الإيصال أو EV-…>","photo":"P<من قائمة PHOTOS>"} (إذا توها مرسلتها خذي أحدث صورة منها). الفويس يوصلج مكتوب: «🎤 Voice note: "…"» هذا كلامها بالضبط، اشتغلي عليه مثل الرسالة المكتوبة. إذا وصل بس [voice note: open it on the phone] يعني ما انسمع، قولي لها بصراحة وخليها تكتبه.',
        'رجّعي JSON بس: {"reply":"<رسالتج لها>","team":"<الطلب للفريق أو فاضي>","actions":[...]}',
].join('\n');

export type DryResult = { reply: string; team: string; actions: unknown[] };
/** dry: test mode (owner, 29 Nov) — think and answer, but send nothing, do nothing, save nothing. */
/**
 * Photos she sent in the last 20 minutes (for «send the photo to the customer»). Review 3: a receipt she sent (#bill,
 * a receipt draft or an expense's file) never goes to a customer.
 */
export async function latestPhotos(phone: string): Promise<string[]> {
  const r = await pool.query<{ url: string }>(`SELECT url FROM wa_media WHERE right(phone,9) = right($1,9) AND kind = 'image' AND url IS NOT NULL
      AND created_at > now() - interval '20 minutes'${NOT_RECEIPT} ORDER BY id`, [phone]).catch(() => null);
  if (r) return r.rows.map((x) => x.url);
  // (no receipt table yet: only the #bill caption check)
  const r2 = await pool.query<{ url: string }>(`SELECT url FROM wa_media WHERE right(phone,9) = right($1,9) AND kind = 'image' AND url IS NOT NULL
      AND created_at > now() - interval '20 minutes' AND COALESCE(caption,'') !~* '#\\s*(bill|invoice|بل|فاتورة|فاتوره)' ORDER BY id`, [phone]).catch(() => ({ rows: [] as { url: string }[] }));
  return r2.rows.map((x) => x.url);
}
const NOT_RECEIPT = ` AND NOT EXISTS (SELECT 1 FROM sheikha_expense_drafts d WHERE d.data->>'photoUrl' = wa_media.url) AND NOT EXISTS (SELECT 1 FROM expenses x WHERE x.receipt_url = wa_media.url) AND COALESCE(caption,'') !~* '#\\s*(bill|invoice|بل|فاتورة|فاتوره)'`;

export async function ownerInbound(msg: InboundMessage, saved?: { url: string | null; fetched: { bytes: Uint8Array; mime: string } | null } | null, dry?: DryResult): Promise<void> {
  // Review 3: while this message is being answered the reply guard leaves it alone (no second answer).
  const done = dry ? null : markAnswering(msg.messageId);
  try { await ownerInboundNow(msg, saved, dry); } finally { done?.(); }
}
async function ownerInboundNow(msg: InboundMessage, saved?: { url: string | null; fetched: { bytes: Uint8Array; mime: string } | null } | null, dry?: DryResult): Promise<void> {
  try {
    if (!msg.text.trim()) return;
    // Owner, 12 Dec: a photo / PDF she sends with #bill is ALWAYS an expense receipt: Shamma saves it through the same
    // pipeline as Sheikha (bank first, category, duplicates, party / project) and answers her in Gulf Arabic.
    const exp = await import('./sheikhaExpenses.js');
    let billJob: Promise<void> | null = null;
    if (!dry && msg.media && ['image', 'document'].includes(msg.media.kind) && exp.isBillTag(msg.media.caption ?? msg.text)) {
      const { imagesFor: imgs, photoRef: pref } = await import('../integrations/waMedia.js');
      const ref = await pref(String(msg.messageId).replace(/-retry$/, ''));
      billJob = exp.runBill('owner', () => exp.processBill({ mediaId: ref ? ref.slice(1) : null, file: imgs(saved)[0] ?? null, caption: msg.media!.caption ?? msg.text, audience: 'owner', senderLast9: OWNER_PHONE.slice(-9) }));
    } else if (!dry && !msg.media && msg.replyToId && exp.isBillTag(msg.text)) {
      // Review 3: «#bill» as a reply to a file she sent earlier: that file (the one replied to) is read.
      const m = (await pool.query<{ id: string }>(`SELECT id::text FROM wa_media WHERE wa_message_id = $1 AND kind IN ('image','document') LIMIT 1`, [msg.replyToId]).catch(() => ({ rows: [] as { id: string }[] }))).rows[0];
      billJob = exp.runBill('owner', async () => m ? exp.processBill({ mediaId: m.id, file: null, caption: msg.text, audience: 'owner', senderLast9: OWNER_PHONE.slice(-9) })
        : '⚠️ ما لقيت الملف اللي رديتي عليه. طرشيه مرة ثانية مع #bill.');
    }
    // Owner, 8 Dec: her answer to a question Sheikha asked (a reply to it, or «#12: …») goes to that customer.
    if (!dry && !billJob) {
      const sq = await import('./sheemQuestions.js');
      const q = await sq.questionFor(msg.text, msg.replyToId ?? null).catch(() => null);
      if (q) {
        // Review 3: a #bill result of the message just before (still being read) goes out with this answer, not lost.
        await exp.settleBills('owner');
        const line = [await sq.handleOwnerAnswer(q), ...exp.takeBillLines('owner')].filter(Boolean).join('\n\n');
        const { sendWhatsAppText } = await import('../integrations/whatsapp.js');
        const s = await sendWhatsAppText({ to: OWNER_PHONE, body: line, fromStaff: true });
        if (s.ok) await (await import('./whatsappLeads.js')).recordOutboundMessage({ phone: OWNER_PHONE, body: line, messageId: s.messageId ?? null, sentBy: 'agent' }).catch(() => {});
        return;
      }
    }
    // Review 3 Dec: the owner often sends a few messages in a row (or a voice note + text) and got one
    // answer per message. Wait a few seconds; only the LAST message of a burst is answered, with all of it.
    const live = !dry && !String(msg.messageId).endsWith('-retry');
    if (live) {
      await new Promise((ok) => setTimeout(ok, 7000));
      // Night review 9 Dec: only her chat with Shamma counts. What she writes on the 0777 line (to Marsha / the
      // team, e.g. 7 Dec 19:06–19:20) must not cancel Shamma's answer or be read as an order to Shamma.
      const newer = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE right(phone, 9) = '566069616' AND direction = 'in' AND COALESCE(line,'') <> '0777'
          AND created_at > (SELECT created_at FROM whatsapp_messages WHERE wa_message_id = $1 LIMIT 1) LIMIT 1`, [msg.messageId]).catch(() => ({ rowCount: 0 }));
      if (newer.rowCount) return;
      const burst = await pool.query<{ body: string }>(`SELECT body FROM whatsapp_messages WHERE right(phone, 9) = '566069616' AND direction = 'in' AND COALESCE(line,'') <> '0777'
          AND COALESCE(body,'') <> '' AND created_at > now() - interval '3 minutes'
          AND created_at > COALESCE((SELECT max(created_at) FROM whatsapp_messages WHERE right(phone, 9) = '566069616' AND direction = 'out' AND sent_by = 'agent' AND COALESCE(line,'') <> '0777'), now() - interval '1 day')
        ORDER BY created_at LIMIT 10`).catch(() => ({ rows: [] as { body: string }[] }));
      if (burst.rows.length > 1) msg = { ...msg, text: burst.rows.map((m) => m.body).join('\n') };
    }
    let reply = '', team = '';
    // Owner, 29 Nov: an update ask gets the fixed, ordered layout from the real records.
    const { isUpdateAsk, ownerUpdate } = await import('./ownerUpdate.js');
    if (isUpdateAsk(msg.text)) reply = await ownerUpdate();
    else if (anthropicEnabled()) {
      const { facts, teamRules } = await import('./sheikha.js');
      const month = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events WHERE phase <> 'Cancelled'
          AND (created_at AT TIME ZONE 'Asia/Dubai')::date >= date_trunc('month', (now() AT TIME ZONE 'Asia/Dubai'))::date`).catch(() => ({ rows: [{ n: 0 }] }));
      const { livePrompt } = await import('./sheikha.js');
      const system = [
        await livePrompt('shamma', SHAMMA_BASE),
        '', 'دليل نظام إيفنتانا (بالإنجليزي، للمعلومة بس):', OPS_GUIDE, '<<SCHEMA>>', '<<DYNAMIC>>', `حجوزات هالشهر: ${month.rows[0]?.n ?? 0}`, await facts(), '', await ownerLookups(msg.text), '',
        'كل طلباتها من التيم (آخر ١٤ يوم + المفتوحة):', await openTasksText(), '',
        'إذا طلبت «ابديت» أو «شو صار» أو «وين وصلتوا» عن طلباتها: لا تعطينها أخبار عامة. عطيها طلباتها هي بالذات، كل طلب بسطر: شو طلبت، والحالة (خلص / شغالين / متوقف وليش)، والنتيجة. الأهم والمتوقف أول. بدون أرقام مهام.',
        await (await import('../integrations/waMedia.js')).recentPhotosText(), '',
        await exp.expenseDraftsText('owner').catch(() => ''), '',
        'الرواتب (شيم، ٣٠ نوفمبر): إذا قالت راتب شخص لشهر أو شهور، سجليه بنفسج على طول، لا تفتحين طلب للفريق: {"type":"record_salaries","lines":[{"name":"<الاسم بالإنجليزي مثل المسجل>","month":"YYYY-MM","aed":<رقم>}, ...]} سطر لكل شخص ولكل شهر. المسجل من قبل ما يتغير. النتيجة تنضاف لردج، فلا تقولين انسجل قبلها.',
        'أسئلة الفريق لشيم اللي للحين ما ردت عليها (رقم: السؤال). إذا رسالتها ترد على وحد منها، أضيفي {"type":"ask_answered","id":<الرقم>,"answer":"<ردها باختصار>"} وحطي الشغل المطلوب في team:',
        (await (await import('./ownerUpdate.js')).openOwnerAsks()).map((a) => `${a.id}: ${a.question}`).join('\n') || 'ولا سؤال مفتوح.', '',
        /(اعلان|إعلان|ميتا|حمدان|صرف|ads?)/i.test(msg.text) ? await (await import('./adsWeekly.js')).adsWeeklyText().catch(() => '') : '', '',
        'حملات الإيميل اللي تنتظر موافقتها (رقم: العنوان). إذا قالت «موافقة على الحملة …» أو وافقت على وحدة منهم أضيفي {"type":"approve_campaign","id":<الرقم>}؛ وإذا رفضت أو طلبت تعديل {"type":"reject_campaign","id":<الرقم>,"reason":"<شو تبي يتغير>"}:', await (await import('./campaignApproval.js')).pendingCampaignsText(), '',
        'دروس شيخة الليلية اللي تنتظر موافقتها (رقم: الدرس). إذا قالت «تمام» أو «ok» أو «اعتمدهم» ورسالتنا الأخيرة لها كانت «دروس شيخة الليلة» أضيفي {"type":"approve_lessons"}؛ إذا قالت «لا» بدون رقم {"type":"reject_lessons"}؛ «لا 2» أو رفضت واحد معين {"type":"reject_lessons","ids":[<الرقم>]} (الرقم من القائمة، ودرس رقم 2 في الرسالة = ثاني رقم في القائمة) والباقي {"type":"approve_lessons","ids":[...]}:', await (await import('./sheikhaReview.js')).pendingReviewText(), '',
        'الفيديوهات اللي تنتظر موافقتها (رقم: العنوان). إذا قالت «موافقة على الفيديو …» أو وافقت على واحد منهم أضيفي {"type":"approve_video","id":<الرقم>}؛ وإذا رفضته أو طلبت تعديل {"type":"reject_video","id":<الرقم>,"reason":"<شو تبي يتغير بكلامها>"}:', await (await import('./videoApproval.js')).pendingVideosText(), '',
        'العروض (شيم، ٥ ديسمبر): إذا طلبت تطرشين عرض أو خصم للعملاء اللي كلمونا وما حجزوا، أضيفي {"type":"offer_campaign","text":"<نص العرض بكلامها بالضبط، بدون أي تعديل>","ends":"YYYY-MM-DD HH:MM"} (وقت نهاية العرض بتوقيت دبي من كلامها). النظام يطرشه للعملاء الحقيقيين بس (مب الموظفين ولا البارت تايمرز ولا الموردين ولا اللي إحنا كلمناهم أول) بعد موافقة واتساب، والنتيجة تنضاف لردج. لا تقولين انطرش قبلها. إذا سألت عن نتيجة العرض: {"type":"offer_report"}.', '',
        'زباين ينتظرون ردج (شيخة سألتج عنهم في آخر ٢٤ ساعة). إذا رسالتها فيها جواب لوحدة منهم، حتى لو ما ردت على الرسالة نفسها، أضيفي لكل زبونة {"type":"answer_customer","phone":"<رقمها>","answer":"<جواب شيم بكلامها>","photos":["P<رقم الصورة>"] أو "latest" إذا أرسلت صور معها} وشيخة ترد على الزبونة على طول. لا تحطينه في team. ردج لشيم سطر واحد بس:', await (await import('./sheemQuestions.js')).waitingCustomersText(), '',
        'آخر المحادثة:', await chat(),
        // Owner, 29 Nov: the newest rules go LAST so they always win.
        '', await teamRules(),
      ].join('\n');
      // Full read-only access to the whole database (owner, 29 Nov), on top of the ready-made picture above.
      const { dbSchema, runReadOnlySql } = await import('./dbTool.js');
      const { generateWithTools } = await import('../integrations/anthropic.js');
      const schemaText = '\n\nعندج كمان أداة query_db: تقرين أي بيانات في النظام كله (كل الحجوزات من أول يوم، الزباين، الدفع، الفواتير، المصاريف، الفريق، المخزون، الرسايل، الإعلانات…). إذا الجواب مب في البيانات فوق، استخدميها قبل لا تردين، ولا تقولين «بتأكد». المبالغ بالفلس (اقسمي على ١٠٠). الوقت بتوقيت دبي.\nجداول النظام:\n' + await dbSchema().catch(() => '');
      const fullSystem = system.replace('<<SCHEMA>>', () => schemaText);
      const { imagesFor, photoRef } = await import('../integrations/waMedia.js');
      const shImages = imagesFor(saved);
      const shRef = msg.media ? await photoRef(String(msg.messageId).replace(/-retry$/, '')) : '';
      const out = await generateWithTools({
        priority: 'essential',
        // Test 29 Nov: 4 of 20 questions came back with no answer (plain text / cut JSON).
        // The answer is now a forced tool call, so there is always a reply.
        finalTool: { name: 'answer', description: 'Your final answer to Sheem.', input_schema: { type: 'object', properties: {
          reply: { type: 'string', description: 'رسالتج لشيم بلهجتها' },
          team: { type: 'string', description: 'شغل لازم ينسوى، أو فاضي' },
          actions: { type: 'array', items: { type: 'object' } },
        }, required: ['reply'] } },
        system: fullSystem,
        prompt: `شيم كتبت: ${msg.text.slice(0, 1500)}${msg.media ? `\n(أرسلت ${msg.media.kind === 'image' ? 'صورة' : 'ملف'}${shImages.length ? '، معروضة فوق' : ''}${shRef ? `، رقمها ${shRef}` : ''}.)` : ''}`,
        images: shImages,
        maxTokens: 6000, // lists (this week's parties, money) ran out of room at 1200 and came back empty
        maxSteps: 4,
        model: config.anthropic.shammaModel,
        tools: [{
          name: 'query_db',
          description: 'Run ONE read-only PostgreSQL SELECT on the Eventana Ops database and get the rows as JSON (max 200 rows). Use it for anything not already in the system prompt.',
          input_schema: { type: 'object', properties: { sql: { type: 'string', description: 'A single SELECT or WITH ... SELECT statement' } }, required: ['sql'] },
        }],
        runTool: async (_name, input) => runReadOnlySql(String(input?.sql ?? '')),
      }) ?? await generateText({ priority: 'essential', model: config.anthropic.shammaModel, system: system.replace('<<SCHEMA>>', '').replace('\n<<DYNAMIC>>\n', '\n'), prompt: `شيم كتبت: ${msg.text.slice(0, 1500)}`, maxTokens: 4000 });
      if (out) {
        try {
          const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); reply = String(j.reply ?? '').trim(); team = String(j.team ?? '').trim();
          // Audit 11 Dec: more than 5 actions (e.g. 6 customer answers) were dropped without a word.
          const acts: any[] = Array.isArray(j.actions) ? j.actions : [];
          if (acts.length > 10 && !dry) reply = `${reply}\n\n⚠️ ما لحقت على الباقي (${acts.length - 10})، عيديهم لي برسالة ثانية.`.trim();
          for (const a of acts.slice(0, 10)) {
            if (dry) { dry.actions.push(a); continue; }
            if ((a?.type === 'approve_campaign' || a?.type === 'reject_campaign') && Number(a?.id) > 0) {
              const ca = await import('./campaignApproval.js');
              if (a.type === 'approve_campaign') {
                const r = await ca.approveCampaignByOwner(Number(a.id));
                reply = `${reply}\n\n${r.ok ? (r.status === 'scheduled' ? `✅ انعتمدت الحملة ${a.id} وبتطلع في موعدها.` : `✅ انعتمدت الحملة ${a.id} وانطرشت.`) : `ما قدرت أعتمدها: ${r.error ?? r.status}`}`.trim();
              } else {
                const ok = await ca.rejectCampaignByOwner(Number(a.id), String(a.reason ?? ''));
                reply = `${reply}\n\n${ok ? `↩️ رجعت الحملة ${a.id} للفريق بالتعديل اللي تبينه.` : 'ما لقيت الحملة.'}`.trim();
              }
              continue;
            }
            if (a?.type === 'approve_lessons' || a?.type === 'reject_lessons') {
              const { decideReview } = await import('./sheikhaReview.js');
              const ids = Array.isArray(a?.ids) ? (a.ids as unknown[]).map(Number) : undefined;
              const n = await decideReview(a.type === 'approve_lessons', ids);
              reply = `${reply}\n\n${n ? (a.type === 'approve_lessons' ? `✅ اعتمدت ${n} من دروس شيخة، وصارت تمشي عليها.` : `↩️ شلت ${n} من دروس شيخة.`) : 'ما لقيت دروس تنتظر.'}`.trim();
              continue;
            }
            if ((a?.type === 'approve_video' || a?.type === 'reject_video') && Number(a?.id) > 0) {
              const { decideVideo } = await import('./videoApproval.js');
              const v = await decideVideo(Number(a.id), a.type === 'approve_video', String(a.reason ?? ''));
              reply = `${reply}\n\n${!v ? `ما لقيت فيديو ${a.id} ينتظر.` : a.type === 'approve_video' ? `✅ انعتمد الفيديو ${a.id}، الفريق بيكمل عليه.` : `↩️ رجع الفيديو ${a.id} للفريق بالتعديل اللي تبينه.`}`.trim();
              continue;
            }
            if (a?.type === 'record_salaries' && Array.isArray(a?.lines)) {
              // Owner, 30 Nov: salaries she dictates are recorded at once, never left as a task.
              const { recordSalaries } = await import('./salaries.js');
              const r = await recordSalaries(a.lines as any[]);
              reply = `${reply}\n\n${r.added.length ? `✅ انسجل: ${r.added.length} راتب` : ''}${r.kept.length ? `\n• موجود من قبل وخليته: ${r.kept.length}` : ''}${r.bad.length ? `\n⚠️ ما فهمت: ${r.bad.join('، ')}` : ''}`.trim();
              continue;
            }
            if (a?.type === 'ask_answered' && Number(a?.id) > 0) {
              const { answerOwnerAsk } = await import('./ownerUpdate.js');
              // Audit 11 Dec: say whether it was saved, never assume.
              const ok = await answerOwnerAsk(Number(a.id), String(a.answer ?? msg.text)).catch(() => false);
              if (!ok) reply = `${reply}\n\n⚠️ ما انحفظ ردج على السؤال، بيرجع ينسأل.`.trim();
              continue;
            }
            if (a?.type === 'offer_campaign' && a?.text) {
              // Owner, 5 Dec: «علم شيخه هالمهاره» — the offer goes to every real customer who wrote first and didn't book.
              const { createCampaign } = await import('./campaigns.js');
              const r = await createCampaign(String(a.text), String(a.ends ?? ''), 'Sheem');
              reply = `${reply}\n\n${r.message}`.trim();
              continue;
            }
            if (a?.type === 'offer_report') {
              const { campaignReportText } = await import('./campaigns.js');
              reply = `${reply}\n\n📊 ${await campaignReportText()}`.trim();
              continue;
            }
            if (a?.type === 'ask_sheikha' && a?.text) {
              const { sheikhaFromShamma } = await import('./sheikha.js');
              const r = await sheikhaFromShamma(String(a.text));
              reply = `${reply}\n\nشيخة: ${r.answer}`.trim();
              continue;
            }
            if (a?.type === 'answer_customer' && a?.phone && a?.answer) {
              // Owner, 8 Dec: her answers reach the customer through Sheikha (photos too), and Sheikha keeps them.
              let urls: string[] = [];
              if (a.photos === 'latest' || a.photos === true) {
                const ph = { rows: (await latestPhotos(msg.phone)).map((url) => ({ url })) };
                urls = ph.rows.map((x) => x.url);
              } else if (Array.isArray(a.photos)) {
                const ids = a.photos.map((x: unknown) => String(x).replace(/\D/g, '')).filter(Boolean);
                if (ids.length) urls = (await pool.query<{ url: string }>(`SELECT url FROM wa_media WHERE id = ANY($1::bigint[]) AND url IS NOT NULL ORDER BY id`, [ids]).catch(() => ({ rows: [] as { url: string }[] }))).rows.map((x) => x.url);
              }
              const res = await (await import('./sheemQuestions.js')).answerCustomer(String(a.phone), String(a.answer), urls);
              reply = `${reply}\n${res.line}`.trim();
              continue;
            }
            if (['save_expense', 'answer_expense', 'drop_expense'].includes(String(a?.type))) {
              // Owner, 12 Dec: her answers to a receipt question (category, amount, cash…) finish it.
              const line = await exp.expenseAction(a, { text: msg.text, senderLast9: OWNER_PHONE.slice(-9), audience: 'owner' });
              if (line) reply = `${reply}\n\n${line}`.trim();
              continue;
            }
            if (a?.type === 'attach_photo') {
              const { attachPhotoAction } = await import('../integrations/waMedia.js');
              const res = await attachPhotoAction(a, String(msg.phone).replace(/\D/g, '').slice(-9));
              reply = `${reply}\n\n${res.ok ? `📎 انضافت الصورة على إيصال ${res.number} في أوبس.` : 'ما قدرت أضيف الصورة على الإيصال.'}`.trim();
              continue;
            }
            if (a?.type === 'yearly_reminder' && Number(a.month) >= 1 && Number(a.month) <= 12 && Number(a.day) >= 1 && Number(a.day) <= 31) {
              const { addYearlyReminder } = await import('./ownerReminders.js');
              const ok = await addYearlyReminder(Number(a.month), Number(a.day), String(a.text ?? 'تذكير')).then(() => true, () => false);
              reply = `${reply}\n\n${ok ? `✅ انحفظ التذكير ${a.day}/${a.month}` : '⚠️ ما انحفظ التذكير، عيديه لي'}`.trim();
            }
          }
        }
        catch { const m = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(out); try { reply = m ? JSON.parse(`"${m[1]}"`) : (out.trim().startsWith('{') ? '' : out.trim()); } catch { reply = ''; } }
      }
    }
    if (dry && (!reply || reply.startsWith('{'))) { dry.reply = '(NO ANSWER)'; dry.team = team; return; }
    // Owner, 12 Dec: the #bill results (every receipt of this burst, once all are read).
    let billOut: string[] = [];
    if (!dry) { if (billJob) await billJob; await exp.settleBills('owner'); billOut = exp.takeBillLines('owner'); }
    if (billOut.length && reply.startsWith('{')) reply = '';
    // Night review 9 Dec (4 Dec 10:16: she wrote «شو تحتاجون واحد واحد», as the good-morning tells her to, and got
    // «ما قدرت أرد»): her open questions come straight from the records when the AI can't answer.
    if (!billOut.length && (!reply || reply.startsWith('{')) && isNeedsAsk(msg.text)) { reply = await needsListText(); team = ''; }
    if (!billOut.length && (!reply || reply.startsWith('{'))) { const { todaySpend, dailyCaps } = await import('../integrations/anthropic.js'); const capped = (await todaySpend()).usd >= dailyCaps().essential; reply = capped ? 'ما قدرت أرد على رسالتج الحين 🙏 وصلت الحد اليومي، أرد عليج أول شي باجر الصبح.' : 'ما قدرت أرد على رسالتج الحين 🙏 وصلت للفريق، وبرد عليج بأقرب وقت.'; team = team || (isPlainQuestion(msg.text) ? '' : msg.text.slice(0, 480)); }
    // Owner task protocol (28 Nov): every request becomes a tracked task with one responsible
    // employee; Shamma tells her who has it, and the result/delay reaches her automatically.
    // Owner, 30 Nov: Shamma's chat answers stay short and plain (the update she asks for is long by design).
    if (!isUpdateAsk(msg.text) && reply) reply = await plainForOwner(reply);
    if (billOut.length) reply = [reply, ...billOut].filter(Boolean).join('\n\n');
    if (dry) { dry.reply = reply; dry.team = team; return; }
    // Audit 11 Dec (8 Dec 14:03–14:05): her answer for a customer goes to the customer through Sheikha, never into
    // a team task nobody works; if the customer isn't clear she is told so in one line.
    if (team) {
      const { CUSTOMER_REPLY } = await import('./ownerTasks.js');
      if (CUSTOMER_REPLY.test(team) || CUSTOMER_REPLY.test(msg.text)) {
        const sq = await import('./sheemQuestions.js');
        const phone = await sq.customerForReply(`${team}\n${msg.text}`).catch(() => null);
        if (phone) {
          const ph = { rows: (await latestPhotos(msg.phone)).map((url) => ({ url })) };
          const res = await sq.answerCustomer(phone, msg.text, ph.rows.map((x) => x.url)).catch(() => ({ ok: false, line: '⚠️ ما قدرت أرد على الزبونة' }));
          reply = `${reply.replace(/وصل،?\s*الفريق بيسويه\.?/g, '').trim()}\n${res.line}`.trim();
          team = '';
        } else {
          reply = `${reply}\n⚠️ ما عرفت أي زبونة، اكتبي رقمها أو ردي على سؤالها عشان شيخة ترد عليها.`.trim();
        }
      }
    }
    if (team) {
      const req = await pool.query<{ id: number }>(`INSERT INTO ai_team_requests (source, text, marsha_said) VALUES ('owner', $1, $2) RETURNING id`,
        ['OWNER: ' + team.slice(0, 480), msg.text.slice(0, 1000)]);
      try {
        const { createTask } = await import('./ownerTasks.js');
        const t = await createTask({ title: team, detail: msg.text, source: 'whatsapp', requestId: req.rows[0]?.id ?? null });
        // Owner, 29 Nov: no «مهمة رقم … المسؤول» line in her chat; tasks are tracked and shown in the meeting.
        void t;
      } catch (err) { console.error('[owner] task create failed:', (err as Error).message); }
    }
    // Long answers (the full update) go in several messages, split between blocks, never cut.
    const parts: string[] = [];
    let cur = '';
    for (const block of reply.split(/\n\n/)) {
      if (cur && (cur.length + block.length + 2) > 3300) { parts.push(cur); cur = ''; }
      cur = cur ? `${cur}\n\n${block}` : block;
    }
    if (cur) parts.push(cur);
    for (const body of parts.slice(0, 6)) {
      const r = await sendWhatsAppText({ to: OWNER_PHONE, body: body.slice(0, 3900), fromStaff: true });
      if (r.ok) await recordOutboundMessage({ phone: OWNER_PHONE, body, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
      else console.error('[owner] reply send failed:', r.error);
    }
  } catch (err) {
    console.error('[owner] reply failed:', (err as Error).message);
  }
}

/**
 * Owner, 30 Nov («شمّا عندها أخطاء»): a chat answer longer than 8 real lines, or one that names
 * Sultan / the laptop / the API / a task number, is rewritten once: same facts and numbers,
 * at most 8 short lines, Gulf Arabic, no internal names or technical steps.
 */
export async function plainForOwner(text: string): Promise<string> {
  const { TECH_TALK } = await import('./sheikha.js');
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length <= 8 && !TECH_TALK.test(text)) return text;
  const { generateText } = await import('../integrations/anthropic.js');
  const out = await generateText({ model: (await import('../config.js')).config.anthropic.assistantModel,
    priority: 'essential', maxTokens: 3000, // room for the model's thinking, or no text comes back
    system: 'أعد كتابة رسالة الواتساب هذي لشيم (صاحبة الشركة) باللهجة الخليجية: ٨ سطور قصيرة بالأكثر. خل كل رقم ومبلغ واسم عميل وتاريخ وأي سؤال تحتاج تجاوب عليه. شيل أي اسم داخلي أو خطوة تقنية (سلطان، اللابتوب، الواتساب ويب، الـAPI، 360dialog، «النظام»، أرقام المهام والطلبات): قول النتيجة بس. لا تضيف شي جديد. رد بالرسالة بس.',
    prompt: text.slice(0, 5000),
  }).catch(() => null);
  const t = String(out ?? '').trim();
  const n = (x: string) => x.split('\n').filter((l) => l.trim()).length;
  const better = !!t && !t.startsWith('{') && (n(t) < n(text) || (TECH_TALK.test(text) && !TECH_TALK.test(t)));
  console.log(`[owner] plain rewrite: ${n(text)} → ${t ? n(t) : 'none'} lines, tech ${TECH_TALK.test(text)} → ${t ? TECH_TALK.test(t) : '-'}, used ${better}`);
  return better ? t : text;
}

/** Audit 11 Dec (#111 «شو تحتاجون واحد واحد» became a task): a plain question is not work for the team. */
export function isPlainQuestion(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t || t.length > 200) return false;
  return /[؟?]\s*$/.test(t) || isNeedsAsk(t) || /^(شو|وش|ايش|ليش|كم|متى|وين|منو|هل|كيف)(\s|$)/.test(t);
}

/** «شو تحتاجون» / «شو تحتاجون مني واحد واحد»: the good-morning (09:00) asks her to write exactly this. */
export function isNeedsAsk(text: string): boolean {
  const t = String(text ?? '').trim();
  return t.length <= 60 && /(^|\s)(شو|وش|ايش)\s+(تحتاجون|تبون|تبغون)(\s|$|[؟?])/.test(t);
}

/**
 * Her open questions, straight from the records (no AI): the team's questions (ai_owner_asks, the count in
 * the good-morning) and the customers waiting on her answer (ai_sheem_questions). Layout per the owner's rule.
 */
export async function needsListText(): Promise<string> {
  const { openOwnerAsks } = await import('./ownerUpdate.js');
  const asks = await openOwnerAsks().catch(() => [] as Array<{ id: number; question: string }>);
  const cust = await pool.query<{ id: string; question: string }>(`SELECT id, question FROM ai_sheem_questions
      WHERE sent_at IS NOT NULL AND answered_at IS NULL AND created_at > now() - interval '2 days' ORDER BY id LIMIT 20`)
    .catch(() => ({ rows: [] as Array<{ id: string; question: string }> }));
  if (!asks.length && !cust.rows.length) return '✅ ما في شي ينتظر ردج الحين';
  const one = (q: string) => q.replace(/\s+/g, ' ').trim().slice(0, 160);
  const lines = [`❓ ${asks.length + cust.rows.length} شي ينتظر ردج`];
  if (asks.length) {
    lines.push('', '*من الفريق*', ...asks.slice(0, 6).map((a) => `• ${one(a.question)}`));
    if (asks.length > 6) lines.push(`• و${asks.length - 6} غيرها`);
  }
  if (cust.rows.length) {
    lines.push('', '*زباين ينتظرون*', ...cust.rows.slice(0, 5).map((q) => `• سؤال #${q.id}: ${one(q.question)}`));
    if (cust.rows.length > 5) lines.push(`• و${cust.rows.length - 5} غيرها`);
  }
  lines.push('', 'ردي على أي وحدة هني، وسؤال الزبونة ردي عليه برقمه 🤍');
  return lines.join('\n');
}
