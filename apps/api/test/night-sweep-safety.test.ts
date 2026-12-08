/** Night sweep, 8 Dec: one sweep at a time across instances, bounded retries, no re-sends to dead numbers. */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { withSweepLock } from '../src/domain/reconcile.js';
import { learnFailed, learnWaiting, LEARN_MAX_TRIES } from '../src/domain/sheikhaLearning.js';
import { supplierUndeliverable } from '../src/domain/supplierAgent.js';

describe('reconcile sweep lock', () => {
  it('a second sweep (another instance) is skipped while one runs, and runs once it is free', async () => {
    let release!: () => void;
    const holding = new Promise<void>((ok) => { release = ok; });
    let ran = 0;
    const first = withSweepLock(async () => { ran++; await holding; });
    await new Promise((ok) => setTimeout(ok, 50));
    expect(await withSweepLock(async () => { ran++; })).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(await withSweepLock(async () => { ran++; })).toBe(true);
    expect(ran).toBe(2);
  });

  it('frees the lock when the sweep throws', async () => {
    await expect(withSweepLock(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await withSweepLock(async () => {})).toBe(true);
  });
});

describe('Sheikha learning retries', () => {
  it(`waits an hour after a failure and stops after ${LEARN_MAX_TRIES} tries in a day`, async () => {
    const day = `2031-02-${String(10 + Math.floor(Math.random() * 18)).padStart(2, '0')}`;
    await pool.query(`DELETE FROM app_kv WHERE k LIKE $1`, [`sheikha_learn%${day}%`]);
    const claim = () => pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT DO NOTHING RETURNING k`, [`sheikha_learn_${day}`]);
    expect(await learnWaiting(day)).toBe(false);
    for (let i = 1; i < LEARN_MAX_TRIES; i++) {
      expect((await claim()).rowCount).toBe(1);
      expect(await learnFailed(day)).toBe('retry_later');
      expect(await learnWaiting(day)).toBe(true);
      await pool.query(`UPDATE app_kv SET v = now() - interval '1 minute' WHERE k = $1`, [`sheikha_learn_retry_${day}`]); // the hour passes
      expect(await learnWaiting(day)).toBe(false);
    }
    expect((await claim()).rowCount).toBe(1);
    expect(await learnFailed(day)).toBe('give_up');
    expect((await claim()).rowCount).toBe(0); // the day stays claimed
  });
});

describe('supplier follow-ups skip undeliverable numbers', () => {
  const phone = () => `9715${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const msg = (p: string, direction: 'in' | 'out', error: string | null, minsAgo: number) => pool.query(
    `INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line, delivery_error, created_at)
     VALUES ($1, $2, $3, 'x', 'agent', '0777', $4, now() - make_interval(mins => $5))`,
    [p, `wamid.s-${randomBytes(6).toString('hex')}`, direction, error, minsAgo]);

  it('131026 / 130472 with no reply since → skip; a reply afterwards or a 131049 → keep', async () => {
    // The 0777 webhook adds this column at runtime; make sure it exists in a fresh test database.
    await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_error TEXT`);
    const dead = phone(), test = phone(), capped = phone(), back = phone();
    await msg(dead, 'out', '131026 Message undeliverable', 60);
    await msg(test, 'out', "130472 User's number is part of an experiment", 60);
    await msg(capped, 'out', '131049 This message was not delivered to maintain healthy ecosystem engagement.', 60);
    await msg(back, 'out', '131026 Message undeliverable', 60);
    await msg(back, 'in', null, 10);
    expect(await supplierUndeliverable(dead)).toBe(true);
    expect(await supplierUndeliverable(`+${test}`)).toBe(true);
    expect(await supplierUndeliverable(capped)).toBe(false);
    expect(await supplierUndeliverable(back)).toBe(false);
  });
});
