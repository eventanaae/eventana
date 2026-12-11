import { describe, it, expect, afterAll } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  parseInstagramEvents, recordIgEvent, finishIgReply, signatureOk, igChunks, IG_WA_LINK, IG_WA_LINE,
} from '../src/domain/instagram.js';
import { socialSourceTag } from '../src/domain/whatsappLeads.js';
import { pool } from '../src/db/pool.js';

const OURS = '17841400000000001';
const her = '9876543210123456';
const body = (messaging: unknown[]) => ({ object: 'instagram', entry: [{ id: OURS, time: 1765400000000, messaging }] });

describe('Instagram webhook parsing', () => {
  it('reads a customer text message', () => {
    const ev = parseInstagramEvents(body([{ sender: { id: her }, recipient: { id: OURS }, timestamp: 1, message: { mid: 'm1', text: 'كم سعر الباقة الذهبية؟' } }]));
    expect(ev).toEqual([{ kind: 'in', mid: 'm1', igsid: her, text: 'كم سعر الباقة الذهبية؟', at: 1 }]);
  });
  it('an echo of our own message is never answered (kept as a team message)', () => {
    const ev = parseInstagramEvents(body([{ sender: { id: OURS }, recipient: { id: her }, timestamp: 2, message: { mid: 'm2', text: 'هلا', is_echo: true } }]));
    expect(ev).toEqual([{ kind: 'echo', mid: 'm2', igsid: her, text: 'هلا', at: 2 }]);
    expect(ev.some((e) => e.kind === 'in')).toBe(false);
  });
  it('a message from our own stored account id is not inbound even without is_echo', () => {
    const p = { object: 'instagram', entry: [{ id: 'other', messaging: [{ sender: { id: OURS }, recipient: { id: her }, message: { mid: 'm3', text: 'x' } }] }] };
    expect(parseInstagramEvents(p, [OURS]).map((e) => e.kind)).toEqual(['echo']);
  });
  it('drops duplicates of the same mid, reads, reactions and deleted messages', () => {
    const ev = parseInstagramEvents(body([
      { sender: { id: her }, recipient: { id: OURS }, message: { mid: 'dup', text: 'hi' } },
      { sender: { id: her }, recipient: { id: OURS }, message: { mid: 'dup', text: 'hi' } },
      { sender: { id: her }, recipient: { id: OURS }, read: { mid: 'dup' } },
      { sender: { id: her }, recipient: { id: OURS }, reaction: { mid: 'dup', action: 'react', reaction: 'love' } },
      { sender: { id: her }, recipient: { id: OURS }, message: { mid: 'del', is_deleted: true } },
    ]));
    expect(ev.map((e) => e.mid)).toEqual(['dup']);
  });
  it('a random forwarded reel without words is skipped; one of ours or with a question is answered', () => {
    const reel = (url: string, text?: string) => ({ sender: { id: her }, recipient: { id: OURS }, message: { mid: url, ...(text ? { text } : {}), attachments: [{ type: 'ig_reel', payload: { url, title: 't' } }] } });
    const ev = parseInstagramEvents(body([reel('https://lookaside/x/random'), reel('https://instagram.com/eventana.uae/reel/1'), reel('https://lookaside/y', 'how much is this?')]));
    expect(ev.map((e) => e.mid)).toEqual(['https://instagram.com/eventana.uae/reel/1', 'https://lookaside/y']);
  });
  it('accepts the raw string body the webhook parser gives', () => {
    const raw = JSON.stringify(body([{ sender: { id: her }, recipient: { id: OURS }, message: { mid: 'raw1', attachments: [{ type: 'image', payload: { url: 'u' } }] } }]));
    expect(parseInstagramEvents(raw)[0]).toMatchObject({ kind: 'in', text: '[photo]' });
    expect(parseInstagramEvents('not json')).toEqual([]);
  });
  it('checks the Meta signature', () => {
    const raw = '{"a":1}';
    const sig = 'sha256=' + createHmac('sha256', 's3cret').update(raw).digest('hex');
    expect(signatureOk(raw, sig, 's3cret')).toBe(true);
    expect(signatureOk(raw, sig, 'other')).toBe(false);
    expect(signatureOk(raw, undefined, 's3cret')).toBe(false);
  });
});

describe('Instagram message store', () => {
  afterAll(async () => { await pool.query(`DELETE FROM ig_messages WHERE mid LIKE 'test-%'`).catch(() => {}); });
  it('stores a mid once (Meta re-delivers webhooks)', async () => {
    const ev = { kind: 'in' as const, mid: `test-${Date.now()}`, igsid: her, text: 'hi', at: 1 };
    expect(await recordIgEvent(ev)).toBe(true);
    expect(await recordIgEvent(ev)).toBe(false);
  });
});

describe('Instagram replies carry the tagged WhatsApp link', () => {
  it('an escalation becomes the WhatsApp hand-off', () => {
    const r = finishIgReply('خليني أشوف وبرد عليج', 'هل التاريخ متوفر؟', true);
    expect(r).toContain(IG_WA_LINE.ar);
    expect(r).toContain(IG_WA_LINK);
    expect(r).not.toContain('خليني أشوف');
  });
  it('a booking reply gets the link; a plain price answer does not', () => {
    expect(finishIgReply('تقدرين تحجزين معنا بكل سهولة 💕', '', true)).toContain(IG_WA_LINK);
    expect(finishIgReply('To book, message us on WhatsApp 💕', '', false)).toContain(IG_WA_LINK);
    expect(finishIgReply('الباقة الذهبية بـ 5,999 درهم 💕', '', true)).not.toContain(IG_WA_LINK);
  });
  it('never a payment link on Instagram, catalogue links stay', () => {
    const r = finishIgReply('هذا لينك تأكيد الحجز https://eventanauae.com/book?offer=abc', '', true);
    expect(r).not.toContain('offer=');
    expect(r).toContain(IG_WA_LINK);
    expect(finishIgReply('الكتالوج https://eventanauae.com/catalog/eventana-catalog.pdf', '', true)).toContain('/catalog/eventana-catalog.pdf');
  });
  it('splits long text under the Instagram limit', () => {
    const parts = igChunks(['a'.repeat(600), 'b'.repeat(600), 'c'.repeat(2000)].join('\n\n'));
    expect(parts.every((p) => p.length <= 950)).toBe(true);
    expect(parts.join('').replace(/\n/g, '').length).toBe(3200);
  });
});

describe('lead source from the ready WhatsApp message', () => {
  it('tags TikTok and Instagram', () => {
    expect(socialSourceTag('هلا، شفتكم على انستغرام 🎈')).toBe('Instagram');
    expect(socialSourceTag('شفتكم على انستقرام')).toBe('Instagram');
    expect(socialSourceTag('saw you on Instagram')).toBe('Instagram');
    expect(socialSourceTag('هلا، شفتكم على تيك توك')).toBe('TikTok');
    expect(socialSourceTag('كم سعر الباقة')).toBeNull();
    expect(socialSourceTag(null)).toBeNull();
    // Website WhatsApp links (owner, 11 Dec): the price button gets its own tag.
    expect(socialSourceTag('مرحبا! طرشولي سعر باقة عيد الميلاد البرونزية على الواتساب لو سمحتو (من الموقع)')).toBe('Website quote');
    expect(socialSourceTag('Hi! Please send me the price of the Bronze Birthday Package on WhatsApp (from the website)')).toBe('Website quote');
    expect(socialSourceTag('مرحبا! أبي أستفسر عن باقة سبا للأطفال (من الموقع)')).toBe('Website');
    expect(socialSourceTag('شفت السعر من الموقع')).toBeNull();
  });
});
