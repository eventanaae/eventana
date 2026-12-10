/**
 * Shamma's daily 5:30 meeting, built by the API (recovery plan Phase 1–2, owner «موافقة»
 * 29 Nov). The old chat that used to write it stopped running on 29 Nov. A small
 * scheduled cloud session only copies this JSON onto the office floor (Artifact db
 * meetings/today) and posts the owner's floor replies back to /api/team/meeting-replies.
 *
 * Content: owner digest (news + task results + late tasks), today's missed/failed runs,
 * and the owner's open orders. Gulf Arabic, no English words (owner rule).
 */
import { pool } from '../db/pool.js';
import { generateStructured } from '../integrations/anthropic.js';
import { dubaiToday } from '../util/dubai.js';

export type Meeting = { date: string; status: 'done'; done: string[]; doing: string[]; ask: string[]; newsIds: number[]; taskIds: number[]; ai: string };


export async function buildMeeting(): Promise<Meeting> {
  const { ownerDigest, listTasks } = await import('./ownerTasks.js');
  const { jobHealth } = await import('./aiRuns.js');
  const d = await ownerDigest();
  const open = await listTasks({ open: true }).catch(() => [] as any[]);
  const health = await jobHealth(1).catch(() => [] as any[]);
  const missed = (health as any[]).filter((j) => j.enabled && j.expected > 0 && !j.verified).map((j) => `${j.employee}: ${j.title}`);
  const newsIds = d.news.map((n) => n.id);
  const taskIds = [...d.done, ...d.stuck, ...d.late].map((t: any) => Number(t.id));
  const { openOwnerAsks, recentlyAnsweredAsks } = await import('./ownerUpdate.js');
  const openAsks = await openOwnerAsks().catch(() => [] as Array<{ id: number; question: string }>);
  const answered = await recentlyAnsweredAsks().catch(() => [] as Array<{ id: number; question: string; answer: string | null }>);

  const facts = [
    'أخبار الفريق:', ...d.news.map((n) => `- ${n.headline}: ${n.details}`),
    'مهام شيم اللي خلصت:', ...d.done.map((t: any) => `- رقم ${t.id} ${t.title}: ${t.outcome ?? ''}`),
    'مهام متوقفة:', ...d.stuck.map((t: any) => `- رقم ${t.id} ${t.title} (${t.assignee}): ${t.issue ?? t.status}`),
    'مهام متأخرة:', ...d.late.map((t: any) => `- رقم ${t.id} ${t.title} (${t.assignee})`),
    `عدد أوامرها المفتوحة: ${d.openCount}`, ...open.slice(0, 20).map((t: any) => `- ${t.title} · ${t.assignee} · ${t.status}`),
    'شغل اليوم اللي ما انسوى:', ...(missed.length ? missed.map((m) => `- ${m}`) : ['- كل شي انسوى']),
    // Audit 11 Dec: the meeting re-asked the same decision every day in new words. It now sees what is already asked.
    'أسئلة لشيم مفتوحة من قبل (لا تعيدينها):', ...(openAsks.length ? openAsks.map((a) => `- ${a.question}`) : ['- ما في']),
    'أسئلة ردت عليها شيم آخر ٢٤ ساعة (لا تسألينها مرة ثانية):', ...(answered.length ? answered.map((a) => `- ${a.question} ← «${a.answer ?? ''}»`) : ['- ما في']),
  ].join('\n');

  let done: string[] = [], doing: string[] = [], ask: string[] = [];
  let ai = 'no_reply';
  const list = { type: 'array', items: { type: 'string' }, maxItems: 6 };
  const j = await generateStructured({
    system: [
      'انتي «شمّا»، سكرتيرة إيفنتانا. تكتبين محضر اجتماع اليوم لصاحبة الشركة «شيم».',
      'بالخليجي بس، ولا كلمة إنجليزية (أسماء البرامج بالعربي). كل بند سطر قصير واضح، بالأرقام الحقيقية من المعلومات بس، لا تخترعين شي.',
      'لا تكتبين مسارات ملفات ولا روابط ولا أرقام تشغيل. شيم وافقت على خطة الإصلاح كاملة بكل مراحلها، فلا تسألينها عنها مرة ثانية.',
      'done = اللي خلص. doing = اللي شغالين عليه أو متأخر أو ما انسوى اليوم (قولي ليش). ask = بس قرار يديد يحتاج رد منها: لا تعيدين سؤال من «أسئلة لشيم مفتوحة» ولا من «ردت عليها» ولو بكلام ثاني. كل قائمة ٦ بنود بالأكثر، الأهم أول.',
    ].join('\n'),
    prompt: facts.slice(0, 12000),
    maxTokens: 1500,
    tool: { name: 'write_meeting', description: 'Write today\'s meeting minutes for the owner.',
      input_schema: { type: 'object', properties: { done: list, doing: list, ask: list }, required: ['done', 'doing', 'ask'] } },
  }).catch(() => null);
  if (j) {
    // Owner rule: no English. Drop parentheses holding Latin text, then any line still carrying English words.
    const clean = (x: unknown) => (Array.isArray(x) ? x.map((s) => String(s).replace(/\s*\([^)]*[A-Za-z][^)]*\)/g, '').trim())
      .filter((s) => s && !/[A-Za-z]{3,}/.test(s)).slice(0, 6) : []);
    done = clean(j.done); doing = clean(j.doing); ask = clean(j.ask); ai = 'ok';
  }
  if (!done.length && !doing.length && !ask.length) {
    done = d.done.slice(0, 6).map((t: any) => `${t.title}`);
    doing = [...d.stuck.map((t: any) => `${t.title}: متوقفة`), ...missed.map((m) => `${m}: ما انسوى اليوم`)].slice(0, 6);
    ask = []; // headlines may be in English; never show English to the owner
    console.error(`[meeting] AI meeting text unavailable (${ai}); deterministic fallback used`);
  }
  // Owner, 29 Nov: «ما حضرت اجتماع اليوم… ما قالت كل تيم شو سوا». Keep today's meeting so
  // Shamma's update can give it to her any time.
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_meetings (day DATE PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
  await pool.query(`INSERT INTO ai_meetings (day, data) VALUES ((now() AT TIME ZONE 'Asia/Dubai')::date, $1) ON CONFLICT (day) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [JSON.stringify({ done, doing, ask })]).catch(() => {});
  // Every question for the owner is kept until she answers, so Shamma's update always shows it.
  { const { addOwnerAsk } = await import('./ownerUpdate.js'); for (const q of ask) await addOwnerAsk(q, 'meeting').catch(() => {}); }
  return { date: dubaiToday(), status: 'done', done, doing, ask, newsIds, taskIds, ai };
}

/**
 * The owner's replies typed on the office floor (inbox docs) become tracked tasks, once each.
 * Audit 11 Dec (10 Dec: «موافقة» on ask #92 became task #176, and ask #100 asked her to confirm again a minute
 * later): a reply carries the ask it answers (askId, the floor's inbox doc is made per ask); that ask is closed first.
 */
export async function takeMeetingReplies(items: Array<{ id: string; text: string; askId?: number | string | null }>): Promise<number> {
  const { createTask } = await import('./ownerTasks.js');
  const { answerOwnerAsk } = await import('./ownerUpdate.js');
  let n = 0;
  for (const it of items.slice(0, 30)) {
    const text = String(it.text ?? '').trim();
    const key = `inbox_${String(it.id ?? '').slice(0, 80)}`;
    if (!text || key === 'inbox_') continue;
    const fresh = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [key]);
    if (!fresh.rowCount) continue;
    const askId = Number(it.askId ?? String(it.id ?? '').match(/(?:^|[^\d])ask[_-]?(\d+)/i)?.[1] ?? 0);
    if (askId > 0) await answerOwnerAsk(askId, text).catch(() => false);
    await createTask({ title: text.slice(0, 200), detail: text, source: 'meeting' });
    n++;
  }
  return n;
}

/**
 * Owner, 8 Dec («أنا مو كل يوم أسوي الاجتماع… شمة ما تطرش لي نسخ… ولا تطرش اللينكات»):
 * every day at 6:00 PM Dubai Shamma sends her a WhatsApp copy of today's meeting:
 * what was done, what is in progress, her questions, and the links to any report made
 * today (Artifact pages). Once a day; built now if the 5:30 meeting didn't run.
 */
export function meetingCopyText(m: { done: string[]; doing: string[]; ask: string[] }, links: Array<{ title: string; url: string }>): string {
  const part = (head: string, icon: string, xs: string[]) => (xs.length ? [head, ...xs.map((x) => `${icon} ${x}`)].join('\n') : '');
  return [
    '📋 نسخة اجتماع اليوم من شمّا',
    part('✅ خلص:', '🔸', m.done),
    part('🔄 شغالين عليه:', '🔸', m.doing),
    part('❓ يحتاج ردج:', '👈', m.ask),
    links.length ? ['📎 التقارير:', ...links.map((l) => `🔗 ${l.title}: ${l.url}`)].join('\n') : '',
  ].filter(Boolean).join('\n\n');
}

/** Owner, 8 Dec («ما أحب الكلام الطويل»): the WhatsApp is short; the full report is the moving page. */
export function dailyReportMessage(url: string, asks: number): string {
  return ['📋 تقرير اليوم جاهز 🎀', `🔗 ${url}`, asks ? `✍️ فيه ${asks} ${asks === 1 ? 'سؤال' : 'أسئلة'} لج، تقدرين تردين عليهم في نفس الصفحة` : '✍️ تقدرين تكتبين أي ملاحظة في نفس الصفحة'].join('\n');
}

export async function sweepMeetingCopy(nowMs = Date.now()): Promise<boolean> {
  const now = new Date(nowMs + 4 * 3600 * 1000);
  const h = now.getUTCHours() + now.getUTCMinutes() / 60;
  if (h < 18 || h >= 21) return false;
  const day = now.toISOString().slice(0, 10);
  const ready = (await pool.query<{ value: { url: string; asks?: number } }>(`SELECT value FROM settings WHERE key = $1`, [`daily_report_${day}`]).catch(() => ({ rows: [] as { value: { url: string; asks?: number } }[] }))).rows[0]?.value;
  // The page is filled at about 5:45 PM; if it isn't there by 7:30 PM she still gets the short text.
  if (!ready && h < 19.5) return false;
  const once = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`meeting_copy_${day}`]).catch(() => ({ rowCount: 0 }));
  if (!once.rowCount) return false;
  const { sendToSheem } = await import('./sheikhaCustomer.js');
  let text = '';
  if (ready) {
    text = dailyReportMessage(ready.url, Number(ready.asks ?? 0));
  } else {
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_meetings (day DATE PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`).catch(() => {});
    let m = (await pool.query<{ data: { done: string[]; doing: string[]; ask: string[] } }>(`SELECT data FROM ai_meetings WHERE day = $1::date`, [day]).catch(() => ({ rows: [] as any[] }))).rows[0]?.data;
    if (!m) { const b = await buildMeeting().catch(() => null); if (b) m = { done: b.done, doing: b.doing, ask: b.ask }; }
    const { listReportLinks } = await import('./ownerTasks.js');
    const links = await listReportLinks(24).catch(() => []);
    if (!m || (!m.done.length && !m.doing.length && !m.ask.length && !links.length)) return false;
    // Short: at most 3 lines per part.
    text = meetingCopyText({ done: m.done.slice(0, 3), doing: m.doing.slice(0, 3), ask: m.ask.slice(0, 3) }, links);
  }
  const ok = await sendToSheem(text);
  if (!ok) await pool.query(`DELETE FROM app_kv WHERE k = $1`, [`meeting_copy_${day}`]).catch(() => {}); // try again next sweep
  return ok;
}
