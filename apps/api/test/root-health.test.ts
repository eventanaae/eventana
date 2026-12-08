import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';

describe('GET / (deploy-time probe)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildServer(); });
  afterAll(async () => { await app.close(); });

  it('answers 200 cheaply instead of 404, for GET and HEAD', async () => {
    const r = await app.inject({ method: 'GET', url: '/' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, service: 'eventana-api' });
    const h = await app.inject({ method: 'HEAD', url: '/' });
    expect(h.statusCode).toBe(200);
  });
});
