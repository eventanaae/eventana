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
import { dubaiHour } from '../util/dubai.js';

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
// Audit 11 Dec: a word inside another word is not a match («اكريليك» is not «ريل», «leads» is not «ads»).
const W = (alts: string) => new RegExp(`(^|[^\\p{L}\\p{N}])(${alts})(?=[^\\p{L}\\p{N}]|$)`, 'iu');
/**
 * Audit 11 Dec (8 Dec: three answers she wrote for customers became tasks for كفو / شيخة / سلطان and nobody
 * answered the customers): an order to answer a customer («رد على وعد…»، «قولي لها…») is customer work.
 */
export const CUSTOMER_REPLY = /(?:^\s*(?:\[[^\]]*\]\s*)?(?:رد|ردي|ردوا)\s+(?:على|عليها|عليه)|(?:^|\s)(?:قول|قولي|قولوا|قل)\s+(?:لها|له|لهم))(?=\s|$|[،,.:])/u;
const ROUTES: { who: string; dept: string; re: RegExp }[] = [
  { who: 'شيخة', dept: 'خدمة الزباين', re: CUSTOMER_REPLY },
  { who: 'حمدان', dept: 'الإعلانات', re: /إعلان|اعلان|ميزاني|حمل[ةه]|meta|\bads?\b|campaign/i },
  { who: 'كفو', dept: 'المحتوى والإنتاج', re: W('ريل|ريلز|الريل|الريلز|reels?|فيديو|الفيديو|موشن|مونتاج') },
  { who: 'مهرة', dept: 'المحتوى والإنتاج', re: /ستوري|story|stories/i },
  { who: 'ميثا', dept: 'المحتوى والإنتاج', re: /محتوى|كابشن|أفكار|افكار|caption|content|هوك/i },
  { who: 'مايد', dept: 'المحتوى والإنتاج', re: /تصوير|لقطات|صور الحفل|footage/i },
  // Owner, 29 Nov: customer service = شيخة (not حصة, who is paused). Customer tasks go to her.
  { who: 'شيخة', dept: 'خدمة الزباين', re: /زبون|زباين|عميل|متابع|follow|lead|استفسار|تعليق|كومنت|دي ?ام/i },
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

/**
 * Audit 11 Dec: free-text assignees nobody reads («شمة», «ميثاء», Arabic tasks for Marsha). Only the roster
 * is accepted; common spellings are mapped. Marsha reads English only and has no task list: her work goes
 * to Sheikha, who passes it to her.
 */
const ROSTER = ['شمّا', 'شيخة', 'سلطان', 'ذياب', 'حمدان', 'خليفة', 'حصة', 'راشد', 'مهرة', 'كفو', 'مايد', 'ميثا', 'نوف', 'مطر', 'سعيد', 'المحادثة الرئيسية'];
const ALIAS: Record<string, string> = {
  'شما': 'شمّا', 'شمة': 'شمّا', 'شمه': 'شمّا', 'ميثاء': 'ميثا', 'ميثه': 'ميثا', 'شيخه': 'شيخة', 'مهره': 'مهرة',
  'مارشا': 'شيخة', 'marsha': 'شيخة', 'ماجد': 'مايد',
};
export function canonicalAssignee(name: string | null | undefined): string | null {
  const t = String(name ?? '').trim();
  if (!t) return null;
  if (ROSTER.includes(t)) return t;
  const a = ALIAS[t] ?? ALIAS[t.toLowerCase()] ?? ALIAS[t.replace(/\u0651/g, '')];
  if (a) return a;
  throw new Error(`unknown assignee «${t.slice(0, 40)}»`);
}

export async function createTask(args: {
  title: string; detail?: string | null; source?: string; assignee?: string; department?: string;
  dueHours?: number; requestId?: number | null;
}): Promise<OwnerTask> {
  await ensureTable();
  const auto = routeTask(`${args.title} ${args.detail ?? ''}`);
  const who = canonicalAssignee(args.assignee);
  const forMarsha = /^(مارشا|marsha)$/i.test(String(args.assignee ?? '').trim());
  const r = await pool.query<OwnerTask>(
    `INSERT INTO ai_owner_tasks (title, detail, source, assignee, department, due_at, request_id)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6), $7) RETURNING *`,
    [args.title.slice(0, 300), args.detail?.slice(0, 2000) ?? null, args.source ?? 'whatsapp',
      who ?? auto.assignee, forMarsha ? 'العمليات' : (args.department?.trim() || auto.department),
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
  const assignee = canonicalAssignee(u.assignee);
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
      assignee, u.dueHours == null ? null : Math.round(u.dueHours)]);
  const task = r.rows[0] ?? null;
  if (!task) return { task: null, notified: false };
  if (task.request_id && (task.status === 'done' || task.status === 'cancelled')) {
    await pool.query(`UPDATE ai_team_requests SET status = 'done', done_at = now() WHERE id = $1`, [task.request_id]).catch(() => {});
  }
  const notified = await notifyResult(task.id);
  return { task, notified };
}

const short = (s: string | null | undefined, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

/** Shamma → owner, short. Same channel rules as /api/team/notify. Returns true if sent. */
export async function sendOwner(headline: string, details: string): Promise<boolean> {
  const h = dubaiHour();
  if (h < 9 || h >= 23) return false;
  const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  const { OWNER_PHONE } = await import('./owner.js');
  const one = (x: string) => x.replace(/\s*\n+\s*/g, ' • ').trim();
  const { mainLineWindowOpen } = await import('./ownerWindow.js');
  const r = (await mainLineWindowOpen(OWNER_PHONE))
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

/** Owner, 8 Dec: report pages (links) made for her go into Shamma's daily WhatsApp copy. */
export async function addReportLink(title: string, url: string): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_report_links (id SERIAL PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`INSERT INTO ai_report_links (title, url) VALUES ($1, $2)`, [title.slice(0, 120), url.slice(0, 500)]);
}
export async function listReportLinks(hours = 24): Promise<Array<{ title: string; url: string }>> {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_report_links (id SERIAL PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const r = await pool.query<{ title: string; url: string }>(`SELECT DISTINCT ON (url) title, url FROM ai_report_links WHERE created_at > now() - ($1 || ' hours')::interval ORDER BY url, id DESC`, [String(hours)]);
  return r.rows.slice(0, 8);
}

async function notifyResult(_id: number): Promise<boolean> {
  return false; // results are sent in the daily digest (sweepOwnerTasks), never one by one
}

/**
 * Owner rule (29 Nov, latest): NO WhatsApp to the owner at all — only the daily 5:30 MEETING on
 * the office floor, with everything in it; she answers Shamma there. So the API never pushes:
 * it keeps the digest, and Shamma's 17:25 meeting task reads it (GET /api/team/owner-digest),
 * presents it on the office floor, then marks it presented (POST /api/team/owner-digest/presented).
 */
export async function ownerDigest(): Promise<{ news: { id: number; headline: string; details: string; at: string }[];
  done: OwnerTask[]; stuck: OwnerTask[]; late: OwnerTask[]; openCount: number }> {
  await ensureTable(); await ensureDigest();
  const news = await pool.query<{ id: number; headline: string; details: string; at: string }>(
    `SELECT id, headline, details, to_char(created_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS at
       FROM ai_owner_digest WHERE sent_at IS NULL ORDER BY id LIMIT 100`);
  const results = await pool.query<OwnerTask>(`SELECT * FROM ai_owner_tasks
      WHERE result_notified_at IS NULL AND status IN ('done','blocked','failed') ORDER BY id LIMIT 100`);
  const late = await pool.query<OwnerTask>(`SELECT * FROM ai_owner_tasks
      WHERE status IN ('assigned','in_progress') AND (due_at < now() OR updated_at < now() - interval '24 hours')
        -- Audit 11 Dec: the same late list went into every day's meeting; once shown, a late task waits 3 days.
        AND (late_notified_at IS NULL OR late_notified_at < now() - interval '3 days') ORDER BY id LIMIT 50`);
  const open = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_owner_tasks WHERE status IN ('assigned','in_progress','blocked')`);
  return { news: news.rows, done: results.rows.filter((t) => t.status === 'done'),
    stuck: results.rows.filter((t) => t.status !== 'done'), late: late.rows, openCount: open.rows[0]?.n ?? 0 };
}

/** After the meeting showed them: mark these news lines and task results as presented. */
export async function markDigestPresented(newsIds: number[], taskIds: number[]): Promise<void> {
  await ensureTable(); await ensureDigest();
  if (newsIds.length) await pool.query(`UPDATE ai_owner_digest SET sent_at = now() WHERE id = ANY($1)`, [newsIds]);
  if (taskIds.length) await pool.query(`UPDATE ai_owner_tasks SET result_notified_at = now(), late_notified_at = now() WHERE id = ANY($1)`, [taskIds]);
}

/**
 * Nothing is pushed to the owner (meeting only). Audit 11 Dec: tasks nobody touched for 48 h sat as
 * «assigned» for days (#102, #104, #111). They now move to blocked with a reason, so the meeting shows
 * them as stuck once and Rashid's triage sees them. Returns how many were moved.
 */
export const UNTOUCHED_ISSUE = 'ما أحد اشتغل عليها ٤٨ ساعة (no owner / no update)';
export async function sweepOwnerTasks(): Promise<number> {
  await ensureTable();
  const r = await pool.query(`UPDATE ai_owner_tasks SET status = 'blocked', issue = COALESCE(issue, $1), updated_at = now(), result_notified_at = NULL
      WHERE status = 'assigned' AND updated_at < now() - interval '48 hours'`, [UNTOUCHED_ISSUE]);
  return r.rowCount ?? 0;
}
