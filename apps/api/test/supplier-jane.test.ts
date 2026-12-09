import { describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { askJaneAboutSupplier, staffRelayInbound } from '../src/domain/staffRelay.js';

describe('supplier questions go to Jane (owner, 9 Dec)', () => {
  it('asks Jane, and her reply goes into the supplier brief', async () => {
    await pool.query(`INSERT INTO team_members (id, name, role, phone, active) VALUES ('tm-jane-t','Jane','Senior Balloon Artist','971551110001',true) ON CONFLICT (id) DO NOTHING`);
    await pool.query(`INSERT INTO settings (key, value) VALUES ('shopping_buyer', to_jsonb('Jane'::text)) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    await (await import('../src/domain/supplierAgent.js')).setBrief('x', { phones: [] }).catch(() => 0); // creates ai_suppliers
    await pool.query(`INSERT INTO ai_suppliers (phone, name, need) VALUES ('971500000777','Lock Shop','2 locks for the castle') ON CONFLICT DO NOTHING`);
    expect(await askJaneAboutSupplier('971500000777', 'Lock Shop', '2 locks for the castle', 'We only have 2 pieces of this lock, can you fix it yourselves?')).toBe(true);
    const r = await pool.query(`SELECT kind, ref FROM ai_staff_relays WHERE phone9 = '551110001' ORDER BY id DESC LIMIT 1`);
    expect(r.rows[0]).toMatchObject({ kind: 'supplier_q', ref: '971500000777' });
    const handled = await staffRelayInbound({ phone: '971551110001', name: null, messageId: 'jane-1', text: 'Yes take the 2, we can fix it', timestamp: new Date() } as any);
    expect(handled).toBe(true);
    const b = await pool.query(`SELECT brief FROM ai_suppliers WHERE phone = '971500000777'`);
    expect(String(b.rows[0]?.brief)).toContain('Yes take the 2, we can fix it');
  });
});

import { PRIVATE_NEED_RE } from '../src/domain/supplierAgent.js';
describe('the owner\'s private requests never go to Jane (owner, 9 Dec)', () => {
  it('spots private requests', () => {
    expect(PRIVATE_NEED_RE.test('رسالة استرحام لغرامة فيزا دبي Bab Al Zahiah Typing Center')).toBe(true);
    expect(PRIVATE_NEED_RE.test('Spare parts for our hot chocolate machine')).toBe(false);
  });
});
