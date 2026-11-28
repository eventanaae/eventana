/**
 * Owner task protocol (owner, 28 Nov 2026 — "Mandatory Task Delegation & Reporting Protocol").
 *
 * Every request the owner «شيم» gives (WhatsApp to Shamma, or in the main chat) becomes a
 * tracked task with ONE responsible AI employee. The employee reports the result here
 * (POST /api/team/tasks/:id). This module — running inside the API, 24/7, independent of any
 * Claude chat — then makes «شمّا» WhatsApp the owner:
 *   - when a task is done      → «✅ <title>: <outcome>»
 *   - when blocked / failed    → «⚠️ <title>: <issue>»
 *   - when it is overdue (past due, or no update for 24 h) → «⏳ <title> متأخرة …», at most once a day per task.
 * Nothing is dropped silently: a task stays open until it is done, cancelled or failed with a reason.
 * Messages to the owner only go out 09:00–23:00 Dubai (overnight ones wait for the next sweep).
 */
import { pool } from '../db/pool.js';

export type TaskStatus = 'assigned' | 'in_progress' | 'done' | 'blocked' | 'failed' | 'cancelled';
const OPEN: TaskStatus[] = ['assigned', 'in_progress', 'blocked'];

export interface OwnerTask {
  id: number; title: string; detail: string | null; source: string; assignee: string;
  department: string; status: TaskStatus; outcome: string | null; issue: string | null;
  due_at: string; created_at: string; updated_at: string;
}

let ready: Promise<void> | null = null;
export function ensureTable(): Promise<void> {
  ready ??= pool.query(`CREATE TABLE IF NOT EXISTS ai_owner_tasks (
      id                 BIGSERIAL PRIMARY KEY,
      title              TEXT NOT NULL,
      detail             TEXT,
      source             TEXT NOT NULL DEFAULT 'whatsapp',
      assignee           TEXT NOT NULL,
      department         TEXT NOT NULL,
      status             TEXT NOT NULL DEFAULT 'assigned',
      outcome            TEXT,
      issue              TEXT,
      request_id         BIGINT,
      due_at             TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours',
      created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      result_notified_at TIMESTAMPTZ,
      late_notified_at   TIMESTAMPTZ
    )`).then(() => undefined).catch((err) => { ready = null; throw err; });
  return ready;
}

/**
 * Who owns what (from .claude/skills/eventana-team/SKILL.md roster). First match wins;
 * the default is Shamma, who coordinates and re-assigns.
 */
const ROUTES: { who: string; dept: string; re: RegExp }[] = [
  { who: 'حمدان', dept: 'الإعلانات', re: /إعلان|اعلان|ميزاني|حمل[ةه]|meta|ads?\b|campaign/i },
  { who: 'كفو', dept: 'المحتوى والإنتاج', re: /ريل|reel|فيديو|موشن|مونتاج/i },
  { who: 'مهرة', dept: 'المحتوى والإنتاج', re: /ستوري|story|stories/i },
  { who: 'ميثا', dept: 'المحتوى والإنتاج', re: /محتوى|كابشن|أفكار|افكار|caption|content|هوك/i },
  { who: 'مايد', dept: 'المحتوى والإنتاج', re: /تصوير|لقطات|صور الحفل|footage/i },
  { who: 'حصة', dept: 'خدمة الزباين', re: /زبون|زباين|عميل|متابع|follow|lead|استفسار|تعليق|كومنت|دي ?ام/i },
  { who: 'شيخة', dept: 'العمليات', re: /مارشا|marsha|مخزون|موردين|مورد|طباعة|حجز|فاتور|رسيت|receipt|booking/i },
  { who: 'خليفة', dept: 'المالية', re: /ربح|أرباح|ارباح|مصاريف|مالي|حساب|كويك|quickbooks|finance|دخل|تكلف/i },
  { who: 'مطر', dept: 'الشركات', re: /شرك[ةه]|شركات|مدارس|مدرسة|b2b|تابي|تمارا|tabby|tamara|عقد/i },
  { who: 'نوف', dept: 'الابتكار', re: /باقة جديد|خدمة جديد|فكرة جديد|ابتكار|innovation/i },
  { who: 'ذياب', dept: 'التقنية', re: /موقع|website|صفحة|تطبيق|app|أوبس|اوبس|ops|داشبورد|dashboard|باق[ةه] في الموقع/i },
  { who: 'سلطان', dept: 'التقنية', re: /لابتوب|ربط|واتساب|whatsapp|0777|360|نظام|system|connect|integrat|مفتاح/i },
];
export function routeTask(text: string): { assignee: string; department: string } {
  for (const r of ROUTES) if (r.re.test(text)) return { assignee: r.who, department: r.dept };
  return { assignee: 'شمّا', department: 'السكرتارية' };
}

export async function createTask(args: {
  title: string; detail?: string | null; source?: string; assignee?: string; department?: string;
  dueHours?: number; requestId?: number | null;
}): Promise<OwnerTask> {
  await ensureTable();
  const auto = routeTask(`${args.title} ${args.detail ?? ''}`);
  const r = await pool.query<OwnerTask>(
    `INSERT INTO ai_owner_tasks (title, detail, source, assignee, department, due_at, request_id)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6), $7) RETURNING *`,
    [args.title.slice(0, 300), args.detail?.slice(0, 2000) ?? null, args.source ?? 'whatsapp',
      args.assignee?.trim() || auto.assignee, args.department?.trim() || auto.department,
      Math.min(Math.max(Math.round(args.dueHours ?? 24), 1), 24 * 14), args.requestId ?? null]);
  return r.rows[0];
}

export async function listTasks(opts: { open?: boolean; assignee?: string } = {}): Promise<OwnerTask[]> {
  await ensureTable();
  const where: string[] = []; const params: unknown[] = [];
  if (opts.open) { params.push(OPEN); where.push(`status = ANY($${params.length})`); }
  if (opts.assignee) { params.push(opts.assignee); where.push(`assignee = $${params.length}`); }
  const r = await pool.query<OwnerTask>(`SELECT id, title, detail, source, assignee, department, status, outcome, issue,
      to_char(due_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS due_at,
      to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS created_at,
      to_char(updated_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS updated_at
    FROM ai_owner_tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`, params);
  return r.rows;
}

/** An employee reports progress or the result. Done/blocked/failed reach the owner via Shamma. */
export async function updateTask(id: number, u: {
  status?: TaskStatus; outcome?: string; issue?: string; assignee?: string; dueHours?: number;
}): Promise<{ task: OwnerTask | null; notified: boolean }> {
  await ensureTable();
  const valid: TaskStatus[] = ['assigned', 'in_progress', 'done', 'blocked', 'failed', 'cancelled'];
  if (u.status && !valid.includes(u.status)) throw new Error('bad status');
  const r = await pool.query<OwnerTask & { request_id: number | null }>(
    `UPDATE ai_owner_tasks SET
        status = COALESCE($2, status), outcome = COALESCE($3, outcome), issue = COALESCE($4, issue),
        assignee = COALESCE($5, assignee),
        due_at = CASE WHEN $6::int IS NULL THEN due_at ELSE now() + make_interval(hours => $6::int) END,
        updated_at = now(),
        result_notified_at = CASE WHEN $2 IS NOT NULL AND $2 <> status THEN NULL ELSE result_notified_at END,
        late_notified_at = CASE WHEN $6::int IS NOT NULL THEN NULL ELSE late_notified_at END
      WHERE id = $1 RETURNING *`,
    [id, u.status ?? null, u.outcome?.slice(0, 1000) ?? null, u.issue?.slice(0, 1000) ?? null,
      u.assignee?.trim() || null, u.dueHours == null ? null : Math.round(u.dueHours)]);
  const task = r.rows[0] ?? null;
  if (!task) return { task: null, notified: false };
  if (task.request_id && (task.status === 'done' || task.status === 'cancelled')) {
    await pool.query(`UPDATE ai_team_requests SET status = 'done', done_at = now() WHERE id = $1`, [task.request_id]).catch(() => {});
  }
  const notified = await notifyResult(task.id);
  return { task, notified };
}

const dubaiHour = () => new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
const short = (s: string | null | undefined, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

/** Shamma → owner, short. Same channel rules as /api/team/notify. Returns true if sent. */
async function sendOwner(headline: string, details: string): Promise<boolean> {
  const h = dubaiHour();
  if (h < 9 || h >= 23) return false;
  const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  const { OWNER_PHONE } = await import('./owner.js');
  const one = (x: string) => x.replace(/\s*\n+\s*/g, ' • ').trim();
  const open24 = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE direction = 'in' AND right(phone, 9) = '566069616'
      AND created_at > now() - interval '23 hours' LIMIT 1`).catch(() => ({ rows: [] }));
  const r = open24.rows.length
    ? await sendWhatsAppText({ to: OWNER_PHONE, body: `${headline}\n${details}`, fromStaff: true })
    : await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', one(headline), one(details)], fromStaff: true });
  if (!r.ok) { console.error('[owner-tasks] send failed:', r.error ?? 'unknown'); return false; }
  await pool.query(`INSERT INTO ai_team_notify_log (to_name, headline) VALUES ('Sheem', $1)`, [headline]).catch(() => {});
  const { recordOutboundMessage } = await import('./whatsappLeads.js');
  await recordOutboundMessage({ phone: OWNER_PHONE, body: `${headline}\n${details}`, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
  return true;
}

/**
 * Owner rule (29 Nov): «Shamma tells me everything on WhatsApp — no disturbing me unless I ask».
 * So nothing is pushed to the owner during the day. Results, blocks, delays and every team
 * news item go into ONE digest that Shamma sends once a day after the 5:30 meeting (17:45–22:59
 * Dubai). When the owner writes to Shamma herself, Shamma answers at once (owner.ts) — that is
 * "when I ask".
 */
let digestReady: Promise<void> | null = null;
function ensureDigest(): Promise<void> {
  digestReady ??= pool.query(`CREATE TABLE IF NOT EXISTS ai_owner_digest (
      id BIGSERIAL PRIMARY KEY, headline TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`).then(() => undefined)
    .catch((err) => { digestReady = null; throw err; });
  return digestReady;
}

/** Queue one line for today's WhatsApp digest to the owner (used by /api/team/notify to:"Sheem"). */
export async function queueOwnerDigest(headline: string, details: string): Promise<void> {
  await ensureDigest();
  await pool.query(`INSERT INTO ai_owner_digest (headline, details) VALUES ($1, $2)`, [headline.slice(0, 120), details.slice(0, 1200)]);
}

async function notifyResult(_id: number): Promise<boolean> {
  return false; // results are sent in the daily digest (sweepOwnerTasks), never one by one
}

export async function sweepOwnerTasks(): Promise<void> {
  try {
    await ensureTable(); await ensureDigest();
    const now = new Date(Date.now() + 4 * 3600 * 1000);
    const h = now.getUTCHours(), m = now.getUTCMinutes();
    if (h < 17 || (h === 17 && m < 45) || h >= 23) return;
    // Once a day: skip if a digest already went out today (Dubai).
    const sentToday = await pool.query(`SELECT 1 FROM ai_team_notify_log WHERE to_name = 'Sheem' AND headline = 'شمّا: تحديث اليوم'
        AND (created_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date LIMIT 1`);
    if (sentToday.rows.length) return;

    const news = await pool.query<{ id: number; headline: string; details: string }>(
      `SELECT id, headline, details FROM ai_owner_digest WHERE sent_at IS NULL ORDER BY id LIMIT 40`);
    const results = await pool.query<OwnerTask>(`SELECT * FROM ai_owner_tasks
        WHERE result_notified_at IS NULL AND status IN ('done','blocked','failed') ORDER BY id LIMIT 30`);
    const late = await pool.query<OwnerTask>(`SELECT * FROM ai_owner_tasks
        WHERE status IN ('assigned','in_progress') AND (due_at < now() OR updated_at < now() - interval '24 hours')
          AND (late_notified_at IS NULL OR late_notified_at < now() - interval '24 hours') ORDER BY id LIMIT 10`);
    const open = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_owner_tasks WHERE status IN ('assigned','in_progress','blocked')`);
    if (!news.rows.length && !results.rows.length && !late.rows.length) return;

    const lines: string[] = [];
    for (const n of news.rows) lines.push(`• ${short(n.headline, 60)}${n.details ? ': ' + short(n.details, 300) : ''}`);
    const done = results.rows.filter((t) => t.status === 'done');
    const stuck = results.rows.filter((t) => t.status !== 'done');
    if (done.length) lines.push('', `✅ خلصت (${done.length}):`, ...done.map((t) => `- ${t.id}: ${short(t.title, 55)}${t.outcome ? ' — ' + short(t.outcome, 120) : ''}`));
    if (stuck.length) lines.push('', `⚠️ متوقفة (${stuck.length}):`, ...stuck.map((t) => `- ${t.id}: ${short(t.title, 55)} — ${short(t.issue, 120) || 'بدون سبب'}`));
    if (late.rows.length) lines.push('', `⏳ متأخرة (${late.rows.length}):`, ...late.rows.map((t) => `- ${t.id}: ${short(t.title, 55)} (${t.assignee})`));
    lines.push('', `مهامج المفتوحة: ${open.rows[0]?.n ?? 0}`);
    const body = lines.join('\n').slice(0, 3500);
    const ok = await sendOwner('شمّا: تحديث اليوم', body);
    if (!ok) return;
    if (news.rows.length) await pool.query(`UPDATE ai_owner_digest SET sent_at = now() WHERE id = ANY($1)`, [news.rows.map((r) => r.id)]);
    if (results.rows.length) await pool.query(`UPDATE ai_owner_tasks SET result_notified_at = now() WHERE id = ANY($1)`, [results.rows.map((r) => r.id)]);
    if (late.rows.length) await pool.query(`UPDATE ai_owner_tasks SET late_notified_at = now() WHERE id = ANY($1)`, [late.rows.map((r) => r.id)]);
  } catch (err) {
    console.error('[owner-tasks] digest failed:', (err as Error).message);
  }
}
