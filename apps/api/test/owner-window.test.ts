/**
 * Night sweep, 8 Dec: the owner's alerts leave from the Meta API line (4077). A plain text only
 * reaches her inside THAT line's 24-hour window; her chats on 0777 don't open it. Before the fix
 * the good-morning went as text and Meta dropped it (131047) while the code counted it as sent.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';

const sent: Array<{ kind: 'text' | 'template'; to: string; name?: string }> = [];
vi.mock('../src/integrations/whatsapp.js', async (orig) => {
  const real = await orig<typeof import('../src/integrations/whatsapp.js')>();
  return {
    ...real,
    sendWhatsAppText: vi.fn(async (a: { to: string }) => { sent.push({ kind: 'text', to: a.to }); return { ok: true, messageId: `wamid.t-${randomBytes(6).toString('hex')}` }; }),
    sendWhatsAppTemplate: vi.fn(async (a: { to: string; name: string }) => { sent.push({ kind: 'template', to: a.to, name: a.name }); return { ok: true, messageId: `wamid.p-${randomBytes(6).toString('hex')}` }; }),
  };
});

const { mainLineWindowOpen, OWNER_P9 } = await import('../src/domain/ownerWindow.js');
const { recordDeliveryStatuses } = await import('../src/domain/deliveryStatus.js');
const { sweepShammaMorning } = await import('../src/domain/shammaMorning.js');

const OWNER = `971${OWNER_P9}`;
const inbound = (phone: string, line: string | null, hoursAgo = 1) => pool.query(
  `INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line, created_at)
   VALUES ($1, $2, 'in', 'hi', NULL, $3, now() - make_interval(hours => $4))`,
  [phone, `wamid.in-${randomBytes(6).toString('hex')}`, line, hoursAgo],
);

describe('owner alerts use the 4077 line window (night sweep 8 Dec)', () => {
  beforeEach(async () => {
    sent.length = 0;
    await pool.query(`DELETE FROM whatsapp_messages WHERE right(phone, 9) = $1`, [OWNER_P9]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('a chat on 0777 does not open the 4077 window; a message to 4077 does', async () => {
    await inbound(OWNER, '0777');
    expect(await mainLineWindowOpen()).toBe(false);
    await inbound(OWNER, null, 30); // too old
    expect(await mainLineWindowOpen()).toBe(false);
    await inbound(`+${OWNER}`, null, 2);
    expect(await mainLineWindowOpen(OWNER)).toBe(true);
    expect(await mainLineWindowOpen('')).toBe(false);
  });

  it('the good-morning goes as the template when she only wrote on 0777', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-03-04T05:10:00Z')); // 09:10 Dubai
    await pool.query(`DELETE FROM app_kv WHERE k = 'shamma_morning_2031-03-04'`);
    await inbound(OWNER, '0777');
    await sweepShammaMorning();
    expect(sent).toEqual([{ kind: 'template', to: OWNER, name: 'staff_notify' }]);
  });

  it('…and as plain text when she wrote to 4077 in the last 23 hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-03-05T05:10:00Z'));
    await pool.query(`DELETE FROM app_kv WHERE k = 'shamma_morning_2031-03-05'`);
    await inbound(OWNER, null);
    await sweepShammaMorning();
    expect(sent).toEqual([{ kind: 'text', to: OWNER }]);
  });
});

describe('4077 delivery receipts are kept on the message (night sweep 8 Dec)', () => {
  it('records sent → delivered, keeps delivered over a late sent, and keeps the first failure reason', async () => {
    const a = `wamid.a-${randomBytes(6).toString('hex')}`, b = `wamid.b-${randomBytes(6).toString('hex')}`;
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by) VALUES ('971500000001',$1,'out','x','agent'), ('971500000001',$2,'out','y','agent')`, [a, b]);
    await recordDeliveryStatuses([{ messageId: a, status: 'delivered', recipient: '971500000001' }]);
    await recordDeliveryStatuses([{ messageId: a, status: 'sent', recipient: '971500000001' }]);
    await recordDeliveryStatuses([{ messageId: b, status: 'failed', recipient: '971500000001', errorCode: 131047, errorTitle: 'Re-engagement message' }]);
    await recordDeliveryStatuses([{ messageId: b, status: 'read', recipient: '971500000001' }, { messageId: '', status: 'read', recipient: '' }]);
    const r = await pool.query<{ wa_message_id: string; delivery_status: string; delivery_error: string | null }>(
      `SELECT wa_message_id, delivery_status, delivery_error FROM whatsapp_messages WHERE wa_message_id = ANY($1) ORDER BY wa_message_id`, [[a, b]]);
    expect(r.rows).toEqual([
      { wa_message_id: a, delivery_status: 'delivered', delivery_error: null },
      { wa_message_id: b, delivery_status: 'failed', delivery_error: '131047 Re-engagement message' },
    ]);
  });
});
