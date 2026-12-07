import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { newerFromMarsha } from '../src/domain/sheikha.js';
import { cancelMarshaLeave, marshaOff } from '../src/domain/staffDays.js';

// Owner, 7 Dec («شيخة ما عندها مخ»): a burst of messages sent in the same second got several
// contradicting answers, and a wrong leave day made Sheikha say "enjoy your day off" all day.
describe('Sheikha answers once per burst, and Marsha can correct her day off', () => {
  const at = '2026-12-07T15:56:34Z';
  beforeAll(async () => {
    await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'burst-test-%'`);
    for (const id of ['a', 'b', 'c']) {
      await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, created_at) VALUES ('971564500777', $1, 'in', $2, $3)`,
        [`burst-test-${id}`, `msg ${id}`, at]);
    }
    await pool.query(`INSERT INTO team_members (id, name, role) VALUES ('tm-marsha-test', 'Marsha', 'ops') ON CONFLICT (id) DO NOTHING`);
    await pool.query(`UPDATE team_members SET weekly_day_off = 2 WHERE id = 'tm-marsha-test'`);
    await pool.query(`INSERT INTO staff_days_off (member_id, start_date, end_date, reason, status) VALUES ('tm-marsha-test', '2026-12-07', '2026-12-07', 'mistake', 'approved')`);
  });
  afterAll(async () => {
    await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'burst-test-%'`);
    await pool.query(`DELETE FROM team_members WHERE id = 'tm-marsha-test'`);
  });

  it('only the last message of a same-second burst answers', async () => {
    expect(await newerFromMarsha('burst-test-a')).toBe(true);
    expect(await newerFromMarsha('burst-test-b')).toBe(true);
    expect(await newerFromMarsha('burst-test-c')).toBe(false);
  });

  it('an empty message (e.g. a sticker) never silences the one before it', async () => {
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, created_at) VALUES ('971564500777', 'burst-test-d', 'in', '', $1)`, ['2026-12-07T15:56:40Z']);
    expect(await newerFromMarsha('burst-test-c')).toBe(false);
  });

  it('cancels a wrong leave day but keeps her weekly day off', async () => {
    expect((await marshaOff('2026-12-07')).off).toBe(true);
    const r = await cancelMarshaLeave('2026-12-07');
    expect(r.cancelled).toBe(1);
    expect(r.stillOff).toBe(false);
    expect((await marshaOff('2026-12-08')).off).toBe(true); // Tuesday stays her day off
  });
});
