/**
 * Owner, 29 Nov: «كلام مب مرتب فوق بعضه، ما في ايقونات ولا تحديث من كل فريق، ولا بدت
 * بالاشياء اللي انا طلبتها». When Sheem asks for an update, Shamma answers with this
 * fixed layout, built from the real task records (never written from memory):
 *   1) her requests of today, in the order she asked;  2) every team member's work,
 * one block each with an icon;  every line with a status icon.
 */
import { pool } from '../db/pool.js';

const ICON: Record<string, string> = { done: '✅', in_progress: '⏳', blocked: '⛔', assigned: '⚪', failed: '❌' };
const WORD: Record<string, string> = { done: 'خلص', in_progress: 'شغالين', blocked: 'متوقف', assigned: 'ما بدوا', failed: 'ما زبط' };
const TEAM: Record<string, string> = {
  'شمّا': '📋', 'شيخة': '🎨', 'سلطان': '🧠', 'ذياب': '💻', 'حمدان': '📣', 'خليفة': '💰',
  'حصة': '💬', 'راشد': '👔', 'مهرة': '✨', 'كفو': '🎬', 'مايد': '📸',
};
// Owner rule (29 Nov): never «سلطان» in anything Sheem sees; his work shows as «التقنية».
const SHOW = (n: string): string => (n === 'سلطان' ? 'التقنية' : n);
const ORDER: Record<string, number> = { blocked: 0, in_progress: 1, assigned: 2, failed: 3, done: 4 };

type T = { id: number; title: string; assignee: string; status: string; outcome: string | null; issue: string | null; today: boolean; recent: boolean };

/**
 * Audit 30 Nov: the update showed the owner a file path («raw/office/khalifa/…m…») taken from a
 * task outcome. File paths and links never reach her (RULES: no paths, no tool names).
 */
export const noPaths = (s: string) => s.replace(/\b(?:raw|apps|src|public|https?:)\/\S*/gi, '').replace(/\S+\.(?:md|json|docx|ts|txt)\b/gi, '').replace(/[ :،,]+$/u, '').replace(/\s{2,}/g, ' ').trim();
const short = (s: string | null, n = 90) => { const t = noPaths(String(s ?? '').replace(/\s+/g, ' ').trim()); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function line(t: T, withWho: boolean): string {
  const extra = t.status === 'done' && t.outcome ? `: ${short(t.outcome, 70)}`
    : t.status === 'blocked' && t.issue ? ` (السبب: ${short(t.issue, 70)})`
    : ` (${WORD[t.status] ?? t.status})`;
  return `${ICON[t.status] ?? '•'} ${short(t.title)}${extra}${withWho ? ` · ${SHOW(t.assignee)}` : ''}`;
}

/** Is this message just "give me the update"? */
export function isUpdateAsk(text: string): boolean {
  const t = String(text ?? '').trim();
  if (t.length > 80) return false;
  // «شو صار على الفويس؟» asks about ONE thing: that's a normal question, not the full update.
  if (/(صار|وصلتو|وصلتوا|سويتو|سويتوا)\s+(على|عن|في|مع|بـ|ب)\s*\S/.test(t)) return false;
  if (/(ابديت|أبديت|تحديث|update)\s+(عن|على|حق|مال)\s*\S/i.test(t)) return false;
  return /(ابديت|أبديت|آبديت|تحديث|update|شو صار|وش صار|وين وصلتو|وين وصلتوا|شو سويتو|شو سويتوا)/i.test(t);
}

let asksReady = false;
async function ensureAsks(): Promise<void> {
  if (asksReady) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_owner_asks (
    id BIGSERIAL PRIMARY KEY, question TEXT NOT NULL, source TEXT, day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Dubai')::date,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), answered_at TIMESTAMPTZ, answer TEXT, UNIQUE (day, question))`);
  asksReady = true;
}

/**
 * Audit 11 Dec: the meeting asked the same decision every day in new words (Anthropic credit 6 times, the
 * hosting outage 5 times), and exact-text dedupe let every copy in. Two asks are on the same topic when they
 * share at least 3 key words and half of the shorter one's key words.
 */
const STOP = new Set(['على', 'عشان', 'علشان', 'ولا', 'اللي', 'هذا', 'هذي', 'هاي', 'تبين', 'نبا', 'نبي', 'نبغى', 'تبغين', 'منج', 'لج', 'عندج',
  'شيم', 'يحتاج', 'تحتاج', 'قرار', 'قرارج', 'ردج', 'موافقتج', 'لين', 'بعد', 'قبل', 'الحين', 'اليوم', 'باجر', 'كل', 'شو', 'ليش', 'وايد', 'مع', 'عن',
  'في', 'من', 'الى', 'إلى', 'او', 'أو', 'لو', 'اذا', 'إذا']);
export function askKeyWords(text: string): Set<string> {
  const norm = String(text ?? '').toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const out = new Set<string>();
  for (let w of norm.split(/[^\p{L}\p{N}]+/u)) {
    if (STOP.has(w)) continue;
    if (w.startsWith('ال') && w.length > 4) w = w.slice(2);
    else if (/^(وال|بال|لل)/.test(w) && w.length > 5) w = w.slice(3);
    else if (/^[وب]/.test(w) && w.length > 4) w = w.slice(1);
    if (w.length >= 3 && !STOP.has(w)) out.add(w);
  }
  return out;
}
export function sameAskTopic(a: string, b: string): boolean {
  const A = askKeyWords(a), B = askKeyWords(b);
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared >= 3 && shared * 2 >= Math.min(A.size, B.size);
}

/** Register a question the team needs Sheem to answer (deduped per day). */
export async function addOwnerAsk(question: string, source = 'team'): Promise<void> {
  const q = String(question ?? '').trim();
  if (!q) return;
  await ensureAsks();
  // Same question already open from an earlier day? Keep the old one.
  const dup = await pool.query(`SELECT 1 FROM ai_owner_asks WHERE answered_at IS NULL AND question = $1 LIMIT 1`, [q.slice(0, 400)]);
  if (dup.rowCount) return;
  // Audit 11 Dec: the meeting's asks are AI-worded. One on the same topic as an open ask, or as one she answered
  // in the last 24 hours (10 Dec: «موافقة» on #92, then #100 asked her to confirm a minute later), is not added.
  if (source === 'meeting') {
    const near = await pool.query<{ question: string }>(`SELECT question FROM ai_owner_asks
        WHERE answered_at IS NULL OR answered_at > now() - interval '24 hours'`).catch(() => ({ rows: [] as { question: string }[] }));
    if (near.rows.some((r) => sameAskTopic(r.question, q))) return;
  }
  await pool.query(`INSERT INTO ai_owner_asks (question, source) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [q.slice(0, 400), source]);
}

export async function openOwnerAsks(): Promise<Array<{ id: number; question: string }>> {
  await ensureAsks().catch(() => {});
  const r = await pool.query<{ id: number; question: string }>(
    // Audit 11 Dec: an open ask older than 7 days silently dropped out of every view. Open means open.
    `SELECT id::int, question FROM ai_owner_asks WHERE answered_at IS NULL ORDER BY id`).catch(() => ({ rows: [] as { id: number; question: string }[] }));
  return r.rows;
}

/**
 * Night review 9 Dec (register GM-36: «owner asks … cannot be read from fresh sessions»): the team's
 * scheduled sessions read the asks with GET /api/team/owner-asks; until now only POST existed (404 loops).
 * Read-only. open → the unanswered ones (as the meeting shows them); else the last 7 days with answers.
 */
export async function listOwnerAsks(open: boolean): Promise<Array<{ id: number; question: string; source: string | null; created_at: string; answered_at: string | null; answer: string | null }>> {
  await ensureAsks().catch(() => {});
  const r = await pool.query(`SELECT id::int, question, source, created_at, answered_at, answer FROM ai_owner_asks
      WHERE ${open ? 'answered_at IS NULL' : `created_at > now() - interval '7 days'`} ORDER BY id`).catch(() => ({ rows: [] as never[] }));
  return r.rows;
}

/** Asks she answered in the last 24 hours (the meeting must not ask them again). */
export async function recentlyAnsweredAsks(): Promise<Array<{ id: number; question: string; answer: string | null }>> {
  await ensureAsks().catch(() => {});
  const r = await pool.query<{ id: number; question: string; answer: string | null }>(`SELECT id::int, question, answer FROM ai_owner_asks
      WHERE answered_at > now() - interval '24 hours' ORDER BY id`).catch(() => ({ rows: [] as { id: number; question: string; answer: string | null }[] }));
  return r.rows;
}

export async function answerOwnerAsk(id: number, answer: string): Promise<boolean> {
  await ensureAsks().catch(() => {});
  const r = await pool.query(`UPDATE ai_owner_asks SET answered_at = now(), answer = $2 WHERE id = $1 AND answered_at IS NULL`, [id, answer.slice(0, 500)]).catch(() => ({ rowCount: 0 }));
  return (r.rowCount ?? 0) > 0;
}

/** Owner, 29 Nov: «ابداها باداء شيخه وشما». Today's real numbers for both assistants. */
export async function assistantScorecard(): Promise<string> {
  const q = async (sql: string) => (await pool.query(sql).catch(() => ({ rows: [{}] as any[] }))).rows[0] ?? {};
  // Audit 30 Nov: «اليوم» by calendar day showed all zeros when she asked after midnight. Last 24 hours instead.
  const day = (c: string) => `${c} > now() - interval '24 hours'`;
  const one = async (tail: string, offlineLike: string) => q(`
    WITH i AS (SELECT created_at t FROM whatsapp_messages WHERE right(phone,9) = '${tail}' AND direction = 'in' AND COALESCE(line,'') <> '0777' AND ${day('created_at')})
    SELECT (SELECT count(*) FROM i)::int AS asked,
           (SELECT round(avg(extract(epoch FROM (SELECT min(o.created_at) FROM whatsapp_messages o WHERE right(o.phone,9) = '${tail}' AND o.direction = 'out' AND COALESCE(o.line,'') <> '0777' AND o.created_at > i.t) - i.t))) FROM i)::int AS avg_s,
           (SELECT count(*) FROM whatsapp_messages WHERE right(phone,9) = '${tail}' AND direction = 'out' AND ${day('created_at')} AND (body ILIKE '${offlineLike}' OR body ILIKE '%offline%' OR body ILIKE 'ما قدرت أرد على رسالتج%'))::int AS offline,
           (SELECT count(*) FROM whatsapp_messages WHERE right(phone,9) = '${tail}' AND direction = 'out' AND sent_by = 'agent' AND ${day('created_at')}
               AND body ~* '(sultan|سلطان|logged it|\\mAPI\\M|whatsapp web|laptop|لابتوب|360dialog|\\mreq [0-9]|مهمة رقم|the system|النظام)')::int AS process_talk,
           -- Owner, 29 Nov: at most 6 short lines. Count the messages that broke it.
           (SELECT count(*) FROM whatsapp_messages WHERE right(phone,9) = '${tail}' AND direction = 'out' AND sent_by = 'agent' AND ${day('created_at')}
               -- Count real lines (blank lines are spacing), and skip the update / daily lists she asked for (long by design).
               AND (SELECT count(*) FROM regexp_split_to_table(body, E'\\n') l WHERE btrim(l) <> '') > 8
               AND body !~ '^(📋 ابديت|🟣 طلباتج|❓ نحتاج منج|🤖 أداء|📋 [^\\n]{1,20} · |Hi Marsha)')::int AS long_msgs,
           (SELECT count(*) FROM whatsapp_messages WHERE right(phone,9) = '${tail}' AND direction = 'out' AND ${day('created_at')} AND body ILIKE '%✅ Sent to the customer%')::int AS customer_replies`);
  const sh = await one('566069616', 'ما قدرت أرد على رسالتج%'); // Shamma's fallback line (owner.ts)
  const sk = await one('564500777', "%can''t answer for a few minutes%");
  const sec = (x: number | null | undefined) => (x == null ? '؟' : x >= 90 ? `${Math.round(x / 60)} دقيقة` : `${x} ثانية`);
  const line = (n: number, good: string, bad: string) => (n ? `⚠️ ${bad}: ${n}` : `✅ ${good}`);
  // Review 3 Dec: no AI cost / dollars in the owner's update (technical talk).
  return [
    '🤖 أداء شمّا وشيخة (آخر ٢٤ ساعة)',
    '',
    `*📋 شمّا*`,
    `• رسايلج: ${sh.asked ?? 0} · متوسط الرد: ${sec(sh.avg_s)}`,
    `• ${line(Number(sh.offline ?? 0), 'ولا مرة توقفت', 'مرات توقفت')}`,
    `• ${line(Number(sh.process_talk ?? 0), 'ما شرحت أي طريقة تقنية', 'رسايل فيها كلام تقني')}`,
    `• ${line(Number(sh.long_msgs ?? 0), 'كل الرسايل قصيرة', 'رسايل طويلة')}`,
    '',
    `*🎨 شيخة*`,
    `• رسايل مارشا: ${sk.asked ?? 0} · متوسط الرد: ${sec(sk.avg_s)}`,
    `• ردود طرشتها للزباين: ${sk.customer_replies ?? 0}`,
    `• ${line(Number(sk.offline ?? 0), 'ولا مرة توقفت', 'مرات توقفت')}`,
    `• ${line(Number(sk.process_talk ?? 0), 'ما شرحت أي طريقة تقنية', 'رسايل فيها كلام تقني')}`,
    `• ${line(Number(sk.long_msgs ?? 0), 'كل الرسايل قصيرة', 'رسايل طويلة')}`,
  ].join('\n');
}

export async function ownerUpdate(): Promise<string> {
  const r = await pool.query<T>(
    `SELECT id, title, assignee, status, outcome, issue,
            (created_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date AS today,
            COALESCE(updated_at, created_at) > now() - interval '24 hours' AS recent
       FROM ai_owner_tasks
      WHERE status <> 'cancelled'
        AND (status IN ('assigned','in_progress','blocked') OR COALESCE(updated_at, created_at) > now() - interval '24 hours'
             OR (created_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date)
      ORDER BY id`).catch(() => ({ rows: [] as T[] }));
  const day = new Intl.DateTimeFormat('ar-AE', { timeZone: 'Asia/Dubai', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  if (!r.rows.length) return `📋 ابديت ${day}\n\nما في طلبات مفتوحة ولا شي خلص اليوم.`;

  const out: string[] = [`📋 ابديت ${day}`, '', await assistantScorecard().catch(() => '')];
  // Today's meeting (she may have missed it): what the team finished and what is still going.
  const mt = await pool.query<{ data: { done?: string[]; doing?: string[] } }>(
    `SELECT data FROM ai_meetings WHERE day = (now() AT TIME ZONE 'Asia/Dubai')::date`).catch(() => ({ rows: [] as any[] }));
  const m = mt.rows[0]?.data;
  if (m && ((m.done?.length ?? 0) + (m.doing?.length ?? 0)) > 0) {
    out.push('', '📅 اجتماع اليوم ٥:٣٠ (اللي فاتج)');
    if (m.done?.length) out.push('*خلص ✅*', m.done.slice(0, 6).map((x: string) => `• ${short(x, 110)}`).join('\n'));
    if (m.doing?.length) out.push('', '*للحين ⏳*', m.doing.slice(0, 6).map((x: string) => `• ${short(x, 110)}`).join('\n'));
  }
  const mine = r.rows.filter((t) => t.today);
  out.push('', '🟣 طلباتج اليوم');
  out.push(mine.length ? mine.map((t) => line(t, true)).join('\n') : 'ما طلبتي شي جديد اليوم.');

  // Owner, 29 Nov: «وما قالت لي شو تبا مني». Right after her own requests: what we need from her.
  const asks = await openOwnerAsks();
  const blocked = r.rows.filter((t) => t.status === 'blocked' && /شيم|المالكة|اسأل|موافق|قرار|ردها/.test(`${t.issue ?? ''} ${t.title}`));
  out.push('', '❓ نحتاج منج');
  const needs = [...asks.map((a) => a.question), ...blocked.map((t) => `${short(t.title)}${t.issue ? `: ${short(t.issue, 80)}` : ''}`)];
  out.push(needs.length ? needs.map((q, i) => `${i + 1}. ${q}`).join('\n') : 'ولا شي، كل شي ماشي بدون ما نحتاجج.');
  const byTeam = new Map<string, T[]>();
  for (const t of r.rows) { if (t.today) continue; (byTeam.get(t.assignee) ?? byTeam.set(t.assignee, []).get(t.assignee)!).push(t); }
  if (byTeam.size) {
    out.push('', '👥 كل فريق');
    const teams = [...byTeam.entries()].sort((a, b) => b[1].filter((x) => x.status !== 'done').length - a[1].filter((x) => x.status !== 'done').length);
    for (const [who, list] of teams) {
      list.sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.id - b.id);
      const open = list.filter((x) => x.status !== 'done').length, done = list.length - open;
      out.push('', `${TEAM[who] ?? '👤'} ${SHOW(who)} · ${done ? `${done} خلص` : ''}${done && open ? ' · ' : ''}${open ? `${open} مفتوح` : ''}`);
      const shown = list.slice(0, 5);
      out.push(shown.map((t) => line(t, false)).join('\n'));
      if (list.length > shown.length) out.push(`… و${list.length - shown.length} غيرها`);
    }
  }
  out.push('', '✅ خلص · ⏳ شغالين · ⛔ متوقف · ⚪ ما بدوا');
  return out.join('\n');
}
