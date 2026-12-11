/**
 * Execution records + watchdog for the AI team (recovery plan Phase 0, owner-approved 28 Nov).
 *
 * Every scheduled employee job reports its runs here:
 *   POST /api/team/runs            {job, scheduledFor?}                         → {run}
 *   POST /api/team/runs/:id        {status, deliverables?, evidence?, error?, blockers?, qa?, costUsd?, model?, tokens?}
 * A run is only "succeeded" with at least one deliverable (media id, message id, file, PR…);
 * otherwise it is stored as "unverified". The scheduler's own SUCCEEDED is never proof.
 *
 * The watchdog (API sweep, every ~5 min, 24/7) marks:
 *   - missed:    an expected slot passed (+grace) with no run reported
 *   - timed_out: a run still "running" after the job's timeout
 * and, for jobs with escalate = true, opens an owner task for «سلطان» (Shamma WhatsApps the owner).
 */
import { pool } from '../db/pool.js';

type Schedule =
  | { type: 'daily'; times: string[] }
  | { type: 'hourly'; from: number; to: number; minute: number }
  | { type: 'weekly'; dow: number; time: string }          // 0 = Sunday … 6 = Saturday (Dubai)
  | { type: 'monthly'; dom: number; time: string };

interface JobDef { key: string; employee: string; title: string; schedule: Schedule; graceMin?: number; timeoutMin?: number; until?: string }

/** The current Eventana scheduled jobs (raw/office/TASKS_FOR_MAIN_CHAT.md), Dubai times. */
export const JOBS: JobDef[] = [
  // Posting resumed 5 Dec (audit 7 Dec): the old 3 Dec end date hid every missed 10:00 post.
  { key: 'mahra_stories_post', employee: 'مهرة', title: 'نشر الستوري ١٠ الصبح', schedule: { type: 'daily', times: ['10:00'] }, graceMin: 90, until: '2026-12-31' },
  { key: 'mahra_stories_nightly', employee: 'مهرة', title: 'تحليل الستوري الليلي', schedule: { type: 'daily', times: ['22:37'] }, graceMin: 90, until: '2026-12-03' },
  { key: 'kafu_reel', employee: 'كفو', title: 'ريل اليوم', schedule: { type: 'daily', times: ['13:23'] }, graceMin: 120, timeoutMin: 480 },
  { key: 'hamdan_daily', employee: 'حمدان', title: 'مراجعة الإعلانات اليومية', schedule: { type: 'daily', times: ['11:17'] }, graceMin: 120 },
  { key: 'hamdan_weekly', employee: 'حمدان', title: 'تقرير الإعلانات الأسبوعي', schedule: { type: 'weekly', dow: 4, time: '12:43' }, graceMin: 120 },
  { key: 'hamdan_monthly', employee: 'حمدان', title: 'خطة الإعلانات الشهرية', schedule: { type: 'monthly', dom: 1, time: '10:22' }, graceMin: 180 },
  { key: 'majid_daily', employee: 'مايد', title: 'قائمة اللقطات', schedule: { type: 'daily', times: ['12:47'] }, graceMin: 120 },
  { key: 'dhiab_daily', employee: 'ذياب', title: 'فحص الموقع', schedule: { type: 'daily', times: ['09:23'] }, graceMin: 120 },
  { key: 'maitha_weekly', employee: 'ميثا', title: 'أفكار المحتوى الأسبوعية', schedule: { type: 'weekly', dow: 6, time: '13:17' }, graceMin: 180 },
  { key: 'khalifa_weekly', employee: 'خليفة', title: 'تقرير الربح الأسبوعي', schedule: { type: 'weekly', dow: 4, time: '13:13' }, graceMin: 180 },
  { key: 'matar_weekly', employee: 'مطر', title: 'الشركات وتابي', schedule: { type: 'weekly', dow: 1, time: '12:27' }, graceMin: 180 },
  { key: 'nouf_monthly', employee: 'نوف', title: 'أفكار الخدمات الشهرية', schedule: { type: 'monthly', dom: 3, time: '12:37' }, graceMin: 180 },
  { key: 'sultan_meta', employee: 'سلطان', title: 'فحص توثيق ميتا', schedule: { type: 'daily', times: ['10:47'] }, graceMin: 120 },
  { key: 'sultan_gap_audit', employee: 'سلطان', title: 'فحص الثغرات الأسبوعي', schedule: { type: 'weekly', dow: 3, time: '11:37' }, graceMin: 180 },
  { key: 'sheikha_hourly', employee: 'شيخة', title: 'طلبات سلطان لمارشا', schedule: { type: 'daily', times: ['10:13', '14:13', '18:13'] }, graceMin: 75, timeoutMin: 60 }, // sweep 12 Dec: it runs 3 times a day since 8 Dec (8 «missed» rows a day)
  { key: 'shamma_1712', employee: 'شمّا', title: 'تذكير الاجتماع ومزامنة المكتب', schedule: { type: 'daily', times: ['17:12'] }, graceMin: 60 },
  { key: 'shamma_1725', employee: 'شمّا', title: 'اجتماع ٥:٣٠', schedule: { type: 'daily', times: ['17:25'] }, graceMin: 60 },
  { key: 'rashid_daily', employee: 'راشد', title: 'متابعة المدير العام اليومية', schedule: { type: 'daily', times: ['16:47'] }, graceMin: 120 }, // audit 11 Dec: it runs at 16:48, not 19:37
  { key: 'rashid_weekly', employee: 'راشد', title: 'المراجعة الأسبوعية (الخميس)', schedule: { type: 'weekly', dow: 4, time: '16:43' }, graceMin: 120 },
  { key: 'training_weekly', employee: 'شمّا', title: 'التدريب الأسبوعي للتيم', schedule: { type: 'weekly', dow: 5, time: '15:17' }, graceMin: 180, timeoutMin: 180 },
];

/**
 * Jobs that no longer run (audit 7 Dec). Their ai_jobs rows are kept so old run history stays
 * readable, but they are disabled on boot, so the watchdog never marks a slot missed and
 * /runs/health expects nothing from them:
 *   - hessa_daily:    Hessa retired 29 Nov (customer service moved to Sheikha).
 *   - rashid_monthly: folded into Rashid's Thursday weekly review (first Thursday covers the month).
 *   - shamma_2107:    the 21:07 task was disabled.
 */
export const RETIRED_JOBS = ['hessa_daily', 'rashid_monthly', 'shamma_2107'] as const;
/** Audit 11 Dec: sheikha_hourly was kept off escalation while its schedule said hourly (sweep 12 Dec: now its 3 real times). */
export const NO_ESCALATE = ['sheikha_hourly'] as const;

let ready: Promise<void> | null = null;
export function ensureTables(): Promise<void> {
  ready ??= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_jobs (
        key TEXT PRIMARY KEY, employee TEXT NOT NULL, title TEXT NOT NULL, schedule JSONB NOT NULL,
        grace_min INT NOT NULL DEFAULT 90, timeout_min INT NOT NULL DEFAULT 120, until DATE,
        enabled BOOLEAN NOT NULL DEFAULT true, escalate BOOLEAN NOT NULL DEFAULT false,
        watch_from TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_runs (
        id BIGSERIAL PRIMARY KEY, job_key TEXT NOT NULL, employee TEXT NOT NULL,
        scheduled_for TIMESTAMPTZ, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
        status TEXT NOT NULL,             -- running|succeeded|unverified|failed|blocked|skipped|missed|timed_out
        deliverables JSONB, evidence JSONB, error TEXT, blockers TEXT, attempt INT NOT NULL DEFAULT 1,
        qa_result TEXT, cost_usd NUMERIC(10,4), model TEXT, input_tokens INT, output_tokens INT,
        source TEXT NOT NULL DEFAULT 'chat-task', escalated_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ai_runs_missed_uq ON ai_runs (job_key, scheduled_for) WHERE status = 'missed'`);
    await pool.query(`CREATE INDEX IF NOT EXISTS ai_runs_job_time ON ai_runs (job_key, COALESCE(started_at, scheduled_for, created_at) DESC)`);
    for (const j of JOBS) {
      await pool.query(`INSERT INTO ai_jobs (key, employee, title, schedule, grace_min, timeout_min, until)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (key) DO UPDATE SET employee = EXCLUDED.employee, title = EXCLUDED.title, schedule = EXCLUDED.schedule,
            grace_min = EXCLUDED.grace_min, timeout_min = EXCLUDED.timeout_min, until = EXCLUDED.until, updated_at = now()`,
        [j.key, j.employee, j.title, JSON.stringify(j.schedule), j.graceMin ?? 90, j.timeoutMin ?? 120, j.until ?? null]);
    }
    await pool.query(`UPDATE ai_jobs SET enabled = false, updated_at = now() WHERE key = ANY($1::text[]) AND enabled`, [[...RETIRED_JOBS]]);
    // Audit 11 Dec: escalation was off on all 23 jobs, so the watchdog never opened a task (0 escalations). Switch it on
    // ONCE for every job except NO_ESCALATE (a later POST /api/team/jobs/:key {escalate:false} is kept).
    await pool.query(`CREATE TABLE IF NOT EXISTS app_kv (k TEXT PRIMARY KEY)`).catch(() => {});
    const once = await pool.query(`INSERT INTO app_kv (k) VALUES ('ai_jobs_escalate_on_11dec') ON CONFLICT DO NOTHING RETURNING k`).catch(() => ({ rowCount: 0 }));
    if (once.rowCount) await pool.query(`UPDATE ai_jobs SET escalate = true, updated_at = now() WHERE NOT (key = ANY($1::text[]))`, [[...NO_ESCALATE]]);
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

const DUBAI_MS = 4 * 3600 * 1000;
/**
 * End of a job's last day (`until`, a Dubai date) as a Dubai wall-clock instant in ms, or Infinity.
 * pg returns DATE columns as a Date at UTC midnight, so `until + 'T23:59:59Z'` was an Invalid Date
 * and the end date was never honoured (audit 30 Nov).
 */
export function untilEndMs(until: unknown): number {
  if (until == null || until === '') return Infinity;
  const day = until instanceof Date ? until.toISOString().slice(0, 10) : String(until).slice(0, 10);
  const t = new Date(day + 'T23:59:59Z').getTime();
  return Number.isFinite(t) ? t : Infinity;
}
/** Is this expected slot (a UTC instant) after the job's end date? Compared in Dubai time. */
export const afterUntil = (slot: Date, until: unknown) => slot.getTime() + DUBAI_MS > untilEndMs(until);
/** UTC Date for a Dubai wall-clock day (y,m,d) and "HH:MM". */
function dubaiToUtc(y: number, m: number, d: number, hhmm: string): Date {
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m, d, h, mi) - DUBAI_MS);
}

/** Expected slots of a schedule within [from, to]. */
export function expectedSlots(s: Schedule, from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const start = new Date(from.getTime() + DUBAI_MS); start.setUTCHours(0, 0, 0, 0);
  for (let day = new Date(start); day.getTime() - DUBAI_MS <= to.getTime(); day = new Date(day.getTime() + 86_400_000)) {
    const y = day.getUTCFullYear(), m = day.getUTCMonth(), d = day.getUTCDate(), dow = day.getUTCDay();
    const times: string[] =
      s.type === 'daily' ? s.times
      : s.type === 'hourly' ? Array.from({ length: s.to - s.from + 1 }, (_, i) => `${String(s.from + i).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}`)
      : s.type === 'weekly' ? (dow === s.dow ? [s.time] : [])
      : (d === s.dom ? [s.time] : []);
    for (const t of times) {
      const at = dubaiToUtc(y, m, d, t);
      if (at >= from && at <= to) out.push(at);
    }
  }
  return out;
}

/** Who reported a run: a short lowercase label (e.g. "runner"), else the default "chat-task". */
export function runSource(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return /^[a-z][a-z0-9_-]{0,23}$/.test(s) ? s : 'chat-task';
}

export async function startRun(jobKey: string, scheduledFor?: string | null, source = 'chat-task') {
  await ensureTables();
  const j = await pool.query<{ employee: string }>(`SELECT employee FROM ai_jobs WHERE key = $1`, [jobKey]);
  if (!j.rows[0]) throw new Error(`unknown job ${jobKey}`);
  // A late report for a slot the watchdog already marked missed revives that slot.
  const r = await pool.query(`INSERT INTO ai_runs (job_key, employee, scheduled_for, started_at, status, source)
      VALUES ($1, $2, $3, now(), 'running', $4) RETURNING *`, [jobKey, j.rows[0].employee, scheduledFor ?? null, source]);
  return r.rows[0];
}

export async function finishRun(id: number, u: {
  status: string; deliverables?: unknown; evidence?: unknown; error?: string; blockers?: string; qa?: string;
  costUsd?: number; model?: string; inputTokens?: number; outputTokens?: number;
}) {
  await ensureTables();
  const allowed = ['succeeded', 'failed', 'blocked', 'skipped'];
  if (!allowed.includes(u.status)) throw new Error('status must be succeeded|failed|blocked|skipped');
  const hasDeliverable = u.deliverables != null && (Array.isArray(u.deliverables) ? u.deliverables.length > 0
    : typeof u.deliverables === 'object' ? Object.keys(u.deliverables as object).length > 0 : String(u.deliverables).trim() !== '');
  const status = u.status === 'succeeded' && !hasDeliverable ? 'unverified' : u.status;
  const r = await pool.query(`UPDATE ai_runs SET status = $2, finished_at = now(),
        deliverables = COALESCE($3::jsonb, deliverables), evidence = COALESCE($4::jsonb, evidence),
        error = COALESCE($5, error), blockers = COALESCE($6, blockers), qa_result = COALESCE($7, qa_result),
        cost_usd = COALESCE($8, cost_usd), model = COALESCE($9, model),
        input_tokens = COALESCE($10, input_tokens), output_tokens = COALESCE($11, output_tokens)
      WHERE id = $1 RETURNING *`,
    [id, status, u.deliverables == null ? null : JSON.stringify(u.deliverables), u.evidence == null ? null : JSON.stringify(u.evidence),
      u.error ?? null, u.blockers ?? null, u.qa ?? null, u.costUsd ?? null, u.model ?? null, u.inputTokens ?? null, u.outputTokens ?? null]);
  return r.rows[0] ?? null;
}

export async function listRuns(opts: { job?: string; hours?: number } = {}) {
  await ensureTables();
  const params: unknown[] = [Math.min(Math.max(opts.hours ?? 48, 1), 24 * 31)];
  let where = `COALESCE(started_at, scheduled_for, created_at) > now() - make_interval(hours => $1)`;
  if (opts.job) { params.push(opts.job); where += ` AND job_key = $2`; }
  const r = await pool.query(`SELECT id, job_key, employee, status, attempt, error, blockers, qa_result, cost_usd, model, deliverables,
      to_char(scheduled_for AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS scheduled_for,
      to_char(started_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS started_at,
      to_char(finished_at AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD HH24:MI') AS finished_at
    FROM ai_runs WHERE ${where} ORDER BY COALESCE(started_at, scheduled_for, created_at) DESC LIMIT 500`, params);
  return r.rows;
}

/** Health per job over the last N days: expected vs reported vs verified. */
export async function jobHealth(days = 7) {
  await ensureTables();
  const jobs = await pool.query<{ key: string; employee: string; title: string; schedule: Schedule; watch_from: Date; until: string | null; enabled: boolean; escalate: boolean }>(
    `SELECT key, employee, title, schedule, watch_from, until, enabled, escalate FROM ai_jobs ORDER BY employee, key`);
  const now = new Date(); const from = new Date(now.getTime() - days * 86_400_000);
  const out = [];
  for (const j of jobs.rows) {
    const runs = await pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM ai_runs
        WHERE job_key = $1 AND COALESCE(started_at, scheduled_for) >= $2 GROUP BY status`, [j.key, from]);
    const by = Object.fromEntries(runs.rows.map((r) => [r.status, r.n]));
    // A job with an end date (`until`) expects no slot after that day (same rule as the watchdog below).
    // A disabled job expects nothing (the watchdog skips it too), so it can't show as "missed".
    const expected = !j.enabled ? 0 : expectedSlots(j.schedule, new Date(Math.max(from.getTime(), new Date(j.watch_from).getTime())), now)
      .filter((slot) => !afterUntil(slot, j.until)).length;
    out.push({ key: j.key, employee: j.employee, title: j.title, enabled: j.enabled, escalate: j.escalate, expected, runs: by,
      verified: by.succeeded ?? 0 });
  }
  return out;
}

/** API sweep hook. Never throws. */
export async function sweepAiRuns(): Promise<void> {
  try {
    await ensureTables();
    // 1) Stuck runs → timed_out.
    await pool.query(`UPDATE ai_runs r SET status = 'timed_out', finished_at = now(), error = COALESCE(error, 'no finish reported before timeout')
        FROM ai_jobs j WHERE r.job_key = j.key AND r.status = 'running' AND r.started_at < now() - make_interval(mins => j.timeout_min)`);
    // 2) Missed slots (only since the job started being watched, and only within the last 2 days).
    const jobs = await pool.query<{ key: string; employee: string; title: string; schedule: Schedule; grace_min: number; watch_from: Date; until: string | null; escalate: boolean }>(
      `SELECT key, employee, title, schedule, grace_min, watch_from, until, escalate FROM ai_jobs WHERE enabled`);
    const now = Date.now();
    for (const j of jobs.rows) {
      const lo = new Date(Math.max(new Date(j.watch_from).getTime(), now - 2 * 86_400_000));
      const hi = new Date(now - j.grace_min * 60_000);
      if (hi <= lo) continue;
      for (const slot of expectedSlots(j.schedule, lo, hi)) {
        if (afterUntil(slot, j.until)) continue;
        const near = await pool.query(`SELECT 1 FROM ai_runs WHERE job_key = $1 AND status <> 'missed'
            AND COALESCE(started_at, scheduled_for) BETWEEN $2::timestamptz - interval '30 minutes' AND $2::timestamptz + make_interval(mins => $3) LIMIT 1`,
          [j.key, slot, j.grace_min]);
        if (near.rows.length) continue;
        const ins = await pool.query<{ id: number }>(`INSERT INTO ai_runs (job_key, employee, scheduled_for, status, source, error)
            VALUES ($1, $2, $3, 'missed', 'watchdog', 'no run reported for this slot') ON CONFLICT DO NOTHING RETURNING id`,
          [j.key, j.employee, slot]);
        if (ins.rows[0] && j.escalate) {
          try {
            const { createTask, updateTask } = await import('./ownerTasks.js');
            const dubai = new Date(slot.getTime() + DUBAI_MS).toISOString().slice(11, 16);
            const t = await createTask({ title: `مهمة فاتت: ${j.title} (${j.employee}) ${dubai}`, source: 'watchdog', assignee: 'سلطان', department: 'التقنية', dueHours: 6 });
            await updateTask(t.id, { status: 'blocked', issue: `ما وصل أي تشغيل لـ ${j.title} الساعة ${dubai}. سلطان يشيّك ويعيد تشغيلها` });
            await pool.query(`UPDATE ai_runs SET escalated_at = now() WHERE id = $1`, [ins.rows[0].id]);
          } catch (err) { console.error('[ai-runs] escalate failed:', (err as Error).message); }
        }
      }
    }
    // 3) Blocked streaks: a job whose last BLOCKED_STREAK finished runs were all
    //    "blocked" escalates like a missed slot — once per job per Dubai day.
    for (const j of jobs.rows) {
      if (!j.escalate) continue;
      try { await escalateBlockedStreak(j); } catch (err) { console.error('[ai-runs] blocked escalate failed:', (err as Error).message); }
    }
  } catch (err) {
    console.error('[ai-runs] sweep failed:', (err as Error).message);
  }
}

/** How many blocked runs in a row escalate a job to the owner. */
export const BLOCKED_STREAK = 3;

/**
 * Open an owner task (same path as a missed slot) when the job's last BLOCKED_STREAK
 * finished runs are all "blocked". Never twice for one job on the same Dubai day.
 * Returns true when it escalated.
 */
export async function escalateBlockedStreak(j: { key: string; employee: string; title: string }): Promise<boolean> {
  const last = await pool.query<{ id: number; status: string; blockers: string | null; error: string | null }>(
    `SELECT id, status, blockers, error FROM ai_runs WHERE job_key = $1 AND status <> 'running'
      ORDER BY COALESCE(started_at, scheduled_for, created_at) DESC, id DESC LIMIT $2`, [j.key, BLOCKED_STREAK]);
  if (last.rows.length < BLOCKED_STREAK || last.rows.some((r) => r.status !== 'blocked')) return false;
  const today = await pool.query(
    `SELECT 1 FROM ai_runs WHERE job_key = $1 AND status = 'blocked' AND escalated_at IS NOT NULL
        AND (escalated_at AT TIME ZONE 'Asia/Dubai')::date = (now() AT TIME ZONE 'Asia/Dubai')::date LIMIT 1`, [j.key]);
  if (today.rows.length) return false;
  // Claim first (latest run), so two sweeps racing cannot both open a task.
  const claim = await pool.query(`UPDATE ai_runs SET escalated_at = now() WHERE id = $1 AND escalated_at IS NULL RETURNING id`, [last.rows[0].id]);
  if (!claim.rows.length) return false;
  const why = (last.rows[0].blockers ?? last.rows[0].error ?? '').trim().slice(0, 200);
  const { createTask, updateTask } = await import('./ownerTasks.js');
  const t = await createTask({ title: `مهمة متوقفة ${BLOCKED_STREAK} مرات: ${j.title} (${j.employee})`, source: 'watchdog', assignee: 'سلطان', department: 'التقنية', dueHours: 6 });
  await updateTask(t.id, { status: 'blocked', issue: `آخر ${BLOCKED_STREAK} تشغيلات لـ ${j.title} كلها متوقفة${why ? `: ${why}` : ''}. سلطان يشيّك ويحل السبب` });
  return true;
}
