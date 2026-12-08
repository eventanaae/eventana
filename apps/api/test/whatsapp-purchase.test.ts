/**
 * Bookings from click-to-WhatsApp ads → one Purchase to Meta (owner-approved 8 Dec 2026):
 * the lead link (phone match, 28-day window), idempotency, and the event payload.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { config } from '../src/config.js';
import { buildMetaEvent } from '../src/integrations/metaCapi.js';
import { wabaIdFromWebhook, rememberWabaIdFromWebhook, wabaId0777, resetWabaCache, WABA_SETTING_KEY } from '../src/domain/waba0777.js';
import { phoneTail, inLeadWindow, findLeadForBooking, reportReceiptPurchase, backfillRecentPurchases } from '../src/domain/whatsappPurchase.js';
import { reportPurchaseToMeta } from '../src/domain/attribution.js';

const WABA = '102938475610293';
const DAY = 86_400_000;

/** A fresh UAE mobile number per test, so tests never share a lead. */
function newPhone(): string { return `9715${String(10_000_000 + Math.floor(Math.random() * 89_999_999))}`; }

async function addLead(phone: string, daysAgo: number, ctwa: string | null = `CLID-${randomBytes(4).toString('hex')}`) {
  const { rows } = await pool.query(
    `INSERT INTO whatsapp_leads (phone, name, ctwa_clid, source_ad_id, first_message_at)
     VALUES ($1, 'Sara Test', $2, $3, now() - make_interval(days => $4::int)) RETURNING id`,
    [phone, ctwa, ctwa ? 'AD-1' : null, daysAgo],
  );
  return Number(rows[0].id);
}

async function addPaidOrder(customerPhone: string, opts: { status?: string; kind?: string; totalFils?: number } = {}) {
  const cust = `CUST-T${randomBytes(4).toString('hex').toUpperCase()}`;
  const order = `ORD-T${randomBytes(4).toString('hex').toUpperCase()}`;
  await pool.query(`INSERT INTO customers (id, name, phone, email) VALUES ($1, 'Sara Test', $2, 'sara@example.com')`, [cust, customerPhone]);
  await pool.query(
    `INSERT INTO orders (id, kind, customer_id, status, total_fils, cart, quote) VALUES ($1,$2,$3,$4,$5,'{}'::jsonb,'{}'::jsonb)`,
    [order, opts.kind ?? 'booking', cust, opts.status ?? 'paid', opts.totalFils ?? 150_000],
  );
  return order;
}

let fetchMock: ReturnType<typeof vi.fn>;
const sentEvents = () => fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)).data[0]);
const saved = { pixelId: config.meta.pixelId, token: config.meta.capiAccessToken, waba: process.env.META_WABA_ID };

beforeAll(async () => {
  (config.meta as any).pixelId = 'test-pixel';
  (config.meta as any).capiAccessToken = 'test-token';
  delete process.env.META_WABA_ID;
});
afterAll(async () => {
  (config.meta as any).pixelId = saved.pixelId;
  (config.meta as any).capiAccessToken = saved.token;
  if (saved.waba !== undefined) process.env.META_WABA_ID = saved.waba;
  await pool.query(`DELETE FROM settings WHERE key = $1`, [WABA_SETTING_KEY]);
  resetWabaCache();
});
beforeEach(async () => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ events_received: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  // The 0777 WABA id, as learnt from a 360dialog webhook.
  resetWabaCache();
  await rememberWabaIdFromWebhook({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ value: { metadata: { display_phone_number: '971564500777' } } }] }] });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('Purchase payload', () => {
  const base = { eventName: 'Purchase' as const, eventId: 'ORD-1', valueFils: 150_000, currency: 'AED', customer: { name: 'Sara Al Mansoori', phone: '0501234567' } };

  it('is a business_messaging event with the click id and the WABA id', () => {
    const b = buildMetaEvent({ ...base, attribution: { ctwaClid: 'CLID-X' }, wabaId: WABA });
    if ('error' in b) throw new Error(b.error);
    expect(b.event.action_source).toBe('business_messaging');
    expect(b.event.messaging_channel).toBe('whatsapp');
    expect(b.event.user_data.ctwa_clid).toBe('CLID-X');
    expect(b.event.user_data.whatsapp_business_account_id).toBe(WABA);
    expect(b.event.user_data.ph).toMatch(/^[0-9a-f]{64}$/);
    expect(b.event.event_id).toBe('ORD-1');
    expect(b.event.custom_data).toMatchObject({ currency: 'AED', value: 1500 });
    expect(b.event.event_source_url).toBeUndefined();
  });

  it('falls back to a chat event matched on the phone when the WABA id is unknown', () => {
    const b = buildMetaEvent({ ...base, attribution: { ctwaClid: 'CLID-X' }, wabaId: null });
    if ('error' in b) throw new Error(b.error);
    expect(b.event.action_source).toBe('chat');
    expect(b.event.messaging_channel).toBeUndefined();
    expect(b.event.user_data.ctwa_clid).toBeUndefined();
    expect(b.event.user_data.whatsapp_business_account_id).toBeUndefined();
    expect(b.event.user_data.ph).toBeDefined();
  });

  it('falls back without a click id, and stays a website event for a web checkout', () => {
    const chat = buildMetaEvent({ ...base, wabaId: WABA });
    if ('error' in chat) throw new Error(chat.error);
    expect(chat.event.action_source).toBe('chat');
    expect(chat.event.user_data.whatsapp_business_account_id).toBeUndefined();
    const web = buildMetaEvent({ ...base, attribution: { userAgent: 'Mozilla/5.0', landingUrl: 'https://eventana.ae/' } });
    if ('error' in web) throw new Error(web.error);
    expect(web.event.action_source).toBe('website');
    expect(web.event.event_source_url).toBe('https://eventana.ae/');
  });
});

describe('0777 WABA id from the 360dialog webhook', () => {
  it('reads entry[].id for 0777 and ignores another number', () => {
    const body = (n: string) => ({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ value: { metadata: { display_phone_number: n } } }] }] });
    expect(wabaIdFromWebhook(body('971564500777'))).toBe(WABA);
    expect(wabaIdFromWebhook(body('+971 56 450 0777'))).toBe(WABA);
    expect(wabaIdFromWebhook(body('971501111111'))).toBeNull();
    expect(wabaIdFromWebhook({ object: 'page', entry: [{ id: WABA }] })).toBeNull();
    expect(wabaIdFromWebhook({})).toBeNull();
  });

  it('is stored automatically and read back', async () => {
    resetWabaCache();
    expect(await wabaId0777()).toBe(WABA);
    const row = await pool.query(`SELECT value->>'id' AS id FROM settings WHERE key = $1`, [WABA_SETTING_KEY]);
    expect(row.rows[0].id).toBe(WABA);
  });
});

describe('linking a booking to its WhatsApp lead', () => {
  it('matches on the right 9 digits and the 28-day window', async () => {
    expect(phoneTail('+971 50 123 4567')).toBe('501234567');
    expect(phoneTail('0501234567')).toBe('501234567');
    expect(phoneTail('123')).toBeNull();
    const now = new Date();
    expect(inLeadWindow(new Date(now.getTime() - 27 * DAY), now)).toBe(true);
    expect(inLeadWindow(new Date(now.getTime() - 29 * DAY), now)).toBe(false);
    expect(inLeadWindow(new Date(now.getTime() + DAY), now)).toBe(false);

    const phone = newPhone();
    const id = await addLead(phone, 3);
    const local = `0${phone.slice(-9)}`;
    expect((await findLeadForBooking(local))?.id).toBe(id);
    // The same lead, looked at from a booking 40 days later, is outside the window.
    expect(await findLeadForBooking(local, new Date(Date.now() + 37 * DAY))).toBeNull();
  });

  it('a paid order from an ad chat: links the lead and sends ONE business-messaging Purchase', async () => {
    const phone = newPhone();
    const leadId = await addLead(phone, 5, 'CLID-AD');
    const order = await addPaidOrder(`0${phone.slice(-9)}`, { totalFils: 250_000 });

    await reportPurchaseToMeta(order);
    await reportPurchaseToMeta(order); // replayed webhook / a second path

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const ev = sentEvents()[0];
    expect(ev.event_name).toBe('Purchase');
    expect(ev.event_id).toBe(order);
    expect(ev.action_source).toBe('business_messaging');
    expect(ev.user_data.ctwa_clid).toBe('CLID-AD');
    expect(ev.user_data.whatsapp_business_account_id).toBe(WABA);
    expect(ev.custom_data).toMatchObject({ currency: 'AED', value: 2500 });

    const lead = await pool.query(`SELECT order_id, status FROM whatsapp_leads WHERE id = $1`, [leadId]);
    expect(lead.rows[0]).toMatchObject({ order_id: order, status: 'booked' });
    const rep = await pool.query(`SELECT * FROM meta_purchase_reports WHERE booking_key = $1`, [order]);
    expect(rep.rows[0]).toMatchObject({ status: 'sent', lead_id: leadId, ctwa_clid: 'CLID-AD', waba_id: WABA, action_source: 'business_messaging', attempts: 1 });
  });

  it('a chat older than 28 days is not linked or credited to the ad', async () => {
    const phone = newPhone();
    const leadId = await addLead(phone, 40, 'CLID-OLD');
    const order = await addPaidOrder(phone);
    await reportPurchaseToMeta(order);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const ev = sentEvents()[0];
    expect(ev.action_source).toBe('chat');
    expect(ev.user_data.ctwa_clid).toBeUndefined();
    const lead = await pool.query(`SELECT order_id FROM whatsapp_leads WHERE id = $1`, [leadId]);
    expect(lead.rows[0].order_id).toBeNull();
  });

  it('never reports a refunded or unpaid order, or an add-on', async () => {
    const phone = newPhone();
    await addLead(phone, 2);
    for (const o of [{ status: 'refunded' }, { status: 'awaiting_payment' }, { status: 'paid', kind: 'addon' }]) {
      await reportPurchaseToMeta(await addPaidOrder(phone, o));
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed send is retried by the next path, then never again', async () => {
    const phone = newPhone();
    await addLead(phone, 1);
    const order = await addPaidOrder(phone);
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    await reportPurchaseToMeta(order);
    expect((await pool.query(`SELECT status FROM meta_purchase_reports WHERE booking_key = $1`, [order])).rows[0].status).toBe('failed');
    await reportPurchaseToMeta(order);
    await reportPurchaseToMeta(order);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await pool.query(`SELECT status, attempts FROM meta_purchase_reports WHERE booking_key = $1`, [order])).rows[0]).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('a claim stuck at sending after a crash is retried once stale, but not while fresh or past 47 h', async () => {
    const phone = newPhone();
    await addLead(phone, 1);
    const fresh = await addPaidOrder(phone);
    const stale = await addPaidOrder(phone);
    const old = await addPaidOrder(phone);
    const ins = `INSERT INTO meta_purchase_reports (booking_key, order_id, value_fils, status, updated_at, created_at)
                 VALUES ($1,$1,150000,'sending', now() - make_interval(mins => $2::int), now() - make_interval(hours => $3::int))`;
    await pool.query(ins, [fresh, 1, 0]);
    await pool.query(ins, [stale, 30, 1]);
    await pool.query(ins, [old, 30, 50]);

    await reportPurchaseToMeta(fresh);
    await reportPurchaseToMeta(old);
    expect(fetchMock).not.toHaveBeenCalled();

    await reportPurchaseToMeta(stale);
    await reportPurchaseToMeta(stale);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await pool.query(`SELECT status, attempts FROM meta_purchase_reports WHERE booking_key = $1`, [stale])).rows[0]).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('an Ops receipt with no order: linked by phone and reported once; no chat, no report', async () => {
    async function receipt(phone: string) {
      const hc = await pool.query(
        `INSERT INTO historical_customers (full_name, phone, dedupe_key, source) VALUES ('Receipt Test', $1, $2, 'dashboard') RETURNING id`,
        [phone, `t-${randomBytes(6).toString('hex')}`]);
      const r = await pool.query(
        `INSERT INTO finance_receipts (number, customer_id, customer_name, date, total_fils, paid_with)
         VALUES ($1, $2, 'Receipt Test', current_date - 3, 99_000, 'Ziina') RETURNING id`,
        [`T-${randomBytes(4).toString('hex')}`, hc.rows[0].id]);
      return Number(r.rows[0].id);
    }
    const phone = newPhone();
    const leadId = await addLead(phone, 4, 'CLID-RCPT');
    const rid = await receipt(`+971 ${phone.slice(-9)}`);
    expect((await reportReceiptPurchase(rid))?.status).toBe('sent');
    expect((await reportReceiptPurchase(rid))?.status).toBe('duplicate');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const ev = sentEvents()[0];
    expect(ev.event_id).toBe(`receipt-${rid}`);
    expect(ev.action_source).toBe('business_messaging');
    expect(ev.custom_data).toMatchObject({ currency: 'AED', value: 990 });
    expect((await pool.query(`SELECT receipt_id FROM whatsapp_leads WHERE id = $1`, [leadId])).rows[0].receipt_id).toBe(rid);

    const noChat = await receipt(newPhone());
    expect((await reportReceiptPurchase(noChat))?.status).toBe('skipped');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('no second Purchase for one booking', () => {
  /** An Ops receipt whose booking order hangs off its event (receipt.order_id stays NULL). */
  async function opsBooking(phone: string) {
    const order = await addPaidOrder(phone, { totalFils: 120_000 });
    const cust = (await pool.query(`SELECT customer_id FROM orders WHERE id = $1`, [order])).rows[0].customer_id;
    const ev = `EV-T${randomBytes(4).toString('hex').toUpperCase()}`;
    await pool.query(
      `INSERT INTO events (id, order_id, customer_id, celebration_type, event_date, start_time, base_end_time, emirate, address, map_lat, map_lng, phase)
       VALUES ($1,$2,$3,'kids', current_date + 5, '16:00', '20:00', 'Dubai', '{}'::jsonb, 0, 0, 'Booking Confirmed')`,
      [ev, order, cust]);
    const hc = await pool.query(
      `INSERT INTO historical_customers (full_name, phone, dedupe_key, source) VALUES ('Ops Test', $1, $2, 'dashboard') RETURNING id`,
      [phone, `t-${randomBytes(6).toString('hex')}`]);
    const r = await pool.query(
      `INSERT INTO finance_receipts (number, customer_id, customer_name, date, total_fils, paid_with, event_id)
       VALUES ($1, $2, 'Ops Test', current_date, 120_000, 'Ziina', $3) RETURNING id`,
      [`T-${randomBytes(4).toString('hex')}`, hc.rows[0].id, ev]);
    return { order, receiptId: Number(r.rows[0].id) };
  }
  const mine = (keys: string[]) => (o: { key: string }) => keys.includes(o.key);

  it('the backfill reports an Ops receipt under its booking order, not as receipt-<id>', async () => {
    const phone = newPhone();
    await addLead(phone, 2, 'CLID-BF');
    const { order, receiptId } = await opsBooking(phone);
    const out = (await backfillRecentPurchases(7)).filter(mine([order, `receipt-${receiptId}`]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: order, outcome: { status: 'sent' } });
    expect(sentEvents().some((e) => e.event_id === `receipt-${receiptId}`)).toBe(false);
    // The payment path reaching the same order later sends nothing more.
    const before = fetchMock.mock.calls.length;
    await reportPurchaseToMeta(order);
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('an order the earlier Meta path already reported is never sent again', async () => {
    const phone = newPhone();
    await addLead(phone, 2, 'CLID-OLD');
    const { order } = await opsBooking(phone);
    await pool.query(
      `INSERT INTO payment_events (order_id, provider, new_status, source, note) VALUES ($1,'meta_capi','reported','system','Purchase reported to Meta (1 received)')`,
      [order]);
    const before = fetchMock.mock.calls.length;
    const out = (await backfillRecentPurchases(7)).filter(mine([order]));
    expect(out[0]?.outcome.status).toBe('duplicate');
    await reportPurchaseToMeta(order);
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('a receipt with no customer id is matched by name only when the name is unique', async () => {
    const phone = newPhone();
    await addLead(phone, 2, 'CLID-NAME');
    const name = `Twin ${randomBytes(3).toString('hex')}`;
    for (const p of [phone, newPhone()]) {
      await pool.query(`INSERT INTO historical_customers (full_name, phone, dedupe_key, source) VALUES ($1, $2, $3, 'dashboard')`,
        [name, p, `t-${randomBytes(6).toString('hex')}`]);
    }
    const r = await pool.query(
      `INSERT INTO finance_receipts (number, customer_name, date, total_fils, paid_with) VALUES ($1, $2, current_date - 2, 50_000, 'Cash') RETURNING id`,
      [`T-${randomBytes(4).toString('hex')}`, name]);
    // Two people share the name: no phone is guessed, so nothing goes to Meta.
    expect((await reportReceiptPurchase(Number(r.rows[0].id)))?.status).toBe('skipped');
  });
});
