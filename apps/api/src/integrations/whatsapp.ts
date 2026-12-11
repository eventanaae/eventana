/**
 * WhatsApp Cloud API — receiving and sending on Eventana's business number.
 *
 * A thin adapter over Meta's Graph API, no SDK, in the same shape as the
 * email and Meta CAPI adapters: absent credentials make every call a
 * graceful no-op rather than an error.
 *
 * Two safety properties this file exists to guarantee:
 *
 *   1. Nothing is ever sent unless WHATSAPP_AGENT_MODE says so. The default
 *      is 'off' — the agent reads and records, and stays silent. Turning it
 *      on is a deliberate act, because every message here reaches a real
 *      customer of a real business.
 *
 *   2. Inbound payloads are verified against the app secret before they are
 *      believed. Anyone can POST to a public webhook; only Meta can sign it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { pool } from '../db/pool.js';

export type AgentMode = 'off' | 'greet' | 'full';

export function whatsappEnabled(): boolean {
  return Boolean(config.whatsapp.phoneNumberId && config.whatsapp.accessToken);
}

/**
 * Customer-facing transactional WhatsApp (confirmation, reminders, live status,
 * feedback) only flows when the API is connected AND the owner has flipped the
 * master switch on. Both must be true — shipping the pipeline never messages a
 * real customer on its own.
 */
export function whatsappCustomerNotifyEnabled(): boolean {
  return whatsappEnabled() && config.whatsapp.customerNotify === true;
}

/**
 * The driver's operational WhatsApp (new order, change, cancellation) flows only
 * when the API is connected AND the owner has flipped the driver switch on.
 * Independent of the customer switch.
 */
export function whatsappDriverNotifyEnabled(): boolean {
  return whatsappEnabled() && config.whatsapp.driverNotify === true;
}

/** The env default — the mode when the owner has never set one from the dashboard. */
function envAgentMode(): AgentMode {
  const raw = (config.whatsapp.agentMode ?? 'off').toLowerCase();
  return raw === 'greet' || raw === 'full' ? raw : 'off';
}

// The live mode is owner-controlled from the dashboard (settings key
// 'whatsapp_agent_mode') so it can be switched without a redeploy. It's cached
// in memory with a short TTL and refreshed in the background — the send guards
// and the agent read it synchronously, so it must never do I/O on the hot path.
let modeCache: { at: number; mode: AgentMode } | null = null;
const MODE_TTL_MS = 8_000;

/** Reads the owner-set mode from settings, falling back to the env default. */
export async function refreshAgentMode(): Promise<AgentMode> {
  let mode: AgentMode;
  try {
    const r = await pool.query<{ value: any }>(
      `SELECT value FROM settings WHERE key = 'whatsapp_agent_mode'`,
    );
    const raw = String(r.rows[0]?.value ?? '').toLowerCase();
    mode = raw === 'greet' || raw === 'full' || raw === 'off' ? (raw as AgentMode) : envAgentMode();
  } catch {
    mode = envAgentMode(); // DB unreachable: fail safe to the env default
  }
  modeCache = { at: Date.now(), mode };
  return mode;
}

/**
 * The live agent mode — 'off' unless the owner turned it on. Synchronous: returns
 * the cached value and refreshes in the background when stale, so a customer send
 * is never blocked on a query. Falls back to the env default until the first
 * refresh lands.
 */
export function agentMode(): AgentMode {
  if (modeCache) {
    if (Date.now() - modeCache.at > MODE_TTL_MS) void refreshAgentMode();
    return modeCache.mode;
  }
  void refreshAgentMode();
  return envAgentMode();
}

/** Owner sets the mode from the dashboard. Persists AND updates the live cache. */
export async function setAgentMode(mode: AgentMode, by: string): Promise<void> {
  await pool.query(
    `INSERT INTO settings (key, value, updated_by) VALUES ('whatsapp_agent_mode', $1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [JSON.stringify(mode), by],
  );
  modeCache = { at: Date.now(), mode };
}

/**
 * Verifies Meta's `X-Hub-Signature-256` over the RAW body.
 *
 * Returns false when no app secret is configured: an unverifiable webhook is
 * treated as untrusted, not as trusted-by-default.
 */
export function verifyWebhookSignature(signatureHeader: string | undefined, rawBody: string): boolean {
  const secret = config.whatsapp.appSecret;
  if (!secret || !signatureHeader) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/* ------------------------------------------------------------------ */
/* Inbound                                                             */
/* ------------------------------------------------------------------ */

/**
 * Review 3: our own numbers are compared whole (a foreign number ending in the same 9 digits, e.g. +44 7564 500777,
 * is somebody else). UAE forms (05X…, 5X…, 00971…) are made 971….
 */
export function wholePhone(p: unknown): string {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = `971${d.slice(1)}`;
  if (/^5\d{8}$/.test(d)) d = `971${d}`;
  return d;
}

export interface InboundMessage {
  /** Sender's number, digits only with country code. */
  phone: string;
  /** WhatsApp profile name, when Meta includes it. */
  name: string | null;
  /** Meta's message id — the idempotency key for a replayed delivery. */
  messageId: string;
  text: string;
  timestamp: Date;
  /**
   * Present only when this conversation began from a click-to-WhatsApp ad.
   * `ctwaClid` is what lets a booking be traced back to the exact ad.
   */
  ctwaClid: string | null;
  /** Which of our numbers received it (Meta phone_number_id). */
  toPhoneNumberId?: string | null;
  sourceAdId: string | null;
  sourceHeadline: string | null;
  /** A photo / file / voice note attached to the message (owner, 29 Nov: Sheikha sees photos). */
  media?: { id: string; kind: string; mime: string | null; caption: string | null } | null;
  /** The message this one replies to (swipe-reply), when WhatsApp says so. */
  replyToId?: string | null;
}

/**
 * Pulls the messages out of a Cloud API webhook payload.
 *
 * Meta nests them three levels deep and mixes in delivery/read receipts,
 * which carry no message body — those are skipped rather than stored as
 * empty leads.
 */
/** Owner, 8 Dec: markers for an ad enquiry without words, and a message WhatsApp couldn't show us. */
export const AD_ENQUIRY = '[ad enquiry: more info on this]';
export const UNREADABLE_MSG = '[message WhatsApp could not show us: open it on the phone]';
/** Owner, 9 Dec (+971 56 643 3000 ordered a K-pop design from the WhatsApp catalogue): a catalogue order. */
export const CATALOG_ORDER = '[catalog order]';

export function parseInbound(body: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> })?.value;
      if (!value) continue;

      const messages = Array.isArray(value.messages) ? value.messages : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];

      for (const raw of messages) {
        const m = raw as Record<string, any>;
        // Only real text for now. Images and voice notes still create the
        // lead, with an empty body, so the enquiry is never lost.
        // Owner, 29 Nov: Sheikha must see locations, photos and voice notes, not blank messages.
        const loc = m.location ? `📍 Location pin: https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}${m.location.name ? ' (' + m.location.name + ')' : ''}${m.location.address ? ' ' + m.location.address : ''}` : '';
        const media = m.image ? `[photo]${m.image.caption ? ' ' + m.image.caption : ''}` : m.video ? `[video]${m.video.caption ? ' ' + m.video.caption : ''}`
          : m.audio ? '[voice note: open it on the phone]' : m.document ? `[file: ${m.document.filename ?? 'document'}]${m.document.caption ? ' ' + m.document.caption : ''}` : m.sticker ? '[sticker]' : '';
        const text: string =
          m.text?.body ??
          m.button?.text ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title ??
          (loc || media || '');
        // Owner, 8 Dec (a customer, 8 Dec): an ad enquiry reached us with no text and no ad, so Sheikha never answered.
        // A message WhatsApp can't show the API (type "unsupported") gets a marker instead of an empty body.
        const KNOWN = ['text', 'button', 'interactive', 'location', 'image', 'video', 'audio', 'document', 'sticker', 'reaction', 'system', 'ephemeral'];
        let shown: string = String(text);
        if (!shown.trim() && m.type === 'order' && m.order) {
          const ids = (Array.isArray(m.order.product_items) ? m.order.product_items : []).map((x: any) => String(x?.product_retailer_id ?? '')).filter(Boolean).join(', ');
          shown = `${CATALOG_ORDER}${ids ? ' ' + ids : ''}${m.order.text ? ' ' + String(m.order.text) : ''}`;
        }
        if (!shown.trim() && !m.reaction) {
          const ref = m.referral as Record<string, any> | undefined;
          if (ref?.headline || ref?.body) shown = AD_ENQUIRY;
          else if (m.type === 'unsupported' || (m.type && !KNOWN.includes(String(m.type)))) shown = UNREADABLE_MSG;
          console.log('[wa-inbound] empty message', JSON.stringify({ type: m.type ?? null, keys: Object.keys(m), errors: m.errors ?? null, referral: m.referral ? Object.keys(m.referral) : null }));
        }

        const phone = String(m.from ?? '').replace(/\D+/g, '');
        if (!phone || !m.id) continue;

        const contact = contacts.find(
          (c: any) => String(c?.wa_id ?? '').replace(/\D+/g, '') === phone,
        ) as Record<string, any> | undefined;

        const referral = m.referral as Record<string, any> | undefined;
        const mk = ['image', 'document', 'video', 'audio', 'sticker'].find((k) => m[k]?.id);
        const mediaInfo = mk ? { id: String(m[mk].id), kind: mk, mime: m[mk].mime_type ? String(m[mk].mime_type) : null, caption: m[mk].caption ? String(m[mk].caption) : null } : null;

        out.push({
          phone,
          name: contact?.profile?.name ?? null,
          messageId: String(m.id),
          text: shown,
          timestamp: m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date(),
          ctwaClid: referral?.ctwa_clid ?? null,
          replyToId: m.context?.id ? String(m.context.id) : null,
          toPhoneNumberId: (value as any)?.metadata?.phone_number_id ? String((value as any).metadata.phone_number_id) : null,
          sourceAdId: referral?.source_id ? String(referral.source_id) : null,
          sourceHeadline: referral?.headline ? String(referral.headline) : null,
          media: mediaInfo,
        });
      }
    }
  }
  return out;
}

export interface DeliveryStatus {
  messageId: string;
  status: string;            // sent | delivered | read | failed
  recipient: string;
  errorCode?: number;
  errorTitle?: string;
  errorDetail?: string;
}

/**
 * Pulls delivery/read receipts (and failures) out of the same webhook payload.
 * Meta reports a message it ACCEPTED (returned a wamid for) but could not
 * deliver as a `statuses[]` entry with status='failed' and an `errors[]` reason
 * — the only place that reason is visible, since the send call returns ok before
 * delivery is attempted.
 */
export function parseStatuses(body: unknown): DeliveryStatus[] {
  const out: DeliveryStatus[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> })?.value;
      const statuses = value && Array.isArray(value.statuses) ? value.statuses : [];
      for (const raw of statuses) {
        const s = raw as Record<string, any>;
        const err = Array.isArray(s.errors) ? s.errors[0] : undefined;
        out.push({
          messageId: String(s.id ?? ''),
          status: String(s.status ?? ''),
          recipient: String(s.recipient_id ?? ''),
          errorCode: err?.code,
          errorTitle: err?.title,
          errorDetail: err?.error_data?.details ?? err?.message,
        });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Outbound                                                            */
/* ------------------------------------------------------------------ */

export interface SendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sends a plain text reply.
 *
 * Refuses when the agent is off, so a stray call site can never start
 * messaging customers by accident — the mode check lives here rather than
 * only at the caller for exactly that reason.
 */
async function sendWhatsAppTextRaw(args: {
  to: string;
  body: string;
  /** Set true for a staff-initiated send, which the mode gate doesn't block. */
  fromStaff?: boolean;
  /** Only the AI team's direct message to Marsha may reach the company phone. */
  allowCompanyPhone?: boolean;
}): Promise<SendResult> {
  if (!whatsappEnabled()) return { ok: false, error: 'whatsapp_disabled' };
  // Owner, 27 Nov: no automatic notifications to the company phone (+971 56 450 0777,
  // read by Marsha). Only the AI team's messages, sent on purpose, go there.
  if (!args.allowCompanyPhone && String(args.to ?? '').replace(/\D/g, '').endsWith('564500777')) {
    return { ok: false, error: 'company_phone_muted' };
  }
  if (!args.fromStaff && agentMode() === 'off') return { ok: false, error: 'agent_off' };

  const url =
    `https://graph.facebook.com/${config.meta.graphVersion}` +
    `/${config.whatsapp.phoneNumberId}/messages`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.whatsapp.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: args.to,
        type: 'text',
        text: { preview_url: false, body: args.body.slice(0, 4000) },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    }
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: json.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

/**
 * Sends a photo by public link (owner, 7 Dec: Marsha's photos go to a supplier once they reply).
 * A free-form message, so WhatsApp only delivers it inside the 24-hour window. Same guards as text.
 */
async function sendWhatsAppImageRaw(args: {
  to: string;
  link: string;
  caption?: string;
  fromStaff?: boolean;
  allowCompanyPhone?: boolean;
}): Promise<SendResult> {
  if (!whatsappEnabled()) return { ok: false, error: 'whatsapp_disabled' };
  if (!args.allowCompanyPhone && String(args.to ?? '').replace(/\D/g, '').endsWith('564500777')) {
    return { ok: false, error: 'company_phone_muted' };
  }
  if (!args.fromStaff && agentMode() === 'off') return { ok: false, error: 'agent_off' };
  if (!/^https:\/\//.test(String(args.link ?? ''))) return { ok: false, error: 'bad_link' };

  const url =
    `https://graph.facebook.com/${config.meta.graphVersion}` +
    `/${config.whatsapp.phoneNumberId}/messages`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.whatsapp.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: args.to,
        type: 'image',
        image: { link: args.link, ...(args.caption ? { caption: args.caption.slice(0, 1000) } : {}) },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    }
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: json.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

/**
 * Sends an approved WhatsApp message TEMPLATE — the only way to reach a customer
 * proactively (outside the 24-hour service window). `params` fill the body's
 * {{1}}, {{2}}… in order; each must be a non-empty single line (Meta rejects
 * empty or multi-line parameters).
 */
async function sendWhatsAppTemplateRaw(args: {
  to: string;
  name: string;
  language?: string;
  params?: string[];
  fromStaff?: boolean;
  /** Only the AI team's direct message to Marsha may reach the company phone. */
  allowCompanyPhone?: boolean;
}): Promise<SendResult> {
  if (!whatsappEnabled()) return { ok: false, error: 'whatsapp_disabled' };
  if (!args.allowCompanyPhone && String(args.to ?? '').replace(/\D/g, '').endsWith('564500777')) {
    return { ok: false, error: 'company_phone_muted' };
  }
  if (!args.fromStaff && agentMode() === 'off') return { ok: false, error: 'agent_off' };

  const url =
    `https://graph.facebook.com/${config.meta.graphVersion}` +
    `/${config.whatsapp.phoneNumberId}/messages`;

  const components = args.params && args.params.length
    ? [{ type: 'body', parameters: args.params.map((t) => ({ type: 'text', text: String(t).replace(/[\r\n\t]+/g, ' • ').replace(/\s{4,}/g, '   ').slice(0, 900) })) }]
    : [];

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.whatsapp.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: args.to,
        type: 'template',
        template: {
          name: args.name,
          language: { code: args.language ?? 'en' },
          ...(components.length ? { components } : {}),
        },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    }
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: json.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

// ---------------------------------------------------------------------------
// Owner, 28 Nov: «اباك تجيك على كل النوتفسكيشن اللي توصلهم» — the AI team reviews
// every WhatsApp that reaches the crew. Every send to an active team member's
// number (template or text, sent or failed) is logged in staff_wa_log, read by
// GET /api/team/staff-notifications. Customers and suppliers are never logged here.
// ---------------------------------------------------------------------------
let staffLogReady = false;
async function logIfTeam(to: string, kind: string, text: string, res: SendResult): Promise<void> {
  try {
    const p9 = String(to ?? '').replace(/\D/g, '').slice(-9);
    if (p9.length !== 9) return;
    const m = await pool.query<{ name: string }>(
      `SELECT name FROM team_members WHERE active AND right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9) = $1 LIMIT 1`, [p9]);
    const name = m.rows[0]?.name;
    if (!name) return;
    if (!staffLogReady) {
      await pool.query(`CREATE TABLE IF NOT EXISTS staff_wa_log (
        id BIGSERIAL PRIMARY KEY, member TEXT NOT NULL, kind TEXT, body TEXT,
        ok BOOLEAN NOT NULL, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
      staffLogReady = true;
    }
    await pool.query(`INSERT INTO staff_wa_log (member, kind, body, ok, error) VALUES ($1,$2,$3,$4,$5)`,
      [String(name).split(' ')[0], kind, String(text ?? '').slice(0, 2000), res.ok, res.ok ? null : String(res.error ?? 'failed').slice(0, 300)]);
  } catch { /* logging must never block a send */ }
}

export async function sendWhatsAppText(args: Parameters<typeof sendWhatsAppTextRaw>[0]): Promise<SendResult> {
  const res = await sendWhatsAppTextRaw(args);
  await logIfTeam(args.to, 'text', args.body, res);
  return res;
}

export async function sendWhatsAppTemplate(args: Parameters<typeof sendWhatsAppTemplateRaw>[0]): Promise<SendResult> {
  const res = await sendWhatsAppTemplateRaw(args);
  await logIfTeam(args.to, `template:${args.name}`, (args.params ?? []).join(' | '), res);
  return res;
}

/** Owner, 8 Dec: finished videos reach her on WhatsApp for «موافقة». Same shape as an image (link + caption). */
export async function sendWhatsAppVideo(args: { to: string; link: string; caption?: string; fromStaff?: boolean }): Promise<SendResult> {
  if (!whatsappEnabled()) return { ok: false, error: 'whatsapp_disabled' };
  if (String(args.to ?? '').replace(/\D/g, '').endsWith('564500777')) return { ok: false, error: 'company_phone_muted' };
  if (!args.fromStaff && agentMode() === 'off') return { ok: false, error: 'agent_off' };
  if (!/^https:\/\//.test(String(args.link ?? ''))) return { ok: false, error: 'bad_link' };
  try {
    const res = await fetch(`https://graph.facebook.com/${config.meta.graphVersion}/${config.whatsapp.phoneNumberId}/messages`, {
      signal: AbortSignal.timeout(30000),
      method: 'POST',
      headers: { authorization: `Bearer ${config.whatsapp.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: args.to, type: 'video',
        video: { link: args.link, ...(args.caption ? { caption: args.caption.slice(0, 1000) } : {}) } }),
    });
    if (!res.ok) return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: json.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

export async function sendWhatsAppImage(args: Parameters<typeof sendWhatsAppImageRaw>[0]): Promise<SendResult> {
  const res = await sendWhatsAppImageRaw(args);
  await logIfTeam(args.to, 'image', args.caption ?? args.link, res);
  return res;
}
