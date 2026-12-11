/**
 * Provider webhook endpoints, plus the local checkout simulator that
 * stands in for a provider's hosted page while Eventana has no merchant
 * accounts.
 *
 * The webhook route reads the RAW body — signature schemes sign bytes,
 * and re-serialising parsed JSON changes them.
 */
import type { FastifyInstance } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { getProvider } from '../payments/index.js';
import { SimulatedProvider } from '../payments/simulated.js';
import { safeEqual } from '../payments/provider.js';
import { receiveWebhook } from '../domain/webhooks.js';
import { pool } from '../db/pool.js';
import { formatAed } from '@eventana/shared';
import { parseInbound, parseStatuses, verifyWebhookSignature, sendWhatsAppText } from '../integrations/whatsapp.js';
import { recordInboundMessage, normalizePhone } from '../domain/whatsappLeads.js';
import { recordOutboundMessage } from '../domain/whatsappLeads.js';
import { recordDeliveryStatuses, ensureDeliveryColumns, rescueOwnerAlerts } from '../domain/deliveryStatus.js';
import { maskPhones } from '../maskLogs.js';

/**
 * A booking customer replied to our automated WhatsApp (a confirmation/reminder
 * from the notification number, which isn't monitored). Reply to them EVERY time
 * they write, pointing them to the real contact number so they reach us instead
 * of talking to an unwatched line. Only for a KNOWN customer who has an order
 * (fresh ad enquiries are handled by the leads flow). Our reply is outbound, so
 * it never re-triggers this — no loop.
 */
/**
 * Owner rule (28 Nov): this API number is for customer notifications only. Anyone who
 * writes to it gets ONE short reply pointing to the main number (at most once per 12 h),
 * never the sales bot greeting.
 */
/**
 * Review 11 Dec (…8096 wrote «Hello can you send me message in English please» and got the Arabic line): she gets
 * the line in her language; English when she writes English with no Arabic.
 */
export function notifyLineReply(text: string | null | undefined, phoneDisplay: string): string {
  const t = String(text ?? '');
  const english = /[a-z]/i.test(t) && !/[\u0600-\u06FF]/.test(t);
  return english
    ? `Thank you for contacting us 💛\nThis number only sends notifications. For any question or help, message or call us on ${phoneDisplay} (WhatsApp / call) and we will answer you right away 🌸`
    : `شكراً لتواصلك معنا 💛\nهذا رقم آلي للإشعارات فقط. لأي استفسار أو مساعدة كلّمنا على ${phoneDisplay} (واتساب/اتصال) وبنردّ عليك فوراً 🌸`;
}
async function autoReplyKnownCustomer(msg: { phone: string; text?: string | null }): Promise<void> {
  try {
    const phone = normalizePhone(msg.phone);
    const last9 = phone.slice(-9);
    if (last9.length < 9) return;
    const recent = await pool.query(
      `SELECT 1 FROM whatsapp_messages WHERE direction = 'out' AND right(phone, 9) = $1
          AND (body LIKE '%رقم آلي للإشعارات%' OR body LIKE '%number only sends notifications%') AND created_at > now() - interval '12 hours' LIMIT 1`,
      [last9],
    ).catch(() => ({ rows: [] as unknown[] }));
    if (recent.rows[0]) return;
    const body = notifyLineReply(msg.text, config.contact.phoneDisplay);
    const r = await sendWhatsAppText({ to: phone, body, fromStaff: true }).catch(() => null);
    if (r?.ok) await recordOutboundMessage({ phone, body, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
  } catch { /* non-fatal */ }
}

let resendSecretWarned = false;

/**
 * Svix (Resend) signature check: HMAC-SHA256 over `${id}.${timestamp}.${body}`
 * keyed with the base64 part of the `whsec_` secret; the header carries one or
 * more space-separated `v1,<base64 sig>` entries. Timestamps older/newer than
 * 5 minutes are refused (replay protection).
 */
function verifySvixSignature(secret: string, headers: Record<string, unknown>, rawBody: string): boolean {
  const h = (k: string) => { const v = headers[k]; return typeof v === 'string' ? v : Array.isArray(v) ? String(v[0] ?? '') : ''; };
  const id = h('svix-id');
  const ts = h('svix-timestamp');
  const sigHeader = h('svix-signature');
  if (!id || !ts || !sigHeader || !/^\d+$/.test(ts)) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 5 * 60) return false;
  let key: Buffer;
  try {
    key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  } catch {
    return false;
  }
  if (key.length === 0) return false;
  const expected = Buffer.from(createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64'));
  for (const part of sigHeader.split(' ')) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    const given = Buffer.from(sig);
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export async function webhookRoutes(app: FastifyInstance) {
  /* ---------------- WhatsApp Cloud API ---------------------------- */

  /**
   * Meta's one-time webhook handshake: it calls with a token we chose and
   * expects the challenge echoed back verbatim as plain text.
   *
   * Registered before the generic `/api/webhooks/:provider` route below —
   * Fastify prefers the static segment, so "whatsapp" never reaches the
   * payment-provider lookup.
   */
  app.get('/api/webhooks/whatsapp', async (request, reply) => {
    const q = request.query as Record<string, string | undefined>;
    const expected = config.whatsapp.verifyToken;
    if (expected && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === expected) {
      return reply.type('text/plain').send(q['hub.challenge'] ?? '');
    }
    return reply.status(403).send({ error: 'verification_failed' });
  });

  /**
   * Inbound messages.
   *
   * Meta retries anything it doesn't get a fast 200 for, so this
   * acknowledges immediately and does the work after — the same shape as
   * the payment webhook above. Every step downstream is idempotent on
   * Meta's message id, so a retry changes nothing.
   */
  app.post('/api/webhooks/whatsapp', async (request, reply) => {
    const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    const signature = request.headers['x-hub-signature-256'];

    // Unverifiable means untrusted: anyone can POST here, only Meta can sign.
    if (!verifyWebhookSignature(typeof signature === 'string' ? signature : undefined, rawBody)) {
      request.log.warn('whatsapp webhook rejected: bad or missing signature');
      return reply.status(401).send({ error: 'bad_signature' });
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return reply.status(400).send({ error: 'unparseable' });
    }

    // Delivery/read receipts + FAILURES for messages we sent. A failed status
    // carries Meta's real reason (e.g. 131049 engagement throttling, 131026
    // undeliverable) — the only place it's visible, since the send call returns
    // ok before delivery. Log every failure so a "sent but never arrived" is
    // no longer silent.
    // Night sweep 8 Dec: the Fastify logger bypasses maskLogs (console only), so these lines put
    // full customer and staff numbers in the Render logs. Mask them like every console line.
    const statuses = parseStatuses(body);
    for (const st of statuses) {
      const to = maskPhones(st.recipient);
      if (st.status === 'failed') {
        request.log.error(
          { messageId: st.messageId, recipient: to, code: st.errorCode, title: st.errorTitle, detail: st.errorDetail },
          `[wa-delivery] FAILED to ${to}: (#${st.errorCode ?? '?'}) ${st.errorTitle ?? ''} — ${st.errorDetail ?? ''}`,
        );
      } else if (st.status === 'delivered' || st.status === 'read') {
        request.log.info({ messageId: st.messageId, recipient: to }, `[wa-delivery] ${st.status} to ${to}`);
      }
    }
    // …and keep the receipt on the message (the 0777 webhook already does), so a dropped alert is visible.
    if (statuses.length) void recordDeliveryStatuses(statuses);
    // Audit 11 Dec: an owner alert WhatsApp dropped (131049/131047) goes again from 0777, or into her digest.
    if (statuses.some((x) => x.status === 'failed')) void rescueOwnerAlerts(statuses);

    // Coexistence (main number): record app echoes + history; never replies.
    void import('../domain/whatsappSync.js').then(({ syncCoexistence }) => syncCoexistence(body)).catch(() => {});
    const messages = parseInbound(body);
    reply.status(200).send({ received: messages.length });

    for (const msg of messages) {
      setImmediate(() => {
        void (async () => {
          try {
            const result = await recordInboundMessage(msg);
            if (!result) return; // replayed delivery — already handled
            // Owner, 29 Nov: keep every photo/file so Sheikha can see it and attach it.
            const { saveInboundMedia } = await import('../integrations/waMedia.js');
            const saved = msg.media ? await saveInboundMedia(msg, 'meta') : null;
            request.log.info(
              {
                lead: result.lead.phone,
                status: result.lead.status,
                eventDate: result.lead.eventDate,
                ad: result.lead.sourceAdId,
                isNew: result.isNew,
              },
              'whatsapp lead updated',
            );
            // A customer writing to the MAIN number (coexistence): listen and learn only,
            // until the owner switches the assistant on for that number.
            const { config: cfg } = await import('../config.js');
            if (msg.toPhoneNumberId && cfg.whatsapp.phoneNumberId && msg.toPhoneNumberId !== cfg.whatsapp.phoneNumberId) return;
            // Marsha on the company phone: Sheikha answers, never the customer bot.
            const { isCompanyPhone, sheikhaReply } = await import('../domain/sheikha.js');
            if (isCompanyPhone(msg.phone)) { await sheikhaReply(msg, saved); return; }
            // The owner: Shamma's line, never the customer bot (owner, 28 Nov).
            const { isOwnerPhone, ownerInbound } = await import('../domain/owner.js');
            if (isOwnerPhone(msg.phone)) { await ownerInbound(msg, saved); return; }
            // A supplier Sheikha contacted: forward to Marsha, never the customer bot.
            const { supplierName, forwardSupplierReply } = await import('../domain/suppliers.js');
            const sup = await supplierName(msg.phone);
            if (sup) { await forwardSupplierReply(msg, sup); return; }
            // A team member answering Sheikha (customer message, missing item, Monday shopping) — owner, 29 Nov.
            const { staffRelayInbound } = await import('../domain/staffRelay.js');
            if (await staffRelayInbound(msg)) return;
            // A team member answering Sheikha's Monday missing-items check (owner, 28 Nov).
            const { missingCheckInbound } = await import('../domain/missingCheck.js');
            if (await missingCheckInbound(msg)) return;
            // Notifications-only number (owner, 28 Nov): no sales bot here, just point to 0777.
            await autoReplyKnownCustomer(msg);
          } catch (err) {
            request.log.error({ err }, 'whatsapp webhook processing failed');
          }
        })();
      });
    }
    return reply;
  });

  /**
   * 360dialog (owner, 28 Nov): the main number +971 56 450 0777 is linked in COEXISTENCE
   * mode through 360dialog. Its webhook posts Meta-format payloads here (360dialog doesn't
   * sign them, so the path carries a secret token; only its SHA-256 is in code). We only
   * LISTEN: record customer messages (ad attribution, Hessa's learning), app echoes and the
   * 6-month chat history. Nothing is ever auto-replied on 0777.
   */
  app.post('/api/webhooks/360dialog/:token', async (request, reply) => {
    const { createHash } = await import('node:crypto');
    const token = String((request.params as { token?: string }).token ?? '');
    // Accepted token hashes. Rotation (28 Nov audit: the old token was visible in request
    // logs): add the new hash, point the 360dialog webhook at it, then drop the old one.
    const SHAS = [
      '0509b01edf4f111c8e9f5e9865ebdb9fa213a2fb2de8ef520d631ffbee8dff10', // old — remove after rotation
      '5507b73a857a62e770b22d490f9b88bb1f40ec9d372edf4b8f029a0cd0c740dd', // new (28 Nov)
    ];
    const got = createHash('sha256').update(token).digest('hex');
    if (!SHAS.some((h) => h.length === got.length && timingSafeEqual(Buffer.from(got), Buffer.from(h)))) return reply.status(404).send({ error: 'not_found' });
    const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    let body: unknown;
    try { body = JSON.parse(rawBody); } catch { return reply.status(400).send({ error: 'unparseable' }); }
    const messages = parseInbound(body);
    reply.status(200).send({ received: messages.length });
    setImmediate(() => {
      void (async () => {
        try {
          // The 0777 WhatsApp Business Account id rides on every payload (entry[].id). Keep it, so a
          // booking from a click-to-WhatsApp ad can be reported to Meta as business messaging.
          { const { rememberWabaIdFromWebhook } = await import('../domain/waba0777.js'); await rememberWabaIdFromWebhook(body).catch(() => {}); }
          // Owner, 2 Dec: a message WhatsApp accepted but could not deliver only shows up here. Record it and
          // tell Marsha once, so nobody thinks a customer got a message they never saw.
          const { parseStatuses } = await import('../integrations/whatsapp.js');
          // Every receipt (sent / delivered / read / failed) is kept, so nobody says "the customer has it" unless WhatsApp confirmed it.
          // Night sweep 8 Dec: once per process (an ALTER TABLE on every webhook takes an exclusive lock).
          await ensureDeliveryColumns().catch(() => {});
          for (const st of parseStatuses(body).filter((x) => x.messageId && x.status)) {
            await pool.query(`UPDATE whatsapp_messages SET delivery_status = $2 WHERE wa_message_id = $1
                AND COALESCE(delivery_status, '') NOT IN ('read', 'failed') AND NOT (delivery_status = 'delivered' AND $2 = 'sent')`,
              [st.messageId, st.status]).catch(() => {});
          }
          for (const st of parseStatuses(body).filter((x) => x.status === 'failed' && x.messageId)) {
            const row = await pool.query<{ phone: string; sent_by: string | null; body: string | null }>(
              `UPDATE whatsapp_messages SET delivery_error = $2 WHERE wa_message_id = $1 AND delivery_error IS NULL RETURNING phone, sent_by, body`,
              [st.messageId, `${st.errorCode ?? ''} ${st.errorTitle ?? ''}`.trim() || 'failed']).catch(() => ({ rows: [] as Array<{ phone: string; sent_by: string | null; body: string | null }> }));
            const r0 = row.rows[0];
            // Owner, 3 Dec («رسائل مزعجه»): the automatic offer messages that WhatsApp holds back (marketing limit,
            // 131049) sent Marsha one alert each. Only messages she asked for are worth an alert.
            const autoOffer = st.errorCode === 131049 || /^(هلا فيكم 💕|Hi there 💕)/.test(String(r0?.body ?? ''));
            if (r0 && r0.sent_by === 'agent' && !autoOffer) {
              // Owner, 8 Dec («مسجات سخيفة… ما فهمنا شيء»): only customers (never suppliers or the team), never on
              // Marsha's day off, and in plain words: who, which message, why, what to do.
              const sc = await import('../domain/sheikhaCustomer.js');
              const internal = await sc.isInternal(r0.phone).catch(() => true);
              const away = await sc.marshaAway().catch(() => 'day_off');
              const nm = internal ? null : (await pool.query<{ name: string | null }>(`SELECT name FROM whatsapp_leads WHERE right(phone,9) = right($1,9) ORDER BY updated_at DESC NULLS LAST LIMIT 1`, [r0.phone]).catch(() => ({ rows: [] as { name: string | null }[] }))).rows[0]?.name;
              // Owner, 8 Dec («ليش نعقد المواضيع؟»): past the 24 hours the same words go again as the approved
              // follow-up template, by itself. Only a real technical failure reaches the team (the queue reports it).
              const words = String(r0.body ?? '').trim();
              if (!internal && st.errorCode === 131047 && words && !words.startsWith('[')) {
                const cq = await import('../domain/customerQueue.js');
                const lang = /[\u0621-\u064A]/.test(words) ? 'ar' : 'en';
                const first = String(nm ?? '').trim().split(/\s+/)[0] ?? '';
                const firstOk = /^[\p{L}]{2,20}$/u.test(first) ? first : '';
                await cq.queueCustomer(r0.phone, nm ?? '', JSON.stringify({ kind: 'follow_up', lang, name: firstOk, message: words.replace(/\s+/g, ' ').slice(0, 900) }),
                  cq.quietHours() ? cq.nextMorning() : new Date(), true).catch(() => {});
              } else if (!internal && away !== 'day_off') {
                const { tapNumber } = await import('../domain/sheikha.js');
                const why = st.errorCode === 131047 ? "she hasn't written to us in 24 hours, so WhatsApp held it"
                  : st.errorCode === 131026 ? "this number isn't on WhatsApp"
                  : st.errorCode === 130472 ? 'WhatsApp is testing her number and blocked business messages'
                  : (st.errorTitle ?? 'WhatsApp refused it');
                const what = String(r0.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
                // Review 12 Dec (finding 39): through briefMarsha, so a night failure waits for her hours (and the
                // template fallback and the record apply), never a raw text at 1 AM that WhatsApp may drop too.
                await sc.briefMarsha([`⚠️ A customer didn't get our message`, `🔸 ${nm ? `${nm}, ` : ''}${tapNumber(r0.phone)}`, what ? `🔸 Our message: «${what}${what.length >= 90 ? '…' : ''}»` : '', `🔸 Why: ${why}`, `🔸 Please message her yourself from the phone`].filter(Boolean).join('\n'), "A customer didn't get our message ⚠️").catch(() => {});
              }
            }
          }
          const { syncCoexistence } = await import('../domain/whatsappSync.js');
          const n = await syncCoexistence(body);
          if (n) request.log.info(`[360dialog] synced ${n} echo/history messages`);
          for (const msg of messages) {
            // Audit 11 Dec: one message that throws must not drop the later ones in the same payload.
            try {
            const result = await recordInboundMessage(msg);
            // Owner, 29 Nov: keep the two numbers apart. Everything that came through 360dialog is the 0777 line.
            await pool.query(`UPDATE whatsapp_messages SET line = '0777' WHERE wa_message_id = $1`, [msg.messageId]).catch(() => {});
            if (result && msg.media) { const { saveInboundMedia } = await import('../integrations/waMedia.js'); await saveInboundMedia(msg, '0777'); }
            if (result) request.log.info({ lead: result.lead.phone, ad: result.lead.sourceAdId }, '[360dialog] 0777 inbound recorded');
            // Owner, 29 Nov: Sheikha owns customer WhatsApp on 0777 (shadow mode until sending is enabled).
            if (result) { const { autoPin } = await import('../domain/autoPin.js'); await autoPin(msg.phone, msg.text); }
            // Not awaited: it waits ~25 s for the customer to finish a burst of messages.
            if (result) { const { checkWatches } = await import('../domain/sheikhaWatch.js'); void checkWatches(msg.phone, msg.text ?? '', msg.messageId); }
            // Owner, 7 Dec: a supplier answering on 0777 — the team sees it on the phone; send any photos waiting for them.
            if (result) { const sp = await import('../domain/suppliers.js'); const sup = await sp.supplierName(msg.phone).catch(() => null); if (sup) { await sp.sendPendingPhotos(msg.phone, sup); void (await import('../domain/supplierAgent.js')).handleSupplierMessage(msg.phone, sup); } }
            // Owner, 9 Dec: Jane answering a supplier question on 0777 goes back to the supplier. Only that kind: Jane's chat
            // with the owner on 0777 must never be read as an answer to an old missing-item message («Sorry, I didn't catch the name»).
            // Owner, 11 Dec: her answer on 0777 to a Sheikha question that was re-sent from 0777.
            if (result && await (await import('../domain/sheemQuestions.js')).ownerAnswerOn0777(msg).catch(() => false)) continue;
            if (result) { const { staffRelayInbound } = await import('../domain/staffRelay.js'); if (await staffRelayInbound(msg, ['supplier_q'], { line: '0777' }).catch(() => false)) continue; }
            // Not awaited: when covering for Marsha it waits ~20 s for the customer to finish a burst.
            if (result) { const { sheikhaCustomerInbound } = await import('../domain/sheikhaCustomer.js'); void sheikhaCustomerInbound(msg); }
            } catch (err) {
              request.log.error({ err, messageId: msg.messageId }, '[360dialog] one inbound message failed');
            }
          }
        } catch (err) {
          request.log.error({ err }, '[360dialog] webhook processing failed');
        }
      })();
    });
    return reply;
  });

  /* ---------------- Resend delivery events (marketing tracking) ---------- */

  /**
   * Resend webhook: delivered / opened / clicked / bounced / complained. Each
   * marketing send is tagged with its campaign id, so we roll the events up into
   * per-campaign counters, and add hard-bounce / complaint addresses to the
   * suppression list so we never email them again. Configure the endpoint URL in
   * the Resend dashboard (Webhooks). Returns 200 fast; processing is best-effort.
   */
  app.post('/api/webhooks/resend', async (request, reply) => {
    // The /api/webhooks/* content-type parser hands us the RAW string body, so
    // the Svix signature is verified over exactly the bytes Resend signed.
    const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {});
    const secret = config.resendWebhookSecret;
    if (!secret) {
      // Fail closed: without the secret anyone could forge bounces/complaints
      // (suppressing real customers) or inflate campaign stats.
      if (!resendSecretWarned) {
        resendSecretWarned = true;
        request.log.error('RESEND_WEBHOOK_SECRET is not set — rejecting all Resend webhooks');
      }
      return reply.status(401).send({ error: 'webhook_not_configured' });
    }
    if (!verifySvixSignature(secret, request.headers, rawBody)) {
      request.log.warn('resend webhook rejected: bad or missing signature');
      return reply.status(401).send({ error: 'bad_signature' });
    }
    reply.status(200).send({ ok: true });
    try {
      const body = JSON.parse(rawBody || '{}');
      const type = String(body?.type ?? '');
      const data = body?.data ?? {};
      let campaignId: number | null = null;
      const tags = data.tags;
      if (Array.isArray(tags)) { const t = tags.find((x: any) => x?.name === 'campaign'); if (t) campaignId = Number(t.value); }
      else if (tags && typeof tags === 'object' && tags.campaign) campaignId = Number(tags.campaign);
      const toList: string[] = Array.isArray(data.to) ? data.to : data.to ? [data.to] : [];
      const bump = async (col: string) => { if (campaignId) await pool.query(`UPDATE email_campaigns SET ${col} = ${col} + 1 WHERE id = $1`, [campaignId]).catch(() => {}); };
      if (type === 'email.delivered') await bump('delivered_count');
      else if (type === 'email.opened') await bump('opened_count');
      else if (type === 'email.clicked') await bump('clicked_count');
      else if (type === 'email.bounced' || type === 'email.complained') {
        await bump('bounced_count');
        for (const e of toList) {
          await pool.query(
            `INSERT INTO email_suppression (email, reason) VALUES (lower($1), $2) ON CONFLICT (email) DO NOTHING`,
            [e, type === 'email.complained' ? 'complaint' : 'bounce'],
          ).catch(() => {});
        }
      }
    } catch (err) {
      request.log.error({ err }, 'resend webhook processing failed');
    }
    return reply;
  });

  /* ---------------- bank alerts (RAKBANK) ------------------------- */

  /**
   * Bank Inbox ingestion (#16). A forwarded RAKBANK transaction alert is POSTed
   * here (by the owner's mail auto-forward script) as JSON { subject, text }.
   * Protected by a shared secret in the `x-bank-secret` header. Registered as a
   * static segment so it beats the generic `:provider` route below.
   */
  app.post('/api/webhooks/bank-alert', async (request, reply) => {
    const secret = process.env.BANK_ALERT_SECRET ?? '';
    if (!secret) return reply.status(503).send({ error: 'bank_alerts_not_configured' });
    const given = String(request.headers['x-bank-secret'] ?? '');
    // Constant-time: a plain !== leaks how many leading characters matched.
    if (!safeEqual(given, secret)) return reply.status(401).send({ error: 'unauthorized' });
    let payload: { subject?: string; text?: string; body?: string } = {};
    try { payload = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body as any) ?? {}; }
    catch { return reply.status(400).send({ error: 'invalid_json' }); }
    const subject = String(payload.subject ?? '');
    const text = String(payload.text ?? payload.body ?? '');
    if (!subject && !text) return reply.status(400).send({ error: 'empty' });
    const { ingestBankAlert } = await import('../domain/bankInbox.js');
    const res = await ingestBankAlert(subject, text).catch((err) => { request.log.error({ err }, 'bank-alert ingest failed'); return null; });
    if (!res) return reply.status(422).send({ error: 'not_ingested' });
    return reply.status(res.duplicate ? 200 : 201).send({ id: res.id, duplicate: !!res.duplicate });
  });

  /* ---------------- payment providers ----------------------------- */

  app.post('/api/webhooks/:provider', async (request, reply) => {
    const { provider } = request.params as { provider: string };
    const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);

    const result = await receiveWebhook({
      providerName: provider,
      headers: request.headers as Record<string, string | string[] | undefined>,
      rawBody,
    });

    // A 401 is logged once, without values, inside receiveWebhook.
    return reply.status(result.httpStatus).send({ outcome: result.outcome });
  });

  /* ---------------- local checkout simulator ---------------------- */

  /**
   * Only mounted while a provider is in simulated mode. It plays the part
   * of the provider's hosted checkout: the customer chooses an outcome,
   * and the simulator delivers a properly signed webhook back to this API
   * — the same endpoint the real provider would call.
   */
  app.get('/simulator/:provider/:paymentId', async (request, reply) => {
    const { provider: name, paymentId } = request.params as {
      provider: string;
      paymentId: string;
    };
    const provider = getProvider(name);
    if (!(provider instanceof SimulatedProvider)) {
      return reply.status(404).send({ error: 'not_simulated' });
    }

    const { rows } = await pool.query(
      `SELECT o.id, o.total_fils FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE p.provider = $1 AND p.provider_payment_id = $2`,
      [name, paymentId],
    );
    const order = rows[0];

    reply.type('text/html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${provider.label} — simulated checkout</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFFDFA;
       font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#3B3641}
  .card{width:min(420px,92vw);background:#fff;border-radius:24px;padding:28px;
        box-shadow:0 8px 30px rgba(233,79,156,.12)}
  .tag{display:inline-block;background:#FFF3D6;color:#8a5f1e;font-size:12px;font-weight:700;
       padding:5px 11px;border-radius:12px;margin-bottom:14px}
  h1{font-size:21px;margin:0 0 4px}
  .sub{color:#b3a8a0;font-size:13px;font-weight:600;margin-bottom:20px}
  .amt{font-size:30px;font-weight:700;color:#E94F9C;margin-bottom:22px}
  button{width:100%;border:0;border-radius:16px;padding:15px;font-size:15px;font-weight:700;
         cursor:pointer;margin-bottom:10px;font-family:inherit}
  .ok{background:#F06CA8;color:#fff}.no{background:#FCE9E5;color:#c2453a}
  .note{font-size:11.5px;color:#b3a8a0;line-height:1.5;margin-top:14px}
  #out{font-size:13px;font-weight:700;margin-top:14px;text-align:center}
</style></head><body>
<div class="card">
  <span class="tag">SIMULATED — no real money moves</span>
  <h1>${provider.label} checkout</h1>
  <div class="sub">Order ${order?.id ?? 'unknown'}</div>
  <div class="amt">AED ${order ? formatAed(Number(order.total_fils)) : '—'}</div>
  <button class="ok" onclick="go('success')">Approve payment</button>
  <button class="no" onclick="go('rejected')">Decline payment</button>
  <div id="out"></div>
  <div class="note">This page stands in for ${provider.label}'s hosted checkout. Choosing an
  outcome sends a signed webhook to Eventana's real webhook endpoint — the booking is
  confirmed by that webhook, never by this page.</div>
</div>
<script>
async function go(outcome){
  document.getElementById('out').textContent = 'Sending webhook…';
  const res = await fetch(${JSON.stringify(`/simulator/${name}/${paymentId}/advance`)},
    {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({outcome})});
  const data = await res.json();
  document.getElementById('out').textContent =
    data.outcome === 'accepted' ? 'Confirmed — you can return to the app.' :
    'Webhook outcome: ' + data.outcome;
  if (outcome === 'success') {
    setTimeout(()=>{ location.href = ${JSON.stringify(config.publicAppUrl)} +
      '/pay/return?order=' + ${JSON.stringify(order?.id ?? '')}; }, 900);
  }
}
</script></body></html>`);
  });

  /** Advances a simulated payment and delivers the signed webhook. */
  app.post('/simulator/:provider/:paymentId/advance', async (request, reply) => {
    const { provider: name, paymentId } = request.params as {
      provider: string;
      paymentId: string;
    };
    const { outcome } = (request.body ?? {}) as { outcome?: string };
    const provider = getProvider(name);
    if (!(provider instanceof SimulatedProvider)) {
      return reply.status(404).send({ error: 'not_simulated' });
    }

    const target =
      outcome === 'rejected' ? 'rejected' : outcome === 'expired' ? 'expired' : 'success';
    if (!provider.advance(paymentId, target)) {
      return reply.status(404).send({ error: 'unknown_payment' });
    }

    const body = JSON.stringify(provider.webhookBody(paymentId));
    const result = await receiveWebhook({
      providerName: name,
      headers: { 'x-eventana-signature': provider.webhookSecret },
      rawBody: body,
      async: false,
    });

    return reply.status(200).send(result);
  });
}
