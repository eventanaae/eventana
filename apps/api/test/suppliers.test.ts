import { afterAll, describe, expect, it } from 'vitest';
import { contactSupplier, dubaiTime, supplierSlot, supplierSummary, SUPPLIER_DAILY_LIMIT } from '../src/domain/suppliers.js';
import { pool } from '../src/db/pool.js';

// Owner, 7 Dec: supplier messages with photos and a time, 10 a day, overflow to the next morning.
const dxb = (s: string) => new Date(`${s}:00+04:00`);

describe('supplierSlot', () => {
  const now = dxb('2026-12-07T14:00');
  it('sends now in working hours with room left', () => {
    const s = supplierSlot(null, now, {});
    expect(s.immediate).toBe(true);
    expect(s.at.getTime()).toBe(now.getTime());
  });
  it('keeps Marsha\'s future time', () => {
    const s = supplierSlot(dxb('2026-12-08T10:00'), now, {});
    expect(s.immediate).toBe(false);
    expect(s.at.toISOString()).toBe(dxb('2026-12-08T10:00').toISOString());
  });
  it('waits for 10:00 during quiet hours', () => {
    const s = supplierSlot(null, dxb('2026-12-07T23:30'), {});
    expect(s.immediate).toBe(false);
    expect(s.at.toISOString()).toBe(dxb('2026-12-08T10:00').toISOString());
  });
  it('moves past a full day to the next morning', () => {
    const s = supplierSlot(null, now, { '2026-12-07': SUPPLIER_DAILY_LIMIT, '2026-12-08': SUPPLIER_DAILY_LIMIT });
    expect(s.overflow).toBe(true);
    expect(s.at.toISOString()).toBe(dxb('2026-12-09T10:00').toISOString());
  });
});

describe('dubaiTime', () => {
  it('reads Dubai date-times and plain times', () => {
    expect(dubaiTime('2026-12-08 10:00')?.toISOString()).toBe('2026-12-08T06:00:00.000Z');
    expect(dubaiTime('9:30', dxb('2026-12-07T08:00'))?.toISOString()).toBe(dxb('2026-12-07T09:30').toISOString());
    expect(dubaiTime('')).toBeNull();
    expect(dubaiTime('tomorrow')).toBeNull();
  });
});

describe('supplierSummary', () => {
  const now = dxb('2026-12-07T21:00');
  it('one warm line: when, how many, and the photos', () => {
    const at = dxb('2026-12-08T10:00'), next = dxb('2026-12-09T10:00');
    const rs = [
      ...Array.from({ length: 10 }, (_, i) => ({ ok: true, name: `S${i}`, phone: '9715', photos: 3, status: 'queued' as const, at })),
      ...Array.from({ length: 4 }, (_, i) => ({ ok: true, name: `T${i}`, phone: '9715', photos: 3, status: 'queued' as const, at: next, overflow: true })),
    ];
    const t = supplierSummary(rs, now);
    expect(t).toContain('Done ✅ The message goes to 10 suppliers tomorrow at 10:00 AM and 4 on ');
    expect(t).toContain('WhatsApp allows 10 new suppliers a day');
    expect(t).toContain('Each one gets the 3 photos the moment they reply.');
    expect(t).not.toMatch(/can't|1️⃣|the team/i);
  });
  it('names a single supplier sent now', () => {
    expect(supplierSummary([{ ok: true, name: 'Foam Co', phone: '9715', photos: 0, status: 'sent' }], now))
      .toBe('Done ✅ The message went to Foam Co now.');
  });
  it('asks kindly about a bad number', () => {
    expect(supplierSummary([{ ok: false, name: 'X', phone: '12', photos: 0, error: 'bad_phone' }], now)).toMatch(/couldn't reach X \(the number doesn't look right\)/);
  });
});

describe('contactSupplier queue', () => {
  const phones = Array.from({ length: SUPPLIER_DAILY_LIMIT + 1 }, (_, i) => `97150000${String(1000 + i)}`);
  afterAll(async () => {
    await pool.query(`DELETE FROM ai_supplier_queue WHERE phone = ANY($1)`, [phones]).catch(() => {});
  });
  it('schedules at Marsha\'s time, never twice, and moves the 11th to the next morning', async () => {
    const now = new Date();
    const want = new Date(now.getTime() + 2 * 24 * 3600 * 1000);
    const at = dubaiTime(`${new Date(want.getTime() + 4 * 3600 * 1000).toISOString().slice(0, 10)} 11:00`, now)!;
    const out = [];
    for (const p of phones) out.push(await contactSupplier({ phone: p, name: 'Test', need: 'foam finishing', photos: ['https://x.test/a.jpg'], at }, now));
    expect(out.slice(0, SUPPLIER_DAILY_LIMIT).every((r) => r.ok && r.status === 'queued' && r.at?.getTime() === at.getTime())).toBe(true);
    const last = out[SUPPLIER_DAILY_LIMIT]!;
    expect(last.overflow).toBe(true);
    expect(last.at!.getTime()).toBe(at.getTime() + 23 * 3600 * 1000); // next day 10:00
    const again = await contactSupplier({ phone: phones[0]!, name: 'Test', need: 'foam finishing', at }, now);
    expect(again.status).toBe('queued');
    const n = await pool.query(`SELECT count(*)::int AS n FROM ai_supplier_queue WHERE phone = ANY($1)`, [phones]);
    expect(n.rows[0].n).toBe(SUPPLIER_DAILY_LIMIT + 1);
  });
});
