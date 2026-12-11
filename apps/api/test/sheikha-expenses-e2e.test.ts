/**
 * Review 2 (12 Dec), end to end: a WhatsApp PDF / photo goes parseInbound → saveInboundMedia → Sheikha / Shamma, with
 * Cloudinary answering 401 on every public address (what production does for PDFs). WhatsApp, Cloudinary and the AI
 * are stubbed; the database is real.
 */
import { describe, it, expect, vi, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';

vi.hoisted(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-wa-token';
  process.env.CLOUDINARY_URL = 'cloudinary://k:s@testcloud';
});

const chatCalls: any[] = [];
let chatAnswer = JSON.stringify({ reply: 'Got it.', actions: [] });
vi.mock('../src/integrations/anthropic.js', async (orig) => {
  const real: any = await orig();
  return { ...real, anthropicEnabled: () => true, overBudget: async () => false, recordUsage: async () => {},
    generateWithTools: async (a: any) => { chatCalls.push(a); return chatAnswer; },
    generateText: async () => null };
});
const sent: any[] = [];
vi.mock('../src/integrations/whatsapp.js', async (orig) => {
  const real: any = await orig();
  return { ...real, sendWhatsAppText: async (a: any) => { sent.push(a); return { ok: true, messageId: `wamid.out-${Math.random()}` }; },
    sendWhatsAppTemplate: async (a: any) => { sent.push(a); return { ok: true }; } };
});

const readerBodies: any[] = [];
const uploads: string[] = [];
const downloads: string[] = [];
let readerOut: any = null;
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
let current: { bytes: Uint8Array; mime: string } = { bytes: PDF, mime: 'application/pdf' };
vi.stubGlobal('fetch', async (url: any, init: any) => {
  const u = String(url);
  if (u.startsWith('https://graph.facebook.com/')) return new Response(JSON.stringify({ url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1' }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('https://lookaside.fbsbx.com/')) return new Response(current.bytes, { status: 200, headers: { 'content-type': current.mime } });
  if (u.startsWith('https://api.cloudinary.com/') && /\/(raw|auto|image)\/upload$/.test(u)) {
    uploads.push(u);
    const raw = u.endsWith('/raw/upload');
    return new Response(JSON.stringify({ secure_url: `https://res.cloudinary.com/testcloud/${raw ? 'raw' : 'image'}/upload/v1/eventana/receipts/${randomBytes(4).toString('hex')}.${raw ? 'pdf' : 'jpg'}` }), { status: 200 });
  }
  if (u.startsWith('https://api.cloudinary.com/') && u.includes('/download?')) { downloads.push(u); return new Response(current.bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } }); }
  if (u.startsWith('https://res.cloudinary.com/')) return new Response('denied', { status: 401 }); // what production answers for a PDF
  if (u.startsWith('https://api.anthropic.com/')) {
    readerBodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'receipt', input: readerOut }] }), { status: 200 });
  }
  return new Response('nope', { status: 404 });
});

import { pool } from '../src/db/pool.js';
import { parseInbound } from '../src/integrations/whatsapp.js';
import { saveInboundMedia } from '../src/integrations/waMedia.js';
import { sheikhaReply } from '../src/domain/sheikha.js';
import { ownerInbound } from '../src/domain/owner.js';
import { privateDownloadUrl } from '../src/integrations/cloudinary.js';
import { isCompanyPhone, splitMessage } from '../src/domain/sheikha.js';
import { isOwnerPhone, latestPhotos } from '../src/domain/owner.js';
import { markAnswering, isAnswering } from '../src/domain/replyGuard.js';

const k = () => randomBytes(3).toString('hex').replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
const day = (n = 0) => new Date(Date.now() + 4 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);

function payload(from: string, kind: 'document' | 'image', caption: string | null) {
  const id = `wamid.HBgM${randomBytes(8).toString('hex')}`;
  const media = kind === 'document'
    ? { document: { id: `MEDIA${randomBytes(3).toString('hex')}`, mime_type: 'application/pdf', sha256: 'x', filename: 'INV-881.pdf', ...(caption ? { caption } : {}) } }
    : { image: { id: `MEDIA${randomBytes(3).toString('hex')}`, mime_type: 'image/jpeg', sha256: 'x', ...(caption ? { caption } : {}) } };
  return { object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { display_phone_number: '971500000000', phone_number_id: 'PNID' },
    contacts: [{ profile: { name: 'Marsha' }, wa_id: from }],
    messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: kind, ...media }] } }] }] };
}
async function deliver(from: string, kind: 'document' | 'image', caption: string | null, who: 'marsha' | 'owner' = 'marsha') {
  const [msg] = parseInbound(payload(from, kind, caption));
  await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id, created_at) VALUES ($1,'in',$2,$3, now())`, [from, msg!.text, msg!.messageId]);
  const saved = await saveInboundMedia(msg!, 'meta');
  if (who === 'owner') await ownerInbound(msg!, saved); else await sheikhaReply(msg!, saved);
  return msg!;
}

// The test database is shared and kept: Marsha's / the owner's test messages must not stay «newer» than other files' fixtures.
afterAll(async () => {
  await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'wamid.HBgM%' OR wa_message_id LIKE 'wamid.txt%' OR wa_message_id LIKE 'wamid.out-%'`);
});

describe('receipts end to end (review 2)', () => {
  it('signed API download address for a file on our Cloudinary', () => {
    const u = privateDownloadUrl('https://res.cloudinary.com/testcloud/image/upload/v1794650356/eventana/receipts/abc.pdf', 1700000000)!;
    expect(u).toMatch(/^https:\/\/api\.cloudinary\.com\/v1_1\/testcloud\/image\/download\?/);
    const q = new URL(u).searchParams;
    expect(q.get('public_id')).toBe('eventana/receipts/abc');
    expect(q.get('format')).toBe('pdf');
    expect(q.get('signature')).toMatch(/^[0-9a-f]{40}$/);
    expect(privateDownloadUrl('https://res.cloudinary.com/othercloud/image/upload/v1/x.pdf')).toBeNull();
  });

  it('old PDFs stored as images (401) are re-hosted as raw files and every row gets the new address', async () => {
    const { rehostOldPdfs } = await import('../src/db/oneTimeFixes.js');
    const old = `https://res.cloudinary.com/testcloud/image/upload/v17/eventana/receipts/${randomBytes(4).toString('hex')}.pdf`;
    const e = (await pool.query<{ id: string }>(`INSERT INTO expenses (category, description, amount_fils, vendor, receipt_url, note) VALUES ('Decor','x',100,'QA pdf',$1,'test-exp') RETURNING id::text`, [old])).rows[0]!.id;
    current = { bytes: PDF, mime: 'application/pdf' };
    const r = await rehostOldPdfs();
    expect(r.moved).toBeGreaterThanOrEqual(1);
    expect((await pool.query(`SELECT receipt_url FROM expenses WHERE id = $1`, [e])).rows[0].receipt_url).toMatch(/^https:\/\/res\.cloudinary\.com\/testcloud\/raw\/upload\//);
  });

  it('Marsha sends a PDF with «#bill» (no bank line): stored as a raw file, read as a document, asked how it was paid', async () => {
    const s = k();
    await pool.query(`INSERT INTO expenses (category, description, amount_fils, vendor, spent_on) VALUES ('Printing','old-exp-test',100,$1,(now() AT TIME ZONE 'Asia/Dubai')::date - 30)`, [`Pdfprint${s}`]);
    readerOut = { kind: 'purchase', supplier: `Pdfprint${s}`, invoiceNumber: `PD-${s}`, date: day(-1), totalAED: 420, vatAED: 20, items: [{ name: 'Banner', qty: 1, unitAED: 400 }], currency: 'AED' };
    current = { bytes: PDF, mime: 'application/pdf' };
    readerBodies.length = 0; chatCalls.length = 0; sent.length = 0; uploads.length = 0;
    await deliver('971564500777', 'document', '#bill');
    expect(uploads.at(-1)).toMatch(/\/raw\/upload$/);
    expect(readerBodies[0].messages[0].content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
    expect(chatCalls[0].images.map((i: any) => i.mime)).toEqual(['application/pdf']);
    expect(sent.at(-1).body).toContain(`Invoice #PD-${s} — Pdfprint${s} — AED 420 is not reflected in the bank yet`);
  }, 60000);

  it('PDF with no caption, then «#bill» as a reply: the file is fetched again (signed download after the 401) and read', async () => {
    const s = k();
    readerOut = { kind: 'purchase', supplier: `Later${s}`, invoiceNumber: `LT-${s}`, date: day(-1), totalAED: 77, vatAED: 0, items: [], categorySuggestion: 'Decor' };
    current = { bytes: PDF, mime: 'application/pdf' };
    chatAnswer = JSON.stringify({ reply: 'Ok', actions: [] });
    const m1 = await deliver('971564500777', 'document', null);
    const ref = (await pool.query(`SELECT id::text FROM wa_media WHERE wa_message_id = $1`, [m1.messageId])).rows[0].id;
    readerBodies.length = 0; sent.length = 0; downloads.length = 0;
    chatAnswer = JSON.stringify({ reply: '', actions: [{ type: 'save_expense', photo: `P${ref}` }] });
    const id = `wamid.txt${randomBytes(6).toString('hex')}`;
    await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id) VALUES ('971564500777','in','#bill',$1)`, [id]);
    await sheikhaReply({ phone: '971564500777', name: null, messageId: id, text: '#bill', timestamp: new Date(), media: null } as any, null);
    expect(downloads.length).toBeGreaterThan(0);
    expect(readerBodies).toHaveLength(1);
    expect(readerBodies[0].messages[0].content[0].type).toBe('document');
    expect(sent.at(-1).body).toContain(`New supplier «Later${s}»`);
    chatAnswer = JSON.stringify({ reply: 'Got it.', actions: [] });
  }, 60000);

  it('a photo without #bill (a design): the AI sees it, nothing is read or saved, the reply goes out', async () => {
    current = { bytes: JPG, mime: 'image/jpeg' };
    readerBodies.length = 0; chatCalls.length = 0; sent.length = 0;
    const before = Number((await pool.query(`SELECT count(*) n FROM sheikha_expense_drafts`)).rows[0].n);
    chatAnswer = JSON.stringify({ reply: 'Nice design, I will send it to the printer.', actions: [{ type: 'save_expense', photo: 'P1', supplier: 'X', totalAED: 250 }] });
    await deliver('971564500777', 'image', 'design for Salama party');
    const after = Number((await pool.query(`SELECT count(*) n FROM sheikha_expense_drafts`)).rows[0].n);
    expect(readerBodies).toHaveLength(0);
    expect(after - before).toBe(0);
    expect(chatCalls[0].images.map((i: any) => i.mime)).toEqual(['image/jpeg']);
    expect(sent.at(-1).body).toContain('Nice design');
    chatAnswer = JSON.stringify({ reply: 'Got it.', actions: [] });
  }, 60000);

  it('the owner sends a photo with #فاتورة to Shamma: the answer is in Gulf Arabic', async () => {
    const s = k();
    current = { bytes: JPG, mime: 'image/jpeg' };
    readerOut = { kind: 'purchase', supplier: `Owner${s} Shop`, invoiceNumber: `OW-${s}`, date: day(-1), totalAED: 55, vatAED: 0, items: [], categorySuggestion: 'Decor' };
    chatAnswer = JSON.stringify({ reply: '', team: '', actions: [] });
    readerBodies.length = 0; sent.length = 0;
    await deliver('971566069616', 'image', '#فاتورة', 'owner');
    expect(readerBodies).toHaveLength(1);
    const toOwner = sent.filter((x) => String(x.to).endsWith('566069616')).map((x) => x.body).join('\n');
    expect(toOwner).toContain(`🆕 مورد يديد «Owner${s} Shop»`);
    expect(toOwner).not.toMatch(/New supplier|Is that right/);
  }, 60000);

  // ── Review 3 ───────────────────────────────────────────────────────────────────────────────────────────────
  it('review 3 (21, 43): «#bill» as a reply to an earlier file reads THAT file in code (Marsha and the owner)', async () => {
    const s = k();
    readerOut = { kind: 'purchase', supplier: `Replied${s}`, invoiceNumber: `RP-${s}`, date: day(-1), totalAED: 66, vatAED: 0, items: [], categorySuggestion: 'Supplies/Purchase' };
    current = { bytes: JPG, mime: 'image/jpeg' };
    chatAnswer = JSON.stringify({ reply: 'Ok', actions: [] });
    const m1 = await deliver('971564500777', 'image', null);
    readerBodies.length = 0; sent.length = 0;
    const id = `wamid.txt${randomBytes(6).toString('hex')}`;
    await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id) VALUES ('971564500777','in','#bill',$1)`, [id]);
    // The chat AI names no file at all: the code finds it from the reply.
    await sheikhaReply({ phone: '971564500777', name: null, messageId: id, text: '#bill', timestamp: new Date(), media: null, replyToId: m1.messageId } as any, null);
    expect(readerBodies).toHaveLength(1);
    expect(sent.map((x) => x.body).join('\n')).toContain(`New supplier «Replied${s}»`);
    // The owner, same way, in Gulf Arabic.
    readerOut = { ...readerOut, supplier: `OwnRep${s}`, invoiceNumber: `OR-${s}` };
    chatAnswer = JSON.stringify({ reply: '', team: '', actions: [] });
    const o1 = await deliver('971566069616', 'image', null, 'owner');
    readerBodies.length = 0; sent.length = 0;
    const oid = `wamid.txt${randomBytes(6).toString('hex')}`;
    await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id) VALUES ('971566069616','in','#bill',$1)`, [oid]);
    await ownerInbound({ phone: '971566069616', name: null, messageId: oid, text: '#bill', timestamp: new Date(), media: null, replyToId: o1.messageId } as any, null);
    expect(readerBodies).toHaveLength(1);
    expect(sent.filter((x) => String(x.to).endsWith('566069616')).map((x) => x.body).join('\n')).toContain(`مورد يديد «OwnRep${s}»`);
    chatAnswer = JSON.stringify({ reply: 'Got it.', actions: [] });
  }, 90000);

  it('review 3 (15): the owner\'s receipt photos never go to a customer as «latest»', async () => {
    const s = k();
    const mk = async (caption: string | null) => {
      const id = `wamid.HBgM${randomBytes(8).toString('hex')}`;
      await pool.query(`INSERT INTO wa_media (wa_message_id, phone, line, kind, media_id, mime, caption, url) VALUES ($1,'971566069616','meta','image','m','image/jpeg',$2,$3)`,
        [id, caption, `https://res.cloudinary.com/testcloud/image/upload/${s}-${id}.jpg`]);
      return `https://res.cloudinary.com/testcloud/image/upload/${s}-${id}.jpg`;
    };
    const receipt = await mk('#bill');
    const design = await mk('the cake design');
    const urls = await latestPhotos('971566069616');
    expect(urls).toContain(design);
    expect(urls).not.toContain(receipt);
  });

  it('review 3 (9, 30, 32, 63): whole numbers; long replies split, not cut; the guard leaves a message being answered alone', () => {
    expect(isCompanyPhone('971564500777')).toBe(true);
    expect(isCompanyPhone('447564500777')).toBe(false);
    expect(isOwnerPhone('+971 56 606 9616')).toBe(true);
    expect(isOwnerPhone('447566069616')).toBe(false);
    const long = Array.from({ length: 30 }, (_, i) => `🧾 Receipt ${i} — AED ${i}0 — a question about it that is fairly long`).join('\n\n');
    const parts = splitMessage(long, 1500);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 1500)).toBe(true);
    expect(parts.join('\n\n')).toBe(long);
    const done = markAnswering('wamid.slow');
    expect(isAnswering('wamid.slow-retry')).toBe(true);
    done();
    expect(isAnswering('wamid.slow')).toBe(false);
  });

  it('review 3 (14): #bill written on the first photo of a burst counts for the AI\'s save of the next one', async () => {
    const s = k();
    current = { bytes: JPG, mime: 'image/jpeg' };
    readerOut = { kind: 'purchase', supplier: `Burst${s}`, invoiceNumber: `BU-${s}`, date: day(-1), totalAED: 44, vatAED: 0, items: [], categorySuggestion: 'Supplies/Purchase' };
    const [m1] = parseInbound(payload('971564500777', 'image', '#bill'));
    const [m2] = parseInbound(payload('971564500777', 'image', null));
    for (const m of [m1!, m2!]) await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id, created_at) VALUES ($1,'in',$2,$3, now())`, [m.phone, m.text, m.messageId]);
    await saveInboundMedia(m1!, 'meta');
    const saved2 = await saveInboundMedia(m2!, 'meta');
    const ref2 = (await pool.query(`SELECT id::text FROM wa_media WHERE wa_message_id = $1`, [m2!.messageId])).rows[0].id;
    chatAnswer = JSON.stringify({ reply: 'Both receipts noted.', actions: [{ type: 'save_expense', photo: `P${ref2}` }] });
    readerBodies.length = 0; sent.length = 0;
    await sheikhaReply(m2!, saved2);
    expect(readerBodies).toHaveLength(1);
    expect(sent.map((x) => x.body).join('\n')).toContain(`Burst${s}`);
    chatAnswer = JSON.stringify({ reply: 'Got it.', actions: [] });
  }, 90000);

  it('review 3 (54, 66): the owner\'s #bill result goes out with her answer to a Sheikha question, never stranded', async () => {
    const { noteBillLine, peekBillLines, takeBillLines } = await import('../src/domain/sheikhaExpenses.js');
    takeBillLines('owner');
    const sq = await import('../src/domain/sheemQuestions.js');
    const q = await pool.query<{ id: string }>(`INSERT INTO ai_sheem_questions (phone, question, customer_text, wa_message_id) VALUES ('971500000001','test r3 question?','hi',$1) RETURNING id::text`,
      [`wamid.q${randomBytes(5).toString('hex')}`]).catch(() => null);
    expect(q).not.toBeNull();
    if (!q) return;
    noteBillLine('owner', '✅ خزنت فاتورة رقم R3-1');
    sent.length = 0;
    const id = `wamid.txt${randomBytes(6).toString('hex')}`;
    const wa = (await pool.query(`SELECT wa_message_id FROM ai_sheem_questions WHERE id = $1`, [q.rows[0]!.id])).rows[0].wa_message_id;
    await pool.query(`INSERT INTO whatsapp_messages (phone, direction, body, wa_message_id) VALUES ('971566069616','in','قولي لها إيه',$1)`, [id]);
    await ownerInbound({ phone: '971566069616', name: null, messageId: id, text: 'قولي لها إيه', timestamp: new Date(), media: null, replyToId: wa } as any, null);
    void sq;
    expect(peekBillLines('owner')).toEqual([]);
    expect(sent.filter((x) => String(x.to).endsWith('566069616')).map((x) => x.body).join('\n')).toContain('R3-1');
  }, 60000);
});
