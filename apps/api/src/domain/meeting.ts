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

export type Meeting = { date: string; status: 'done'; done: string[]; doing: string[]; ask: string[]; newsIds: number[]; taskIds: number[]; ai: string };

const dubaiDate = () => new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);

export async function buildMeeting(): Promise<Meeting> {
  const { ownerDigest, listTasks } = await import('./ownerTasks.js');
  const { jobHealth } = await import('./aiRuns.js');
  const d = await ownerDigest();
  const open = await listTasks({ open: true }).catch(() => [] as any[]);
  const health = await jobHealth(1).catch(() => [] as any[]);
  const missed = (health as any[]).filter((j) => j.enabled && j.expected > 0 && !j.verified).map((j) => `${j.employee}: ${j.title}`);
  const newsIds = d.news.map((n) => n.id);
  const taskIds = [...d.done, ...d.stuck, ...d.late].map((t: any) => Number(t.id));

  const facts = [
    'أخبار الفريق:', ...d.news.map((n) => `- ${n.headline}: ${n.details}`),
    'مهام شيم اللي خلصت:', ...d.done.map((t: any) => `- رقم ${t.id} ${t.title}: ${t.outcome ?? ''}`),
    'مهام متوقفة:', ...d.stuck.map((t: any) => `- رقم ${t.id} ${t.title} (${t.assignee}): ${t.issue ?? t.status}`),
    'مهام متأخرة:', ...d.late.map((t: any) => `- رقم ${t.id} ${t.title} (${t.assignee})`),
    `عدد أوامرها المفتوحة: ${d.openCount}`, ...open.slice(0, 20).map((t: any) => `- ${t.title} · ${t.assignee} · ${t.status}`),
    'شغل اليوم اللي ما انسوى:', ...(missed.length ? missed.map((m) => `- ${m}`) : ['- كل شي انسوى']),
  ].join('\n');

  let done: string[] = [], doing: string[] = [], ask: string[] = [];
  let ai = 'no_reply';
  const list = { type: 'array', items: { type: 'string' }, maxItems: 6 };
  const j = await generateStructured({
    system: [
      'انتي «شمّا»، سكرتيرة إيفنتانا. تكتبين محضر اجتماع اليوم لصاحبة الشركة «شيم».',
      'بالخليجي بس، ولا كلمة إنجليزية (أسماء البرامج بالعربي). كل بند سطر قصير واضح، بالأرقام الحقيقية من المعلومات بس، لا تخترعين شي.',
      'لا تكتبين مسارات ملفات ولا روابط ولا أرقام تشغيل. شيم وافقت على خطة الإصلاح كاملة بكل مراحلها، فلا تسألينها عنها مرة ثانية.',
      'done = اللي خلص. doing = اللي شغالين عليه أو متأخر أو ما انسوى اليوم (قولي ليش). ask = بس اللي يحتاج قرار أو رد منها. كل قائمة ٦ بنود بالأكثر، الأهم أول.',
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
  return { date: dubaiDate(), status: 'done', done, doing, ask, newsIds, taskIds, ai };
}

/** The owner's replies typed on the office floor (inbox docs) become tracked tasks, once each. */
export async function takeMeetingReplies(items: Array<{ id: string; text: string }>): Promise<number> {
  const { createTask } = await import('./ownerTasks.js');
  let n = 0;
  for (const it of items.slice(0, 30)) {
    const text = String(it.text ?? '').trim();
    const key = `inbox_${String(it.id ?? '').slice(0, 80)}`;
    if (!text || key === 'inbox_') continue;
    const fresh = await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [key]);
    if (!fresh.rowCount) continue;
    await createTask({ title: text.slice(0, 200), detail: text, source: 'meeting' });
    n++;
  }
  return n;
}
