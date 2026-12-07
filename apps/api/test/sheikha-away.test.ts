import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { marshaAway, offerLinkFor, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

// Owner, 7 Dec: Sheikha sells to customers when Marsha is away (day off, night, or a customer waiting 30+ min).
describe('Sheikha covering for Marsha', () => {
  beforeAll(async () => {
    await pool.query(`INSERT INTO team_members (id, name, role) VALUES ('tm-marsha-away', 'Marsha', 'ops') ON CONFLICT (id) DO NOTHING`);
    await pool.query(`UPDATE team_members SET weekly_day_off = 2 WHERE id = 'tm-marsha-away'`);
  });
  afterAll(async () => { await pool.query(`DELETE FROM team_members WHERE id = 'tm-marsha-away'`); });

  it('is away on her day off and at night, not on a working afternoon', async () => {
    expect(await marshaAway(new Date('2026-12-08T10:00:00Z'))).toBe('day_off'); // Tue 14:00 Dubai
    expect(await marshaAway(new Date('2026-12-07T19:30:00Z'))).toBe('night'); // Mon 23:30 Dubai
    expect(await marshaAway(new Date('2026-12-07T03:00:00Z'))).toBe('night'); // Mon 07:00 Dubai
    expect(await marshaAway(new Date('2026-12-07T10:00:00Z'))).toBe(null); // Mon 14:00 Dubai
  });

  it('never makes a link for an unknown package or theme, and never with a discount', async () => {
    expect((await offerLinkFor({ celebrationType: 'kids', packageId: 'no-such-package' })).error).toMatch(/no package/);
    expect((await offerLinkFor({ celebrationType: 'kids' })).error).toMatch(/pick a package/);
    expect(AWAY_SALES_RULES).toMatch(/Never a discount/);
    expect(AWAY_SALES_RULES).toMatch(/Eventana Exclusive/);
  });
});
