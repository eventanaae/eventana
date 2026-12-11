/**
 * Audit 11 Dec (whatsapp sweeps): the 0777 window counts only messages on 0777, an owner alert WhatsApp dropped goes
 * again from 0777 (or into her digest), and Marsha's briefs wait at night.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';

const sent0777: Array<{ to: string; body: string }> = [];
const sentMeta: Array<{ to: string }> = [];
vi.mock('../src/integrations/d360.js', async (orig) => {
  const real = await orig<typeof import('../src/integrations/d360.js')>();
  return { ...real, sendFrom0777: vi.fn(async (to: string, body: string) => { sent0777.push({ to, body }); return { ok: true, messageId: `wamid.r-${randomBytes(6).toString('hex')}` }; }) };
});
vi.mock('../src/integrations/whatsapp.js', async (orig) => {
  const real = await orig<typeof import('../src/integrations/whatsapp.js')>();
  return {
    ...real,
    sendWhatsAppText: vi.fn(async (a: { to: string }) => { sentMeta.push({ to: a.to }); return { ok: true, messageId: `wamid.t-${randomBytes(6).toString('hex')}` }; }),
    sendWhatsAppTemplate: vi.fn(async (a: { to: string }) => { sentMeta.push({ to: a.to }); return { ok: true, messageId: `wamid.p-${randomBytes(6).toString('hex')}` }; }),
  };
});

const { inWindow24h } = await import('../src/integrations/d360.js');
const { rescueOwnerAlerts, ensureDeliveryColumns } = await import('../src/domain/deliveryStatus.js');
const { OWNER_P9 } = await import('../src/domain/ownerWindow.js');
const OWNER = `971${OWNER_P9}`;

const msg = (phone: string, dir: 'in' | 'out', line: string | null, body = 'hi', hoursAgo = 1, id = `wamid.x-${randomBytes(6).toString('hex')}`) => pool.query(
  `INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line, created_at)
   VALUES ($1, $2, $3, $4, $5, $6, now() - make_interval(hours => $7))`, [phone, id, dir, body, dir === 'out' ? 'agent' : null, line, hoursAgo]).then(() => id);

describe('audit 11 Dec: whatsapp sweeps', () => {
  beforeEach(async () => {
    sent0777.length = 0; sentMeta.length = 0;
    await ensureDeliveryColumns();
    await pool.query(`DELETE FROM whatsapp_messages WHERE right(phone, 9) = $1`, [OWNER_P9]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('the 0777 window opens only with a message on 0777', async () => {
    const p = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    await msg(p, 'in', null);
    expect(await inWindow24h(p)).toBe(false);
    await msg(p, 'in', '0777');
    expect(await inWindow24h(p)).toBe(true);
  });

  it('an owner alert dropped with 131049 goes again from 0777 once, when she wrote on 0777', async () => {
    await msg(OWNER, 'in', '0777');
    const id = await msg(OWNER, 'out', null, '❓ سؤال #29 من كستمر', 0);
    const st = [{ messageId: id, status: 'failed', recipient: OWNER, errorCode: 131049 }] as any;
    expect(await rescueOwnerAlerts(st)).toBe(1);
    expect(sent0777).toEqual([{ to: OWNER, body: '🌸 Sheikha here (not Marsha)\n❓ سؤال #29 من كستمر' }]); // owner, 11 Dec: Sheikha, not Marsha (English when the translator runs)
    expect(await rescueOwnerAlerts(st)).toBe(0); // never twice
    // Another recipient or another error is left alone.
    expect(await rescueOwnerAlerts([{ messageId: id, status: 'failed', recipient: '971500000000', errorCode: 131049 }] as any)).toBe(0);
  });

  it('…and into her digest when her 0777 window is closed', async () => {
    const id = await msg(OWNER, 'out', null, '☀️ صباح الخير شيم', 0);
    expect(await rescueOwnerAlerts([{ messageId: id, status: 'failed', recipient: OWNER, errorCode: 131047 }] as any)).toBe(1);
    expect(sent0777).toEqual([]);
    const d = await pool.query(`SELECT 1 FROM ai_owner_digest WHERE details = '☀️ صباح الخير شيم' AND sent_at IS NULL`);
    expect(d.rowCount).toBeGreaterThan(0);
  });

  it("Marsha's brief at night is held, not sent; the owner's «now» still goes", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-03-04T20:30:00Z')); // 00:30 Dubai
    const { sendBrief } = await import('../src/domain/sheikha.js');
    const text = `night brief ${randomBytes(4).toString('hex')}`;
    expect(await sendBrief(text, 'Test')).toBe(true);
    expect(sentMeta).toEqual([]);
    const held = await pool.query(`SELECT 1 FROM ai_night_briefs WHERE text = $1 AND sent_at IS NULL`, [text]);
    expect(held.rowCount).toBe(1);
    expect(await sendBrief('owner says now', 'Test', { now: true })).toBe(true);
    expect(sentMeta.length).toBe(1);
  });
});
