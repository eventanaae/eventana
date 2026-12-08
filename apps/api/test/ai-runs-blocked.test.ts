/**
 * Job health: a job "blocked" 3 runs in a row escalates to the owner task list the same
 * way a missed slot does, once per job per day.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const tasks = vi.hoisted(() => ({ created: [] as string[], updated: [] as unknown[] }));
vi.mock('../src/domain/ownerTasks.js', () => ({
  createTask: vi.fn(async (a: { title: string }) => { tasks.created.push(a.title); return { id: tasks.created.length }; }),
  updateTask: vi.fn(async (_id: number, u: unknown) => { tasks.updated.push(u); return { task: null, notified: false }; }),
}));

import { pool } from '../src/db/pool.js';
import { ensureTables, escalateBlockedStreak, sweepAiRuns } from '../src/domain/aiRuns.js';

const JOB = { key: 'qa_blocked_job', employee: 'QA', title: 'QA Test job' };
async function run(status: string, minutesAgo: number) {
  await pool.query(`INSERT INTO ai_runs (job_key, employee, started_at, finished_at, status, blockers)
      VALUES ($1, 'QA', now() - make_interval(mins => $2::int), now() - make_interval(mins => $2::int), $3, 'no token')`, [JOB.key, minutesAgo, status]);
}

beforeAll(async () => {
  await ensureTables();
  await pool.query(`INSERT INTO ai_jobs (key, employee, title, schedule, escalate, watch_from)
      VALUES ($1,$2,$3,'{"type":"daily","times":["03:00"]}'::jsonb, true, now()) ON CONFLICT (key) DO NOTHING`, [JOB.key, JOB.employee, JOB.title]);
});
afterAll(async () => {
  await pool.query(`DELETE FROM ai_runs WHERE job_key = $1`, [JOB.key]);
  await pool.query(`DELETE FROM ai_jobs WHERE key = $1`, [JOB.key]);
});

describe('blocked-run escalation', () => {
  it('two blocked runs, or a streak broken by a success, do not escalate', async () => {
    await run('blocked', 300); await run('succeeded', 200); await run('blocked', 100); await run('blocked', 50);
    expect(await escalateBlockedStreak(JOB)).toBe(false);
    expect(tasks.created).toHaveLength(0);
  });

  it('three blocked in a row escalate once, and not again the same day', async () => {
    await run('blocked', 10);
    expect(await escalateBlockedStreak(JOB)).toBe(true);
    expect(tasks.created).toHaveLength(1);
    expect(tasks.created[0]).toContain(JOB.title);
    expect(tasks.updated[0]).toMatchObject({ status: 'blocked' });
    await run('blocked', 5);
    expect(await escalateBlockedStreak(JOB)).toBe(false);
    await sweepAiRuns(); // the sweep path also respects the once-a-day rule
    expect(tasks.created).toHaveLength(1);
  });
});
