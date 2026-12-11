/**
 * Owner, 11 Dec («أبغي انستغرام يوصل لشيخة وترد مثل الواتساب»): Instagram DMs to eventana.uae are answered by
 * Sheikha from the server (no laptop). Every reply that moves her to booking carries the tagged WhatsApp link
 * («شفتكم على انستغرام»), so the lead is traceable once she writes on WhatsApp. No payment links on Instagram.
 *
 * Token: Instagram API with Instagram Login (app «Eventana Messaging»). The login code is exchanged for a
 * long-lived token (60 days), saved in app_secrets and refreshed daily from the reconcile sweep.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pool } from '../db/pool.js';
import { getSecret } from './appSecrets.js';

const GRAPH = 'https://graph.instagram.com';
const API_VERSION = 'v21.0';

/** The tagged WhatsApp link: its ready message is «هلا، شفتكم على انستغرام 🎈» (tagged 'Instagram' in whatsapp_leads). */
export const IG_WA_LINK = 'https://wa.me/971564500777?text=Instagram'; // owner, 12 Dec: the long link looked like a scam
export const IG_WA_LINE = { ar: 'تواصلي معنا على الواتساب وإن شاء الله ما نقصر وياكم 💕', en: 'Message us on WhatsApp and we will take good care of you 💕' };
export const IG_DEBOUNCE_MS = 20_000;

export type IgEvent =
  | { kind: 'in'; mid: string; igsid: string; text: string; at: number }
  | { kind: 'echo'; mid: string; igsid: string; text: string; at: number };

const SHARE_TYPES = new Set(['share', 'ig_reel', 'reel', 'story_mention', 'ig_post', 'post']);

/**
 * The messages in one webhook body. Skipped: read receipts, reactions, postbacks without text, our own account's
 * messages (they come back as echoes: kept as `echo` so a person answering from the Instagram app pauses Sheikha),
 * and a reel / post someone forwards without a word unless it is one of ours (@eventana.uae).
 */
export function parseInstagramEvents(payload: unknown, ownIds: string[] = []): IgEvent[] {
  const body = (typeof payload === 'string' ? safeJson(payload) : payload) as { object?: string; entry?: unknown[] } | null;
  if (!body || !Array.isArray(body.entry)) return [];
  const out: IgEvent[] = [];
  const seen = new Set<string>();
  for (const e of body.entry as Array<{ id?: string; time?: number; messaging?: unknown[] }>) {
    const own = new Set([...ownIds.filter(Boolean), ...(e?.id ? [String(e.id)] : [])]);
    for (const m of (Array.isArray(e?.messaging) ? e.messaging : []) as Array<Record<string, any>>) {
      const msg = m?.message as Record<string, any> | undefined;
      if (!msg || typeof msg.mid !== 'string' || !msg.mid) continue;
      if (msg.is_deleted) continue;
      // Review 12 Dec (finding 52): a message Instagram can't show us is kept as a marker, never dropped without a trace.
      if (msg.is_unsupported) msg.text = '[a message Instagram could not show us]';
      const sender = String(m?.sender?.id ?? ''), recipient = String(m?.recipient?.id ?? '');
      if (seen.has(msg.mid)) continue;
      seen.add(msg.mid);
      const at = Number(m?.timestamp ?? e?.time ?? Date.now());
      const text = messageText(msg);
      if (msg.is_echo === true || own.has(sender)) {
        if (recipient && !own.has(recipient)) out.push({ kind: 'echo', mid: msg.mid, igsid: recipient, text: text ?? '', at });
        continue;
      }
      if (!sender || text === null) continue;
      out.push({ kind: 'in', mid: msg.mid, igsid: sender, text, at });
    }
  }
  return out;
}

/** What she wrote, in words; null = nothing to answer (a forwarded reel or post that is not ours). */
export function messageText(msg: Record<string, any>): string | null {
  const t = typeof msg.text === 'string' ? msg.text.trim() : '';
  const atts = Array.isArray(msg.attachments) ? msg.attachments as Array<{ type?: string; payload?: Record<string, unknown> }> : [];
  const parts: string[] = [];
  if (t) parts.push(t);
  let shared = false, ours = false;
  for (const a of atts) {
    const type = String(a?.type ?? '');
    if (type === 'image') parts.push('[photo]');
    else if (type === 'video') parts.push('[video]');
    else if (type === 'audio') parts.push('[voice note]');
    // Review 12 Dec (finding 52): a file or a story mention is kept as words, so the team sees it was sent.
    else if (type === 'file') parts.push('[file]');
    else if (type === 'story_mention') parts.push('(she mentioned us in her Instagram story)');
    else if (SHARE_TYPES.has(type)) {
      shared = true;
      if (/eventana/i.test(JSON.stringify(a?.payload ?? {}))) ours = true;
    }
  }
  if (msg.reply_to?.story) parts.push('(she is replying to our Instagram story)');
  if (shared) {
    if (!t && !ours) return null; // a random reel / post forwarded without a word: no reply
    parts.push(ours ? '[she shared one of our Instagram posts / reels]' : '[she shared an Instagram post]');
  }
  return parts.length ? parts.join(' ') : null;
}

function safeJson(s: string): unknown { try { return JSON.parse(s); } catch { return null; } }

/** Meta signs the body with the app secret (X-Hub-Signature-256: sha256=<hex>). */
export function signatureOk(raw: string, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const want = 'sha256=' + createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
  const a = Buffer.from(header.trim()), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

let ready = false;
export async function ensureIg(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ig_messages (
    id bigserial PRIMARY KEY, mid text UNIQUE NOT NULL, igsid text NOT NULL, direction text NOT NULL, text text,
    sent_by text, created_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ig_messages_igsid_idx ON ig_messages (igsid, created_at)`);
  ready = true;
}

/** Stores one event; false if this mid was already stored (Meta re-delivers webhooks). */
export async function recordIgEvent(ev: IgEvent): Promise<boolean> {
  await ensureIg();
  const r = await pool.query(`INSERT INTO ig_messages (mid, igsid, direction, text, sent_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (mid) DO NOTHING RETURNING id`,
    [ev.mid, ev.igsid, ev.kind === 'in' ? 'in' : 'out', ev.text, ev.kind === 'in' ? null : 'staff']);
  return Boolean(r.rowCount);
}

async function recordOut(igsid: string, mid: string, text: string): Promise<void> {
  // The echo of our own send can arrive before this insert: it is ours (agent), not a person on the app.
  await pool.query(`INSERT INTO ig_messages (mid, igsid, direction, text, sent_by) VALUES ($1,$2,'out',$3,'agent')
      ON CONFLICT (mid) DO UPDATE SET sent_by = 'agent', text = COALESCE(NULLIF(EXCLUDED.text,''), ig_messages.text)`, [mid, igsid, text]).catch(() => {});
}

/** Webhook entry point: store, then (after the burst settles) answer each customer's latest message. */
export async function handleInstagramWebhook(raw: unknown, signature: string | undefined, log: { info: (o: object, m: string) => void; error: (o: object, m: string) => void } = console as never): Promise<number> {
  const rawStr = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null);
  const secret = await getSecret('instagram_app_secret');
  if (!secret) { log.info({}, '[instagram] no app secret yet: event stored only'); return 0; }
  if (!signatureOk(rawStr, signature, secret)) { log.error({}, '[instagram] bad signature: event stored only'); return 0; }
  const ownIds = [await getSecret('instagram_user_id'), await getSecret('instagram_app_user_id')].filter((x): x is string => Boolean(x));
  let fresh = 0;
  for (const ev of parseInstagramEvents(rawStr, ownIds)) {
    if (!(await recordIgEvent(ev))) continue;
    if (ev.kind !== 'in') continue;
    fresh++;
    setTimeout(() => { void answerInstagram(ev.igsid, ev.mid).catch((e) => log.error({ err: e }, '[instagram] answer failed')); }, IG_DEBOUNCE_MS).unref?.();
  }
  return fresh;
}

const HAS_LINK = (s: string) => s.includes('wa.me/971564500777');
// Review 12 Dec (finding 42): Arabic LETTERS only; the Arabic comma «،» in an English voice transcript is not Arabic.
const isArabic = (s: string) => /[\u0621-\u064A]/.test(s);

/** The WhatsApp hand-off, in her language. */
export function waHandoff(arabic: boolean): string { return `${arabic ? IG_WA_LINE.ar : IG_WA_LINE.en}\n${IG_WA_LINK}`; }

/**
 * Sheikha's Instagram reply after the rules: a «let me check» (escalation) becomes the WhatsApp hand-off, and any
 * reply that sends her to WhatsApp or to booking carries the tagged link. Never a payment / booking link here.
 */
export function finishIgReply(reply: string, escalate: string, arabic: boolean): string {
  let r = String(reply ?? '').trim();
  // No booking / payment link on Instagram (our catalogue PDFs and photos are fine).
  r = r.replace(/https?:\/\/\S+/gi, (u) => (/(eventana|offer=|pay|tabby|ziina|tamara)/i.test(u) && !/eventanauae\.com\/(catalog|packages|themes?|photos?)\//i.test(u) ? '' : u)).replace(/[ \t]+\n/g, '\n').trim();
  if (escalate) {
    r = r.replace(/خليني أشوف وبرد عليج[.!،]?|Let me check and get back to you[.!]?/gi, '').trim();
    return HAS_LINK(r) ? r : [r, waHandoff(arabic)].filter(Boolean).join('\n\n');
  }
  if (!r) return r;
  const moves = /واتس|whats\s*app|احجز|حجز|book|تأكيد|confirm|متوفر|available|موعد|تاريخ|date/i.test(r);
  if (moves && !HAS_LINK(r)) r = /واتس|whats\s*app/i.test(r) ? `${r}\n${IG_WA_LINK}` : `${r}\n\n${waHandoff(arabic)}`;
  return r;
}

export const IG_INSTRUCTIONS = [
  'THIS CHAT IS AN INSTAGRAM DM (owner, 11 Dec). These rules win over everything above for this chat:',
  '- Answer in the customer\'s language (Arabic in Gulf Arabic, English in English). Instagram has no welcome message, so a first «هلا» from her gets a warm short greeting.',
  '- She has no phone number with us yet and you cannot see bookings. You have NO booking tools here: never make or promise a booking / payment link on Instagram, never say a date is available or booked.',
  `- When it is time to book, check a date, send a link, talk to a person, or anything you would escalate: give the WhatsApp link with this line: «${IG_WA_LINE.ar}» then on its own line ${IG_WA_LINK} (English: «${IG_WA_LINE.en}» and the same link). Never another link.`,
  '- Prices, packages, themes, what is included, the theme photos and package cards: answer here as usual (set the send* fields; cards and photos are sent as Instagram images).',
  '- Spam, random links, a forwarded reel that is not ours, or a message that is clearly not about a party: who=other, empty reply.',
  '- Keep each reply short (Instagram shows long text badly): at most about 700 characters.',
].join('\n');

async function igHistory(igsid: string): Promise<string> {
  const r = await pool.query<{ direction: string; text: string | null; sent_by: string | null; at: string }>(
    `SELECT direction, text, sent_by, to_char(created_at AT TIME ZONE 'Asia/Dubai','DD Mon HH12:MI AM') AS at FROM ig_messages
      WHERE igsid = $1 AND btrim(COALESCE(text,'')) <> '' ORDER BY created_at DESC, id DESC LIMIT 200`, [igsid]);
  return r.rows.reverse().map((m) => `[${m.at}] ${m.direction === 'in' ? 'Customer' : m.sent_by === 'agent' ? 'Sheikha' : 'Eventana team'}: ${m.text}`).join('\n');
}

/** Splits a long text into Instagram-sized messages (limit 1000), at blank lines where possible. */
export function igChunks(text: string, max = 950): string[] {
  const out: string[] = [];
  let cur = '';
  for (const para of String(text).split(/\n{2,}/)) {
    const next = cur ? `${cur}\n\n${para}` : para;
    if (next.length <= max) { cur = next; continue; }
    if (cur) out.push(cur);
    let p = para;
    while (p.length > max) { out.push(p.slice(0, max)); p = p.slice(max); }
    cur = p;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export async function sendIg(igsid: string, message: Record<string, unknown>): Promise<{ ok: boolean; mid?: string; error?: string }> {
  const token = await getSecret('instagram_access_token');
  if (!token) return { ok: false, error: 'no_token' };
  try {
    const res = await fetch(`${GRAPH}/${API_VERSION}/me/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ recipient: { id: igsid }, message }), signal: AbortSignal.timeout(20_000),
    });
    const j = await res.json().catch(() => ({})) as { message_id?: string; error?: { message?: string; code?: number } };
    if (!res.ok || !j.message_id) return { ok: false, error: String(j.error?.message ?? res.status).slice(0, 200) };
    return { ok: true, mid: j.message_id };
  } catch (e) { return { ok: false, error: String((e as Error).message ?? e).slice(0, 200) }; }
}

async function sendText(igsid: string, text: string): Promise<boolean> {
  let all = true;
  for (const part of igChunks(text)) {
    const r = await sendIg(igsid, { text: part });
    if (r.ok) await recordOut(igsid, r.mid!, part); else { all = false; console.error(`[instagram] send failed: ${r.error}`); }
  }
  return all;
}
async function sendImage(igsid: string, url: string): Promise<void> {
  const r = await sendIg(igsid, { attachment: { type: 'image', payload: { url } } });
  if (r.ok) await recordOut(igsid, r.mid!, '[photo]'); else console.error(`[instagram] image failed: ${r.error}`);
}

/** Answers her latest message (the burst settled). */
export async function answerInstagram(igsid: string, mid: string): Promise<string> {
  await ensureIg();
  // A newer message from her takes over (it is answered seeing this one too).
  const newer = await pool.query(`SELECT 1 FROM ig_messages n, (SELECT created_at, id FROM ig_messages WHERE mid = $1) m
      WHERE n.igsid = $2 AND n.direction = 'in' AND (n.created_at, n.id) > (m.created_at, m.id) LIMIT 1`, [mid, igsid]);
  if (newer.rowCount) return 'merged_into_next';
  // A person on the team answered from the Instagram app in the last 15 minutes: stay out (as on WhatsApp).
  const human = await pool.query(`SELECT 1 FROM ig_messages WHERE igsid = $1 AND direction = 'out' AND sent_by = 'staff' AND created_at > now() - interval '15 minutes' LIMIT 1`, [igsid]);
  if (human.rowCount) return 'paused_human';
  const sc = await import('./sheikhaCustomer.js');
  const mode = await sc.customerMode();
  if (mode === 'off') return 'off';
  if (!(await getSecret('instagram_access_token'))) { console.log('[instagram] no access token yet: message stored, not answered'); return 'no_token'; }
  const latest = (await pool.query<{ text: string }>(`SELECT text FROM ig_messages WHERE mid = $1`, [mid])).rows[0]?.text ?? '';
  const recentIn = (await pool.query<{ text: string }>(`SELECT text FROM ig_messages WHERE igsid = $1 AND direction = 'in' ORDER BY created_at DESC LIMIT 4`, [igsid])).rows.map((x) => x.text).join(' ');
  const arabic = isArabic(recentIn) || !/[a-z]/i.test(recentIn);
  // A bare «ok / thanks» after our own recent message needs no answer.
  const { isAckOnly } = await import('./sheikhaWatch.js');
  const oursRecent = await pool.query(`SELECT 1 FROM ig_messages WHERE igsid = $1 AND direction = 'out' AND created_at > now() - interval '6 hours' LIMIT 1`, [igsid]);
  if (isAckOnly(latest) && oursRecent.rowCount) return 'no_reply_needed';
  if (sc.wantsPerson(latest)) {
    const t = arabic ? `أكيد حبيبتي 💕\n${waHandoff(true)}` : `Of course dear 💕\n${waHandoff(false)}`;
    if (mode === 'shadow') return 'draft';
    return (await sendText(igsid, t)) ? 'sent' : 'send_failed';
  }
  const history = await igHistory(igsid);
  const r = await sc.think(`ig:${igsid}`, latest, { cheap: mode === 'shadow', channel: 'instagram', history, instructions: IG_INSTRUCTIONS });
  if (r.aiFailed) {
    // Never leave her without an answer: the WhatsApp hand-off needs no AI.
    if (mode === 'shadow') return 'ai_failed';
    return (await sendText(igsid, waHandoff(arabic))) ? 'sent_fallback' : 'send_failed';
  }
  if (r.who !== 'customer') return 'not_customer';
  const reply = finishIgReply(r.reply, r.escalate, arabic);
  const images: string[] = [
    ...(r.photos ? (arabic ? sc.PACKAGE_PHOTOS : sc.PACKAGE_PHOTOS_EN) : []),
    ...(r.card && !r.photos ? [sc.cardFor(r.card, !arabic)] : []),
    ...r.themePhotos,
  ];
  if (!reply && !images.length && !r.themes) return 'no_reply_needed';
  if (mode === 'shadow') { console.log(`[instagram] shadow draft for ${igsid.slice(-4)}: ${reply.slice(0, 200)}`); return 'draft'; }
  // Checked again right before sending: a newer message or a person may have come in while she was thinking.
  const newerNow = await pool.query(`SELECT 1 FROM ig_messages n, (SELECT created_at, id FROM ig_messages WHERE mid = $1) m
      WHERE n.igsid = $2 AND n.direction = 'in' AND (n.created_at, n.id) > (m.created_at, m.id) LIMIT 1`, [mid, igsid]);
  if (newerNow.rowCount) return 'merged_into_next';
  for (const url of images) await sendImage(igsid, url);
  if (r.themes) await sendText(igsid, arabic ? sc.THEME_LIST_AR : sc.THEME_LIST_EN);
  let text = reply;
  if (!text && images.length) text = sc.picturesLine(latest, r.themePhotos.length > 0 && !r.photos);
  if (r.catalog && !text.includes(sc.FULL_CATALOG_URL)) text = `${text}\n${sc.FULL_CATALOG_URL}`.trim();
  else if (r.food && !text.includes(sc.FOOD_CATALOG_URL)) text = `${text}\n${sc.FOOD_CATALOG_URL}`.trim();
  if (!text) return 'sent';
  return (await sendText(igsid, text)) ? 'sent' : 'send_failed';
}
