/**
 * Owner, 11 Dec («أبغي تيك توك يكون مربوط في السيستم… نقدر ندخله حتى بدون اللابتوب»): inbound endpoints for
 * Instagram and TikTok direct messages. For now they only verify and store what arrives (table social_inbound);
 * Sheikha answering from them comes once Meta / TikTok grant messaging access to our app.
 */
import type { FastifyInstance } from 'fastify';
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS social_inbound (
    id bigserial PRIMARY KEY, provider text NOT NULL, kind text NOT NULL, payload jsonb, received_at timestamptz NOT NULL DEFAULT now())`);
  ready = true;
}
async function store(provider: string, kind: string, payload: unknown): Promise<void> {
  await ensure();
  let p: unknown = payload;
  if (typeof p === 'string') { const s = p; try { p = JSON.parse(s); } catch { p = { raw: s.slice(0, 100_000) }; } }
  await pool.query(`INSERT INTO social_inbound (provider, kind, payload) VALUES ($1, $2, $3::jsonb)`, [provider, kind, JSON.stringify(p ?? null)]);
}

export async function socialWebhookRoutes(app: FastifyInstance): Promise<void> {
  // Meta (Instagram messaging) subscription check: same verify-token rule as the WhatsApp webhook.
  app.get('/api/webhooks/instagram', async (request, reply) => {
    const q = request.query as Record<string, string | undefined>;
    // Render is at its 300 env-var limit, so the verify token (it only proves we own this URL to Meta) lives here.
    const expected = process.env.INSTAGRAM_VERIFY_TOKEN || 'evt_ig_cba018b091912d6de91b';
    if (expected && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === expected) return reply.type('text/plain').send(q['hub.challenge'] ?? '');
    return reply.status(403).send({ error: 'verification_failed' });
  });
  app.post('/api/webhooks/instagram', async (request, reply) => {
    await store('instagram', 'event', request.body).catch((e) => request.log.error({ err: e }, '[instagram] store failed'));
    // Owner, 11 Dec: Sheikha answers Instagram DMs (signed by Meta; answered after a 20 s burst wait).
    const sig = request.headers['x-hub-signature-256'];
    await import('../domain/instagram.js').then((m) => m.handleInstagramWebhook(request.body, Array.isArray(sig) ? sig[0] : sig, request.log))
      .catch((e) => request.log.error({ err: e }, '[instagram] handling failed'));
    return reply.send({ ok: true });
  });
  // TikTok: answer a challenge if one is sent, store every event.
  app.get('/api/webhooks/tiktok', async (request, reply) => {
    const q = request.query as Record<string, string | undefined>;
    if (q.challenge) return reply.type('text/plain').send(q.challenge);
    return reply.send({ ok: true });
  });
  app.post('/api/webhooks/tiktok', async (request, reply) => {
    await store('tiktok', 'event', request.body).catch((e) => request.log.error({ err: e }, '[tiktok] store failed'));
    return reply.send({ ok: true });
  });
  // Instagram business login redirect (owner, 11 Dec): keep the one-time code; the server exchanges it for a token.
  app.get('/api/instagram/callback', async (request, reply) => {
    const q = request.query as Record<string, string | undefined>;
    await store('instagram', 'auth_code', { code: q.code ?? null, state: q.state ?? null, error: q.error ?? null, reason: q.error_reason ?? null }).catch(() => {});
    // Owner, 11 Dec: with the app secret already saved, exchange the code right away (it lives about an hour).
    if (q.code) {
      const m = await import('../domain/instagramAuth.js');
      const { getSecret } = await import('../domain/appSecrets.js');
      if (await getSecret('instagram_app_secret')) {
        const r = await m.exchangeInstagramCode(q.code).catch((e: unknown) => ({ ok: false, error: String((e as Error)?.message ?? e) }));
        request.log.info({ ok: r.ok, error: r.ok ? undefined : r.error }, '[instagram] callback exchange');
        if (!r.ok) return reply.type('text/html').send('<meta charset="utf-8"><p style="font-family:sans-serif;font-size:20px">⚠️ وصلنا الدخول، بس الربط ما كمل. بلغي الفريق.</p>');
      }
    }
    return reply.type('text/html').send('<meta charset="utf-8"><p style="font-family:sans-serif;font-size:20px">✅ تم ربط انستغرام مع إيفنتانا. تقدرين تسكرين الصفحة.</p>');
  });
  // TikTok authorization redirect: keep the one-time code for the server to exchange; never shown back.
  app.get('/api/tiktok/callback', async (request, reply) => {
    const q = request.query as Record<string, string | undefined>;
    await store('tiktok', 'auth_code', { code: q.code ?? q.auth_code ?? null, state: q.state ?? null, error: q.error ?? null }).catch(() => {});
    return reply.type('text/html').send('<meta charset="utf-8"><p style="font-family:sans-serif;font-size:20px">✅ تم ربط تيك توك مع إيفنتانا. تقدرين تسكرين الصفحة.</p>');
  });
}
