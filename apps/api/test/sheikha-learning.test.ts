/** Owner, 7 Dec: Sheikha's weekly self-learning — the numbers part runs without the AI. */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool } from '../src/db/pool.js';
import { currentLessons, weekStats } from '../src/domain/sheikhaLearning.js';

afterAll(async () => { await closePool(); });

describe('weekly learning', () => {
  it('counts bookings, add-ons and offers from the system', async () => {
    const s = await weekStats(7);
    expect(s).toHaveProperty('byPackage');
    expect(s).toHaveProperty('topThemes');
    expect(s).toHaveProperty('offersThisWeek');
    expect(typeof (await currentLessons())).toBe('string');
  });
});
