/**
 * Meta Conversions API — reporting paid bookings back to the ad account.
 *
 * A thin adapter over the Graph API, no SDK. When META_PIXEL_ID or
 * META_CAPI_ACCESS_TOKEN is unset the whole thing is a graceful no-op, so
 * the booking flow is unchanged until the credentials are in.
 *
 * Why server-side rather than a browser pixel event: the Purchase is only
 * true once the PROVIDER confirms the money, and that confirmation arrives
 * on a webhook the browser never sees. Posting from here means the event
 * cannot be lost to an ad blocker, a closed tab, or a customer who never
 * returns from the payment page.
 *
 * Identity is sent as SHA-256 hashes only (Meta's requirement, and ours):
 * the raw phone and email of an Eventana customer never leave this server.
 */
import { createHash } from 'node:crypto';
import { config } from '../config.js';

export function metaCapiEnabled(): boolean {
  return Boolean(config.meta.pixelId && config.meta.capiAccessToken);
}

/** What the customer app captured on the landing click. */
export interface Attribution {
  /** Meta's click id cookie value, `fb.1.<ts>.<fbclid>`. */
  fbc?: string | null;
  /** Meta's browser id cookie value, `fb.1.<ts>.<random>`. */
  fbp?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  /** Page the visitor first landed on — Meta wants an event_source_url. */
  landingUrl?: string | null;
  userAgent?: string | null;
  clientIp?: string | null;
  /** WhatsApp click-to-chat ad: the click id and ad the chat started from (owner task 10). */
  ctwaClid?: string | null;
  sourceAdId?: string | null;
}

export interface CapiResult {
  ok: boolean;
  eventsReceived?: number;
  error?: string;
}

/** Meta hashes lowercase, trimmed values; phones as digits only, with country code. */
function hash(value: string | null | undefined): string | undefined {
  const v = (value ?? '').trim().toLowerCase();
  if (!v) return undefined;
  return createHash('sha256').update(v).digest('hex');
}

function hashPhone(value: string | null | undefined): string | undefined {
  // Digits only. A local UAE number (05x…) is meaningless to Meta without a
  // country code, so promote it to 9715x… before hashing.
  let digits = (value ?? '').replace(/\D+/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `971${digits.slice(1)}`;
  else if (digits.length === 9 && digits.startsWith('5')) digits = `971${digits}`;
  return createHash('sha256').update(digits).digest('hex');
}

/** Splits "Sara Al Mansoori" into the first/last names Meta matches on. */
function splitName(name: string | null | undefined): { fn?: string; ln?: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { fn: parts[0] };
  return { fn: parts[0], ln: parts.slice(1).join(' ') };
}

export interface MetaEventArgs {
  eventName: 'Purchase' | 'CompleteRegistration' | 'Lead' | 'InitiateCheckout' | 'ViewContent' | 'PageView';
  eventId: string;
  valueFils?: number;
  currency?: string;
  /** Meta rejects events older than 7 days. */
  occurredAt?: Date;
  customer?: { name?: string | null; phone?: string | null; email?: string | null };
  attribution?: Attribution | null;
  /** Reported as the content category. */
  kind?: string;
  /**
   * The WhatsApp Business Account the chat ran on (0777's, see domain/waba0777.ts).
   * Falls back to META_WABA_ID. Without one, a click-to-WhatsApp event cannot be sent
   * as business messaging and goes as a plain 'chat' event matched on the phone.
   */
  wabaId?: string | null;
}

/**
 * Builds the one event object the Conversions API receives. Pure, so the payload
 * can be checked in tests without a network call.
 */
export function buildMetaEvent(args: MetaEventArgs): { event: Record<string, any>; messaging: boolean } | { error: 'no_match_keys' } {
  const attr = args.attribution ?? {};
  const { fn, ln } = splitName(args.customer?.name);

  const userData: Record<string, unknown> = {
    ph: hashPhone(args.customer?.phone),
    em: hash(args.customer?.email),
    fn: hash(fn),
    ln: hash(ln),
    country: hash('ae'),
    fbc: attr.fbc || undefined,
    fbp: attr.fbp || undefined,
    client_user_agent: attr.userAgent || undefined,
    client_ip_address: attr.clientIp || undefined,
  };
  // A booking that started from a click-to-WhatsApp ad: report it as a business-messaging
  // event with the click id, so Meta learns which ad brought the booking. Needs the WhatsApp
  // Business Account id; without it the event goes as before (phone match).
  const waba = (args.wabaId ?? process.env.META_WABA_ID ?? '').trim() || null;
  const messaging = Boolean(attr.ctwaClid && waba);
  if (messaging) { userData.ctwa_clid = attr.ctwaClid; userData.whatsapp_business_account_id = waba; }
  for (const k of Object.keys(userData)) if (userData[k] === undefined) delete userData[k];

  // No identifiers at all means Meta can never attribute the event; skip it
  // rather than spend a request and pollute the dataset's match quality.
  if (Object.keys(userData).length === 0) return { error: 'no_match_keys' };

  const hasValue = typeof args.valueFils === 'number';
  // A booking made by hand from a WhatsApp chat (Ops / Sheikha) has no browser behind it:
  // no user agent, no landing URL. Meta requires client_user_agent for 'website' events, so
  // reporting it as 'website' mislabels it and risks rejection. Report it as 'chat' instead.
  const offlineChat = !messaging && !attr.userAgent && !attr.landingUrl;
  const actionSource = messaging
    ? { action_source: 'business_messaging', messaging_channel: 'whatsapp' }
    : { action_source: offlineChat ? 'chat' : 'website' };
  const event = {
    event_name: args.eventName,
    event_time: Math.floor((args.occurredAt ?? new Date()).getTime() / 1000),
    event_id: args.eventId,
    ...actionSource,
    ...(!messaging && attr.landingUrl ? { event_source_url: attr.landingUrl } : {}),
    user_data: userData,
    custom_data: {
      currency: (args.currency ?? 'AED').toUpperCase(),
      ...(hasValue ? { value: Number((args.valueFils! / 100).toFixed(2)) } : {}),
      ...(args.kind ? { content_category: args.kind } : {}),
    },
  };
  return { event, messaging };
}

/**
 * Posts one standard event to the Conversions API.
 *
 * `eventId` de-duplicates against the browser pixel (and replayed webhooks):
 * pass the order id for a Purchase, the customer id for a registration, etc.
 * so the same conversion is counted once whether the pixel or the server (or
 * both) reported it.
 */
export async function sendMetaEvent(args: MetaEventArgs): Promise<CapiResult> {
  const pixelId = config.meta.pixelId;
  const accessToken = config.meta.capiAccessToken;
  if (!pixelId || !accessToken) return { ok: false, error: 'meta_capi_disabled' };

  const built = buildMetaEvent(args);
  if ('error' in built) return { ok: false, error: built.error };

  const url = `https://graph.facebook.com/${config.meta.graphVersion}/${pixelId}/events`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        data: [built.event],
        access_token: accessToken,
        ...(config.meta.testEventCode ? { test_event_code: config.meta.testEventCode } : {}),
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    }
    const json = (await res.json()) as { events_received?: number };
    return { ok: true, eventsReceived: json.events_received };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 300) };
  }
}

/** Posts one Purchase event (event_id = the Eventana order id). */
export function sendPurchaseEvent(args: {
  orderId: string;
  valueFils: number;
  currency?: string;
  occurredAt?: Date;
  customer?: { name?: string | null; phone?: string | null; email?: string | null };
  attribution?: Attribution | null;
  kind?: string;
  wabaId?: string | null;
}): Promise<CapiResult> {
  return sendMetaEvent({
    eventName: 'Purchase',
    wabaId: args.wabaId,
    eventId: args.orderId,
    valueFils: args.valueFils,
    currency: args.currency,
    occurredAt: args.occurredAt,
    customer: args.customer,
    attribution: args.attribution,
    kind: args.kind,
  });
}

/** Posts one CompleteRegistration event (event_id = the customer id). */
export function sendRegistrationEvent(args: {
  customerId: string;
  occurredAt?: Date;
  customer?: { name?: string | null; phone?: string | null; email?: string | null };
  attribution?: Attribution | null;
}): Promise<CapiResult> {
  return sendMetaEvent({
    eventName: 'CompleteRegistration',
    eventId: `reg-${args.customerId}`,
    occurredAt: args.occurredAt,
    customer: args.customer,
    attribution: args.attribution,
  });
}
