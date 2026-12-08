/** Owner, 9 Dec: Marsha's daily 11:00 message lists the expenses waiting for approval, oldest first. */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { pool } from '../src/db/pool.js';
import { expensesBrief } from '../src/domain/sheikha.js';

describe('expenses brief', () => {
  it('lists pending bank items oldest first', async () => {
    const k = randomBytes(4).toString('hex');
    await pool.query(`INSERT INTO bank_transactions (posted_on, amount_fils, direction, merchant, source, dedupe_key, status)
      VALUES ('2001-01-02', 8000, 'out', 'Careem ${k}', 'manual', 'test-${k}-b', 'pending'),
             ('2001-01-01', 2500, 'out', 'Etisalat ${k}', 'manual', 'test-${k}-a', 'pending')`);
    const b = await expensesBrief();
    expect(b.count).toBeGreaterThanOrEqual(2);
    expect(b.text).toContain('Expenses waiting for approval');
    expect(b.text.indexOf(`Etisalat ${k}`)).toBeLessThan(b.text.indexOf(`Careem ${k}`));
    await pool.query(`DELETE FROM bank_transactions WHERE dedupe_key LIKE $1`, [`test-${k}-%`]);
  });
});
