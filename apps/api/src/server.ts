import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { STATUS_CODES } from 'node:http';
import { config, readinessSummary } from './config.js';
import { pool } from './db/pool.js';
import { publicRoutes } from './routes/public.js';
import { eventRoutes } from './routes/events.js';
import { webhookRoutes } from './routes/webhooks.js';
import { socialWebhookRoutes } from './routes/socialWebhooks.js';
import { adminRoutes } from './routes/admin.js';
import { staffAuthRoutes } from './routes/staffAuth.js';
import { marketingReportRoutes } from './routes/marketingReport.js';
import { voiceRecRoutes } from './routes/voiceRec.js';
import { igCommentRoutes } from './routes/igComment.js';
import { opsReadOnlyRoutes } from './routes/opsReadOnly.js';
import { teamStatusRoutes } from './routes/teamStatus.js';
import { opsWriteRoutes } from './routes/opsWrite.js';
import { redactUrl } from './util/redactUrl.js';

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.nodeEnv === 'test' ? false : {
      level: process.env.LOG_LEVEL ?? 'info',
      // Security (28 Nov audit): never write secrets that travel in URLs to the logs —
      // the 360dialog webhook token is part of its path, and some links carry ?token=/key=.
      serializers: {
        req(req: { method?: string; url?: string; hostname?: string; ip?: string }) {
          const url = redactUrl(req.url); // audit 11 Dec: also ?k=, ?t=, /board/<token>, /tv/<code>
          return { method: req.method, url, host: req.hostname, remoteAddress: req.ip };
        },
      },
    },
    // Providers sign the raw bytes; never reserialize before verifying.
    bodyLimit: 1_048_576,
  });

  /**
   * Postgres errors must not reach the screen. Fastify's default handler sent the
   * raw driver message ("relation \"x\" does not exist", constraint and column
   * names) to every caller, and the Ops dashboard shows API messages as a toast.
   * A bad id/date the database can't read (22P02 / 22007 / 22008) is the
   * caller's mistake → 400; any other database error → a plain 500. Everything
   * else keeps Fastify's normal reply, so handlers' own messages are unchanged.
   */
  app.setErrorHandler((err, request, reply) => {
    const e = err as Error & { code?: unknown; statusCode?: number; severity?: unknown; routine?: unknown };
    const isPg = typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code) && (e.severity !== undefined || e.routine !== undefined);
    if (isPg) {
      if (e.code === '22P02' || e.code === '22007' || e.code === '22008') {
        return reply.status(400).send({ error: 'invalid_input', message: 'Something in the request is not a valid value.' });
      }
      request.log.error({ err: e, pgCode: e.code }, 'database error');
      return reply.status(500).send({ error: 'internal_error', message: 'Something went wrong on our side — please try again.' });
    }
    const status = e.statusCode && e.statusCode >= 400 ? e.statusCode : 500;
    if (status >= 500) request.log.error(e);
    return reply.status(status).send({ statusCode: status, code: e.code, error: STATUS_CODES[status] ?? 'Error', message: e.message });
  });

  await app.register(cors, {
    // Spread: `config` is a const assertion, so this is a readonly array.
    origin: [...config.corsOrigins],
    credentials: true,
    // `authorization` carries the signed customer session token — without it
    // every logged-in customer request fails CORS preflight ("Failed to fetch").
    allowedHeaders: ['content-type', 'authorization', 'x-staff-token'],
  });

  /**
   * Webhook bodies arrive as raw text so the signature can be verified
   * over exactly the bytes the provider signed. Everything else parses
   * JSON normally.
   */
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body: string, done) => {
      if (request.url.startsWith('/api/webhooks/')) {
        done(null, body);
        return;
      }
      try {
        done(null, body ? JSON.parse(body) : {});
      } catch (err) {
        (err as any).statusCode = 400;
        done(err as Error, undefined);
      }
    },
  );

  /**
   * The QuickBooks migration collector POSTs from the qbo.intuit.com page as a
   * "simple" cross-origin request, which forces Content-Type: text/plain (any
   * other type would trigger a CORS preflight the browser can't satisfy there).
   * Accept it as a raw string; the /api/import route JSON-parses it itself.
   */
  // The one-time secret setup page posts a plain HTML form.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body: string, done) => { done(null, body); });
  app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_request, body: string, done) => {
    done(null, body);
  });

  /**
   * Health check. Render polls this; it also states plainly whether this
   * deployment can take real money, so nobody has to guess from the URL.
   */
  app.get('/health', async () => {
    let database = 'ok';
    try {
      await pool.query('SELECT 1');
    } catch (err) {
      database = `error: ${(err as Error).message}`;
    }
    // `commit` lets the dashboard detect a new deployment and auto-reload, so a
    // long-open session never keeps running stale code. Render injects the SHA.
    return { ok: database === 'ok', database, commit: process.env.RENDER_GIT_COMMIT ?? 'dev', ...readinessSummary() };
  });

  // Bare root: a deploy-time probe (a Go client) hits GET / and got ~230 404s a day.
  // Cheap liveness only — no DB, no secrets; /health stays the full check.
  app.get('/', { logLevel: 'warn' }, async () => ({ ok: true, service: 'eventana-api' }));

  await app.register(publicRoutes);
  await app.register(staffAuthRoutes);
  await app.register(eventRoutes);
  await app.register(webhookRoutes);
  await app.register(socialWebhookRoutes);
  await app.register(adminRoutes);
  await app.register(marketingReportRoutes);
  await app.register(voiceRecRoutes);
  await app.register(igCommentRoutes);
  await app.register(opsReadOnlyRoutes);
  await app.register(teamStatusRoutes);
  await app.register(opsWriteRoutes);

  return app;
}
