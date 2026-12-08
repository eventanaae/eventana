/** Night review 9 Dec (GM-36): the team's sessions can READ the owner asks (only POST existed: 404 loops). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { addOwnerAsk, answerOwnerAsk } from '../src/domain/ownerUpdate.js';

const KEY = 'test-report-key-0123456789abcdef';
let a: any;
beforeAll(async () => {
  process.env.MARKETING_REPORT_KEY = KEY;
  const Fastify = (await import('fastify')).default;
  const { teamStatusRoutes } = await import('../src/routes/teamStatus.js');
  a = Fastify();
  await a.register(teamStatusRoutes);
});
afterAll(async () => {
  await pool.query(`DELETE FROM ai_owner_asks WHERE question LIKE 'night2 test ask%'`).catch(() => {});
  await a?.close();
});

describe('GET /api/team/owner-asks', () => {
  it('needs the office key', async () => {
    expect((await a.inject({ method: 'GET', url: '/api/team/owner-asks?open=1' })).statusCode).toBe(401);
  });

  it('lists the open asks, and the answered ones without open', async () => {
    await addOwnerAsk('night2 test ask open');
    await addOwnerAsk('night2 test ask answered');
    const id = (await pool.query<{ id: number }>(`SELECT id::int FROM ai_owner_asks WHERE question = 'night2 test ask answered'`)).rows[0]!.id;
    expect(await answerOwnerAsk(id, 'yes')).toBe(true);
    const open = await a.inject({ method: 'GET', url: '/api/team/owner-asks?open=1', headers: { 'x-office-key': KEY } });
    expect(open.statusCode).toBe(200);
    const o = open.json();
    expect(o.open).toBe(true);
    expect(o.asks.map((x: any) => x.question)).toContain('night2 test ask open');
    expect(o.asks.map((x: any) => x.question)).not.toContain('night2 test ask answered');
    const all = (await a.inject({ method: 'GET', url: '/api/team/owner-asks', headers: { 'x-office-key': KEY } })).json();
    expect(all.asks.find((x: any) => x.question === 'night2 test ask answered')?.answer).toBe('yes');
  });
});

describe('GET /api/team/requests', () => {
  it('lists the open requests with whether a task tracks them', async () => {
    expect((await a.inject({ method: 'GET', url: '/api/team/requests?open=1' })).statusCode).toBe(401);
    const r = await pool.query<{ id: number }>(`INSERT INTO ai_team_requests (source, text) VALUES ('owner', 'night2 test request') RETURNING id::int`);
    try {
      const res = await a.inject({ method: 'GET', url: '/api/team/requests?open=1', headers: { 'x-office-key': KEY } });
      expect(res.statusCode).toBe(200);
      const row = res.json().requests.find((x: any) => Number(x.id) === r.rows[0]!.id);
      expect(row).toMatchObject({ source: 'owner', status: 'open', has_task: false });
    } finally {
      await pool.query(`DELETE FROM ai_team_requests WHERE id = $1`, [r.rows[0]!.id]);
    }
  });
});
