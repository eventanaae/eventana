/**
 * Audit 11 Dec (sheikha-customer): the confirmed fixes that are logic, not prompt text.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import {
  CATALOG_FILS, RETIRED_SERVICE_IDS, HUMAN_RE, PAID_CLAIM_RE, paidClaimCheck, PAID_CHECK_LINE,
  staffQuiet, offerLinkFor, FOOD_KIOSKS, AWAY_SALES_RULES, aiOutageNotice, OUTAGE_SINGLE_ALERTS,
} from '../src/domain/sheikhaCustomer.js';

afterAll(async () => {
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_outage%'`).catch(() => {});
});

describe('the 1,500 small stand is gone (owner, 9 Dec)', () => {
  it('is not a catalogue price and is refused on a link', async () => {
    expect(CATALOG_FILS.backdropS).toBeUndefined();
    expect(RETIRED_SERVICE_IDS).toContain('backdropS');
    const r = await offerLinkFor({ services: [{ serviceId: 'backdropS', quantity: 1 }], celebrationType: 'kids' });
    expect(r.error).toMatch(/backdropM/);
  });
});

describe('HUMAN_RE only matches a request for a person', () => {
  it('does not lock a chat for praise or a staff party', () => {
    for (const t of ['شيماء جت تعرفت عليها ما شاء الله عليها، إنسانة طيبة ووقفت بنفسها', 'حفلة للموظفين يوم الخميس', 'كم السعر لكل انسان؟'])
      expect(HUMAN_RE.test(t), t).toBe(false);
  });
  it('still matches asking for a person', () => {
    for (const t of ['ابي اكلم موظفة', 'ابي اكلم إنسان', 'انتي انسان؟', 'مب انسان صح؟', 'ودي اتكلم مع موظف', 'real person please'])
      expect(HUMAN_RE.test(t), t).toBe(true);
  });
});

describe('a payment is never confirmed on her word alone', () => {
  it('spots «we received the payment» lines', () => {
    for (const t of ['وصلنا الدفع حبيبتي، شكراً 🤍', 'We received your payment dear', 'Payment received, thank you']) expect(PAID_CLAIM_RE.test(t), t).toBe(true);
    for (const t of ['الدفع كامل من اللينك', 'You can pay on the link']) expect(PAID_CLAIM_RE.test(t), t).toBe(false);
  });
  it('swaps the line when no paid order exists', async () => {
    expect(await paidClaimCheck('971500097799', 'وصلنا الدفع حبيبتي', true)).toBe(PAID_CHECK_LINE.ar);
    expect(await paidClaimCheck('971500097799', 'تمام حبيبتي', true)).toBeNull();
  });
});

describe('staff hours for customer alerts (10 AM–11 PM Dubai)', () => {
  it('holds at night', () => {
    expect(staffQuiet(new Date('2026-12-10T00:26:00Z'))).toBe(true);  // 4:26 AM
    expect(staffQuiet(new Date('2026-12-10T20:01:00Z'))).toBe(true);  // 12:01 AM
    expect(staffQuiet(new Date('2026-12-10T06:00:00Z'))).toBe(false); // 10:00 AM
    expect(staffQuiet(new Date('2026-12-10T18:59:00Z'))).toBe(false); // 10:59 PM
  });
});

describe('prompt text', () => {
  it('food kiosks are no longer blocked from links', () => {
    expect(FOOD_KIOSKS).not.toMatch(/do NOT make a link/);
  });
  it('one rule per label (16i / 16q)', () => {
    expect(AWAY_SALES_RULES.split('16i. ').length - 1).toBe(1);
    expect(AWAY_SALES_RULES).toContain('16q. «WILL IT FIT HERE?»');
  });
});

describe('AI-outage summary uses 12-hour time', () => {
  it('says «since 6:40 PM» style', async () => {
    await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_outage%'`);
    let last: string | null = null;
    for (let i = 0; i <= OUTAGE_SINGLE_ALERTS; i++) last = await aiOutageNotice(`97150009780${i}`, 'hi');
    expect(last).toMatch(/since \d{1,2}:\d{2} (AM|PM)\./);
  });
});
