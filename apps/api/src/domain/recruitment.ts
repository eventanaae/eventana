import { pool } from '../db/pool.js';

/** Owner, 30 Nov: the 16 recruitment stages. Every candidate has a stage, next action, owner and deadline. */
export const STAGES = [
  'vacancy_approved', 'advertised', 'applied', 'cv_screening', 'contacted', 'interview_scheduled',
  'interview_done', 'assessment_done', 'shortlisted', 'ceo_interview', 'decision', 'offer_approved',
  'offer_accepted', 'documents', 'onboarding', 'closed',
] as const;
const FINAL = new Set(['closed']);

export async function hrDashboard() {
  const vac = await pool.query(`SELECT v.id, v.title, v.status, v.salary_min, v.salary_max, v.headcount,
      (SELECT count(*) FROM hr_candidates c WHERE c.vacancy_id = v.id)::int AS candidates,
      (SELECT count(*) FROM hr_candidates c WHERE c.vacancy_id = v.id AND c.stage IN ('shortlisted','ceo_interview'))::int AS shortlisted
    FROM hr_vacancies v WHERE v.status <> 'closed' ORDER BY v.id`);
  const byStage = await pool.query(`SELECT stage, count(*)::int AS n FROM hr_candidates WHERE rejected_at IS NULL GROUP BY 1`);
  const overdue = await pool.query(`SELECT c.id, c.name, c.stage, c.next_action, c.follow_up_at, v.title
      FROM hr_candidates c LEFT JOIN hr_vacancies v ON v.id = c.vacancy_id
     WHERE c.rejected_at IS NULL AND c.stage <> 'closed' AND (c.follow_up_at IS NULL OR c.follow_up_at < now())
     ORDER BY c.follow_up_at NULLS FIRST LIMIT 50`);
  return { stages: STAGES, vacancies: vac.rows, byStage: byStage.rows, overdue: overdue.rows };
}

export async function saveVacancy(b: Record<string, unknown>) {
  const fields = ['title', 'department', 'status', 'salary_min', 'salary_max', 'headcount', 'brief'] as const;
  if (b.id) {
    const sets: string[] = [], vals: unknown[] = [b.id];
    for (const f of fields) if (b[f] !== undefined) { vals.push(b[f]); sets.push(`${f} = $${vals.length}`); }
    if (b.channels !== undefined) { vals.push(JSON.stringify(b.channels)); sets.push(`channels = $${vals.length}`); }
    if (b.status === 'approved') sets.push('approved_at = COALESCE(approved_at, now())');
    if (b.status === 'closed') sets.push('closed_at = now()');
    const r = await pool.query(`UPDATE hr_vacancies SET ${[...sets, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING *`, vals);
    return r.rows[0] ?? null;
  }
  if (!b.title) throw new Error('title required');
  const r = await pool.query(`INSERT INTO hr_vacancies (title, department, status, salary_min, salary_max, headcount, brief, channels)
      VALUES ($1,$2,COALESCE($3,'draft'),$4,$5,COALESCE($6,1),$7,$8) RETURNING *`,
    [b.title, b.department ?? null, b.status ?? null, b.salary_min ?? null, b.salary_max ?? null, b.headcount ?? null, b.brief ?? null, JSON.stringify(b.channels ?? [])]);
  return r.rows[0];
}

export async function saveCandidate(b: Record<string, unknown>) {
  if (b.stage !== undefined && !(STAGES as readonly string[]).includes(String(b.stage))) throw new Error(`stage must be one of ${STAGES.join(', ')}`);
  const fields = ['vacancy_id', 'name', 'phone', 'email', 'source', 'stage', 'next_action', 'owner', 'follow_up_at', 'salary_expect',
    'notice', 'location', 'work_auth', 'cv_url', 'notes', 'keep_on_file'] as const;
  if (b.id) {
    const before = await pool.query<{ stage: string }>(`SELECT stage FROM hr_candidates WHERE id = $1`, [b.id]);
    const sets: string[] = [], vals: unknown[] = [b.id];
    for (const f of fields) if (b[f] !== undefined) { vals.push(b[f]); sets.push(`${f} = $${vals.length}`); }
    if (b.scores !== undefined) { vals.push(JSON.stringify(b.scores)); sets.push(`scores = scores || $${vals.length}::jsonb`); }
    if (b.rejected === true) sets.push('rejected_at = now()');
    const r = await pool.query(`UPDATE hr_candidates SET ${[...sets, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING *`, vals);
    if (r.rows[0] && b.stage && before.rows[0]?.stage !== b.stage)
      await pool.query(`INSERT INTO hr_events (candidate_id, vacancy_id, kind, body) VALUES ($1,$2,'stage',$3)`, [b.id, r.rows[0].vacancy_id, `${before.rows[0]?.stage} → ${b.stage}`]);
    return r.rows[0] ?? null;
  }
  if (!b.name) throw new Error('name required');
  const r = await pool.query(`INSERT INTO hr_candidates (vacancy_id, name, phone, email, source, stage, next_action, follow_up_at, salary_expect, notice, location, work_auth, cv_url, notes)
      VALUES ($1,$2,$3,$4,$5,COALESCE($6,'applied'),$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [b.vacancy_id ?? null, b.name, b.phone ?? null, b.email ?? null, b.source ?? null, b.stage ?? null, b.next_action ?? null, b.follow_up_at ?? null,
      b.salary_expect ?? null, b.notice ?? null, b.location ?? null, b.work_auth ?? null, b.cv_url ?? null, b.notes ?? null]);
  return r.rows[0];
}

export async function addHrEvent(b: Record<string, unknown>) {
  if (!b.kind) throw new Error('kind required');
  const r = await pool.query(`INSERT INTO hr_events (candidate_id, vacancy_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING id`,
    [b.candidate_id ?? null, b.vacancy_id ?? null, String(b.kind).slice(0, 30), String(b.body ?? '').slice(0, 5000)]);
  return { id: r.rows[0].id };
}

export async function candidateFile(id: number) {
  const c = await pool.query(`SELECT * FROM hr_candidates WHERE id = $1`, [id]);
  const e = await pool.query(`SELECT kind, body, at FROM hr_events WHERE candidate_id = $1 ORDER BY at`, [id]);
  return c.rows[0] ? { candidate: c.rows[0], events: e.rows } : null;
}

/** Data retention (PDPL): rejected candidates who didn't consent to stay on file are deleted after 6 months. */
export async function purgeOldCandidates(): Promise<number> {
  const r = await pool.query(`DELETE FROM hr_candidates WHERE rejected_at < now() - interval '6 months' AND NOT keep_on_file`).catch(() => ({ rowCount: 0 }));
  return r.rowCount ?? 0;
}
export { FINAL };
